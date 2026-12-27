// Serve the existing, frozen visual endpoints and one tightly scoped
// supplemental review. The crop has no title, filename, manual selection,
// solution, or user-supplied prompt. All routes stay on the loopback host.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { server as original } from "../vision.mjs";
import { lowerRequest, parseLower, validLower } from "./lowerRequest.mjs";
const defaultModel = readFileSync(
  new URL("../model.txt", import.meta.url),
  "utf8",
).trim();

export function server(options) {
  // Let the original server validate the model, key and HTTPS root.
  const app = original(options);
  const {
    key,
    model = defaultModel,
    base = "https://api.openai.com/v1",
    send = fetch,
  } = options;
  const target = new URL(base.replace(/\/+$/, "") + "/chat/completions");
  return createServer(async (req, res) => {
    if (!req.url.startsWith("/lower?")) return app.emit("request", req, res);
    const reply = (status, data = {}) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    const host = "127.0.0.1:" + req.socket.localPort;
    const search = new URLSearchParams(req.url.slice(7));
    const points = search.get("points");
    if (
      req.headers.host !== host ||
      req.headers.origin !== "http://" + host ||
      req.method !== "POST" ||
      req.headers["content-type"] !== "image/jpeg" ||
      search.size !== 1 ||
      !validLower(points)
    )
      return reply(403);
    try {
      const data = [];
      let length = 0;
      for await (const part of req) {
        length += part.length;
        if (length > 2000000) return reply(413);
        data.push(part);
      }
      const jpeg = Buffer.concat(data);
      if (jpeg[0] !== 255 || jpeg[1] !== 216) return reply(400);
      const response = await send(target, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(90000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: lowerRequest(jpeg, points, model.trim()),
      });
      if (!response.ok)
        return reply(502, { error: "衣物复核接口返回 " + response.status });
      const json = await response.json();
      const actual = json.model ?? model.trim();
      const choice = json.choices[0];
      if (
        typeof actual !== "string" ||
        /\s/.test(actual) ||
        !(actual === model.trim() || actual.startsWith(model.trim() + "-")) ||
        choice.finish_reason === "length"
      )
        return reply(502, { error: "衣物复核结果不完整或模型不匹配" });
      reply(200, { ...parseLower(choice.message.content), model: actual });
    } catch {
      reply(502, { error: "衣物复核请求或格式错误" });
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const {
    DANQING_API_KEY: key,
    DANQING_MODEL: model,
    DANQING_BASE_URL: base,
  } = process.env;
  server({ key, model, base }).listen(4187, "127.0.0.1", () =>
    console.log("丹青工坊 http://127.0.0.1:4187"),
  );
}
