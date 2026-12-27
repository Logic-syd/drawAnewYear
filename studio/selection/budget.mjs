// An explicit, finite development run. No automatic network fallback from
// tests, the downloadable report, or the user's local studio.
import {
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  openSync,
  closeSync,
  unlinkSync,
} from "node:fs";
import { read, model, fingerprint } from "../portrait/cache.mjs";
const protocol = read(
  new URL("../../tests/selection/protocol.json", import.meta.url),
);
export const live = new URL("../../tests/selection/live/", import.meta.url);
export const ledgerFile = new URL("ledger.json", live);
const rates = protocol.ratesPerMillion;
const endpoint = "https://api.openai.com/v1/chat/completions";
const amounts = (n) => Math.round(n * 1e7) / 1e7;
export function charge(usage) {
  const input = usage?.prompt_tokens,
    output = usage?.completion_tokens;
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0,
    write = usage?.prompt_tokens_details?.cache_write_tokens ?? 0;
  if (
    ![input, output, cached, write].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    cached + write > input
  )
    return null;
  return amounts(
    ((input - cached - write) * rates.input +
      cached * rates.read +
      write * rates.write +
      output * rates.output) /
      1e6,
  );
}
export function allowance(body) {
  const job = JSON.parse(body);
  if (
    job.model !== model ||
    model !== protocol.model ||
    job.messages?.length !== 1
  )
    throw Error("模型或请求结构异常");
  const max = job.max_completion_tokens;
  if (!Number.isSafeInteger(max) || max < 1 || max > 4800)
    throw Error("输出上限异常");
  // Only short text and locally prepared <= 960px images are allowed. Charge
  // a conservative input reservation, including full price for cache writes.
  let input = 1024;
  for (const entry of job.messages[0].content) {
    if (entry.type === "text") input += Buffer.byteLength(entry.text);
    else if (
      entry.type === "image_url" &&
      /^data:image\/(jpeg|png);base64,/.test(entry.image_url?.url)
    )
      input += 4096;
    else throw Error("只允许本地测试图片");
  }
  return amounts((input * rates.write + max * rates.output) / 1e6);
}
export function spent(ledger) {
  return amounts(
    ledger.reduce((s, e) => s + (charge(e.usage) ?? e.reserve), 0),
  );
}
export function reserve(ledger, body, limit = protocol.operatingLimitUSD) {
  const hold = allowance(body);
  if (
    !Number.isFinite(limit) ||
    spent(ledger) + hold > Math.min(4.85, protocol.operatingLimitUSD, limit)
  )
    throw Error("本次请求可能超出预算，已停止发送");
  return hold;
}
export function save(path, value) {
  const tmp = new URL(path.href + ".tmp");
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, path);
}
export const ledger = () => (existsSync(ledgerFile) ? read(ledgerFile) : []);
export async function collectTests(
  tasks,
  {
    limit = 0,
    parallel = 3,
    retry = false,
    directory = live,
    budgetUSD = protocol.operatingLimitUSD,
  } = {},
) {
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 200)
    throw Error("必须明确指定本次请求数量上限");
  if (!limit)
    return console.log("仅列出任务", tasks.length, "条。不会请求 API。");
  const key = process.env.DANQING_API_KEY;
  if (!key) throw Error("DANQING_API_KEY 未配置");
  const lock = new URL("in-use.lock", directory);
  const output = new URL("ledger.json", directory);
  const fd = openSync(lock, "wx", 0o600);
  try {
    const rows = existsSync(output) ? read(output) : [];
    const cache = new Map();
    const entries = (name) => {
      if (!/^[a-z0-9-]+$/.test(name)) throw Error("无效记录名称");
      const file = new URL(name + ".json", directory);
      if (!cache.has(name))
        cache.set(name, { file, data: existsSync(file) ? read(file) : {} });
      return cache.get(name);
    };
    const pending = tasks
      .filter((t) => {
        const sha = fingerprint(t.body),
          prev = entries(t.batch).data[sha];
        if (prev) {
          if (!prev.error) t.validate(prev.content);
          return retry && !!prev.error;
        }
        return true;
      })
      .slice(0, limit);
    const errors = [];
    async function run() {
      while (pending.length && !errors.length) {
        const { id, batch, body, validate } = pending.shift();
        const { file, data } = entries(batch);
        const sha = fingerprint(body);
        const index = rows.length;
        const row = {
          n: index + 1,
          batch,
          id,
          hash: sha,
          reserve: reserve(rows, body, budgetUSD),
          status: "pending",
        };
        rows.push(row);
        save(output, rows);
        const answer = { model };
        try {
          const r = await fetch(endpoint, {
            method: "POST",
            body,
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + key,
            },
            redirect: "error",
            signal: AbortSignal.timeout(210000),
          });
          if (!r.ok) {
            if ([400, 401, 403, 404, 429].includes(r.status))
              row.usage = { prompt_tokens: 0, completion_tokens: 0 };
            throw Error("HTTP " + r.status);
          }
          const value = await r.json();
          row.usage = answer.usage = value.usage;
          const price = charge(value.usage);
          if (value.model !== model) throw Error("响应模型不符");
          if (price === null || price > row.reserve)
            throw Error("用量缺失或大于预留额");
          const choice = value.choices?.[0];
          if (choice?.finish_reason !== "stop") throw Error("响应未正常完成");
          const content = choice.message?.content;
          validate(content);
          answer.content = content;
          row.status = "ok";
          row.replyHash = fingerprint(content);
        } catch (e) {
          const msg =
            /^HTTP [0-9]{3}$|^响应模型不符$|^用量缺失或大于预留额$|^响应未正常完成$/.test(
              e.message,
            )
              ? e.message
              : e.name === "TimeoutError"
                ? "请求超时"
                : e.name === "TypeError"
                  ? "传输或结构异常"
                  : "格式检查失败";
          row.status = "error";
          row.error = answer.error = msg;
          errors.push(id + " " + msg);
        }
        data[sha] = answer;
        save(file, data);
        save(output, rows);
        console.log(
          row.n,
          id,
          batch,
          row.status,
          charge(row.usage) ?? "预留",
          spent(rows),
        );
      }
    }
    const jobs = await Promise.allSettled(
      Array.from({ length: Math.min(parallel, pending.length) }, () => run()),
    );
    for (const job of jobs)
      if (job.status === "rejected") errors.push(job.reason.message);
    console.log("累计记录", rows.length, "支出及未决预留 USD", spent(rows));
    if (errors.length) throw Error(errors.join("、"));
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
