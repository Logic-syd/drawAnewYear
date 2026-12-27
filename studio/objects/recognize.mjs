import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import { model, steps, visionRequest } from "./vision.mjs";

// USD per million tokens, including cache writes. Unknown usage keeps the hold.
export function price(usage) {
  const input = usage?.prompt_tokens,
    output = usage?.completion_tokens;
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  const write = usage?.prompt_tokens_details?.cache_write_tokens ?? 0;
  if (
    ![input, output, cached, write].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    cached + write > input
  )
    return null;
  return (
    ((input - cached - write) * 2 + cached * 0.1 + write * 2.5 + output * 10) /
    1e6
  );
}
export function recognizer({
  directory,
  budget = 0,
  key,
  send = fetch,
  log = () => {},
}) {
  if (!Number.isFinite(budget) || budget < 0 || budget > 5)
    throw Error("每次启动预算须在 0 到 5 美元之间");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  let spent = 0,
    pending = 0,
    stopped = false;
  const running = new Map();
  async function request(stage, body, hash, file) {
    const { prompt, tokens, parse } = steps[stage];
    if (!budget || !key) throw Error("只读缓存，未找到这张图的记录");
    // Up to one 960 px image and a fixed prompt. Reserve before the first await.
    const hold = ((5120 + Buffer.byteLength(prompt)) * 2.5 + tokens * 10) / 1e6;
    if (stopped) throw Error("视觉服务异常，已暂停新请求");
    if (spent + pending + hold > budget) throw Error("预算不足，已暂停新请求");
    pending += hold;
    const event = { stage, hash, cost: hold, ok: false };
    try {
      const response = await send(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          body,
          redirect: "error",
          signal: AbortSignal.timeout(180000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
          },
        },
      );
      if (!response.ok) {
        if ([400, 401, 403, 404, 429].includes(response.status)) event.cost = 0;
        if ([401, 403, 404, 429].includes(response.status)) stopped = true;
        throw Error("视觉接口返回 " + response.status);
      }
      const data = await response.json();
      const cost = price(data.usage);
      if (cost === null || cost > hold || data.model !== model) {
        stopped = true;
        throw Error("需核实模型或用量，已暂停新请求");
      }
      event.cost = cost;
      const choice = data.choices?.[0];
      if (choice?.finish_reason !== "stop") throw Error("识别结果不完整");
      const result = parse(JSON.parse(choice.message.content));
      writeFileSync(
        file + ".tmp",
        JSON.stringify({ hash, model, stage, result, usage: data.usage }),
        { mode: 0o600 },
      );
      renameSync(file + ".tmp", file);
      event.ok = true;
      return result;
    } catch (e) {
      // Do not return upstream payloads, request bodies or authentication errors.
      if (
        /^(视觉接口返回 [0-9]{3}|需核实模型或用量，已暂停新请求|识别结果不完整)$/.test(
          e.message,
        )
      )
        throw e;
      throw Error("请求、识别格式或本地存储异常");
    } finally {
      pending -= hold;
      spent += event.cost;
      log(event);
    }
  }
  const ask = async (stage, jpeg) => {
    if (!Object.hasOwn(steps, stage)) throw Error("未知分析阶段");
    const hash = createHash("sha256")
      .update(JSON.stringify([model, stage, steps[stage].prompt]))
      .update(jpeg)
      .digest("hex");
    const file = join(directory, hash + ".json");
    if (existsSync(file)) {
      const entry = JSON.parse(readFileSync(file, "utf8"));
      if (entry.model !== model || entry.hash !== hash || entry.stage !== stage)
        throw Error("识别记录不匹配");
      return { result: steps[stage].parse(entry.result), cached: true, spent };
    }
    if (!running.has(hash)) {
      running.set(
        hash,
        request(stage, visionRequest(stage, jpeg), hash, file).finally(() =>
          running.delete(hash),
        ),
      );
    }
    return { result: await running.get(hash), cached: false, spent };
  };
  ask.spent = () => spent;
  return ask;
}
