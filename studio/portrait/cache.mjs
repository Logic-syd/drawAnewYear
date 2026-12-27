import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { unzipSync } from "fflate";
import { garmentRequest, parse } from "../vision.mjs";
import { makeChallenge } from "./challenge.mjs";

export const dataDir = new URL("../../tests/portraits/", import.meta.url);
export const read = (file) => JSON.parse(readFileSync(file, "utf8"));
export const fingerprint = (b) => createHash("sha256").update(b).digest("hex");
export const model = "gpt-6.1-sol";
export function dataset(
  previewsOnly = false,
  dir = dataDir,
  makeBody = garmentRequest,
) {
  const sources = read(new URL("sources.json", dir));
  const file = new URL("images.zip", dir);
  if (!existsSync(file))
    throw Error("缺少 " + file.pathname + "，请解压人物画测试包至项目根目录。");
  const assets = unzipSync(readFileSync(file), {
    filter: (entry) => !previewsOnly || entry.name.endsWith(".jpg"),
  });
  return sources.map((record) => {
    const {
      id,
      size: [width, height],
      pixels,
      preview,
    } = record;
    const jpeg = Buffer.from(assets[id + ".jpg"]);
    const data = assets[id + ".rgba"];
    if (
      fingerprint(jpeg) !== preview ||
      (!previewsOnly &&
        (data?.length !== 4 * width * height || fingerprint(data) !== pixels))
    )
      throw Error(id + " 底图或缩略图校验失败");
    return {
      ...record,
      src: { width, height, data },
      image: "data:image/jpeg;base64," + jpeg.toString("base64"),
      body: makeBody(jpeg),
    };
  });
}
export function challengeFor(sources) {
  const images = {};
  for (const [id, alias] of Object.entries({
    A05: "A05",
    A06: "A06",
    L12: "brocade",
    L14: "royal",
    L04: "apron",
    L09: "child",
  })) {
    images[alias] = sources.find((s) => s.id === id).image;
  }
  return makeChallenge(images);
}
export function lookup(cache, body) {
  const row = cache[fingerprint(body)];
  if (!row) return null;
  if (row.model !== model || JSON.parse(body).model !== model)
    throw Error("不是指定的模型");
  return row;
}
// Estimates at the configured reference rates per million tokens, not billing data.
export function cost(usage) {
  if (!usage) return null;
  const {
    prompt_tokens: input,
    completion_tokens: output,
    prompt_tokens_details: detail,
  } = usage;
  const read = detail?.cached_tokens ?? 0,
    write = detail?.cache_write_tokens ?? 0;
  if (
    ![input, output, read, write].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    read + write > input
  )
    return null;
  return (
    (2 * (input - read - write) + 0.1 * read + 2.5 * write + 10 * output) / 1e6
  );
}
export function usageSummary(items) {
  const stats = { calls: items.length, input: 0, output: 0, usd: 0 };
  for (const row of items) {
    const n = cost(row?.usage);
    if (n === null)
      return { calls: items.length, input: null, output: null, usd: null };
    stats.usd += Math.round(n * 1e7);
    stats.input += row.usage.prompt_tokens;
    stats.output += row.usage.completion_tokens;
  }
  stats.usd = stats.usd / 1e7;
  return stats;
}
export const validateRegions = (_, content) => parse(content);
// Keep the first response intact. Only a documented truncation may use a
// separate request budget for the benchmark, never in the production UI.
export function recoveryJob(source, cache) {
  const initial = lookup(cache, source.body);
  if (initial?.error !== "输出不完整") return null;
  const body = JSON.stringify({
    ...JSON.parse(source.body),
    max_completion_tokens: 4000,
  });
  return { id: source.id, body };
}
export function cachePath(kind) {
  return new URL(
    kind === "judge" ? "judgments.json" : "responses.json",
    dataDir,
  );
}
export async function collect(
  jobs,
  path,
  validate,
  { limit = 0, send = fetch, key = process.env.DANQING_API_KEY } = {},
) {
  const cache = existsSync(path) ? read(path) : {};
  const missing = [];
  for (const job of jobs) {
    if (JSON.parse(job.body).model !== model) throw Error("仅允许 " + model);
    const known = lookup(cache, job.body);
    if (known) {
      if (!known.error) validate(job.id, known.content);
    } else missing.push(job);
  }
  if (!Number.isInteger(limit) || limit < 0 || limit > 30)
    throw Error("调用上限应在 0 到 30 之间");
  if (missing.length && limit && !key) throw Error("缺少 DANQING_API_KEY");
  const pending = missing.slice(0, limit),
    used = [];
  console.log(
    "缓存命中",
    jobs.length - missing.length,
    "缺少",
    missing.length,
    "本次最多请求",
    pending.length,
  );
  async function worker() {
    while (pending.length) {
      const { id, body } = pending.shift();
      const response = await send(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          body,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
          },
          redirect: "error",
          signal: AbortSignal.timeout(180000),
        },
      );
      if (!response.ok) throw Error(id + " 视觉服务 HTTP " + response.status);
      const result = await response.json(),
        choice = result.choices?.[0];
      if (result.model !== model) throw Error(id + " 模型不符");
      const content = choice?.message?.content;
      try {
        if (choice?.finish_reason !== "stop") throw Error("输出不完整");
        validate(id, content);
      } catch {
        const entry = {
          model,
          usage: result.usage,
          error:
            choice?.finish_reason === "length" ? "输出不完整" : "输出格式异常",
        };
        used.push(entry);
        cache[fingerprint(body)] = entry;
        const tmp = new URL(path.href + ".tmp");
        writeFileSync(tmp, JSON.stringify(cache, null, 2) + "\n");
        renameSync(tmp, path);
        console.warn(id, entry.error);
        continue;
      }
      const entry = { model, usage: result.usage, content };
      cache[fingerprint(body)] = entry;
      used.push(entry);
      const tmp = new URL(path.href + ".tmp");
      writeFileSync(tmp, JSON.stringify(cache, null, 2) + "\n");
      renameSync(tmp, path);
      console.log(id, used.length, result.usage?.total_tokens);
    }
  }
  const errors = [];
  await Promise.all(
    Array.from({ length: 3 }, () => worker).map((fn) =>
      fn().catch((e) => {
        pending.length = 0;
        errors.push(e);
      }),
    ),
  );
  const summary = usageSummary(used);
  console.log("新增请求估算", summary);
  if (errors.length) throw errors[0];
  return summary;
}

// JPEG encoders differ across Chromium versions. Bind the actual captured
// request hashes to both the task deck and renderer, to replay them offline.
export function judgeIndexVersion(bundle) {
  return fingerprint(
    bundle.version +
      "\n" +
      readFileSync(new URL("./judge.mjs", import.meta.url), "utf8").replaceAll(
        "\r\n",
        "\n",
      ),
  );
}
export const judgeIndex = new URL("judge-index.json", dataDir);
export function saveJudgeIndex(bundle, jobs) {
  const snapshot = {
    version: judgeIndexVersion(bundle),
    hashes: Object.fromEntries(
      jobs
        .map(({ id, body }) => [id, fingerprint(body)])
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  };
  writeFileSync(judgeIndex, JSON.stringify(snapshot, null, 2) + "\n");
}
export function lookupJudgments(bundle, cache) {
  const index = existsSync(judgeIndex) ? read(judgeIndex) : null;
  if (index?.version !== judgeIndexVersion(bundle)) return [];
  return bundle.cases.flatMap(({ id }) => {
    const row = cache[index.hashes[id]];
    if (!row) return [];
    if (row.model !== model) throw Error("验题模型不符");
    return [{ id, row }];
  });
}
