import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { recognizer } from "./recognize.mjs";

// Only Canvas JPEG previews. Check frame size before reserving against a cap.
function preview(jpeg, max) {
  if (jpeg[0] !== 255 || jpeg[1] !== 216) return false;
  for (let i = 2; i + 8 < jpeg.length;) {
    if (jpeg[i] !== 255) return false;
    const type = jpeg[i + 1],
      len = jpeg.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > jpeg.length) return false;
    if (type === 192 || type === 194) {
      const w = jpeg.readUInt16BE(i + 7),
        h = jpeg.readUInt16BE(i + 5);
      return len >= 8 && w > 0 && h > 0 && Math.max(w, h) <= max;
    }
    i += 2 + len;
  }
  return false;
}
export async function server({ ask, budget = 0 }) {
  const script = await build({
    entryPoints: [fileURLToPath(new URL("./main.mjs", import.meta.url))],
    bundle: true,
    minify: true,
    write: false,
    format: "esm",
    target: "es2022",
  });
  const assets = new Map([
    ["/", ["text/html", readFileSync(new URL("index.html", import.meta.url))]],
    ["/app.js", ["text/javascript", script.outputFiles[0].contents]],
    [
      "/style.css",
      ["text/css", readFileSync(new URL("style.css", import.meta.url))],
    ],
  ]);
  return createServer(async (req, res) => {
    const host = "127.0.0.1:" + req.socket.localPort;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    const reply = (status, data = {}) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (req.headers.host !== host) return reply(403);
    if (req.method === "GET" && req.url === "/config")
      return reply(200, { budget, spent: ask.spent?.() ?? 0 });
    if (req.method === "GET" && assets.has(req.url)) {
      const [type, body] = assets.get(req.url);
      res.writeHead(200, { "Content-Type": type + ";charset=utf-8" });
      return res.end(body);
    }
    const stage = /^\/api\/(screen|structure|detail)$/.exec(req.url)?.[1];
    if (
      !stage ||
      req.method !== "POST" ||
      req.headers.origin !== "http://" + host ||
      req.headers["content-type"] !== "image/jpeg"
    )
      return reply(403);
    try {
      let size = 0;
      const buffers = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1500000) return reply(413);
        buffers.push(chunk);
      }
      const jpeg = Buffer.concat(buffers);
      if (!preview(jpeg, stage === "detail" ? 960 : 448)) return reply(400);
      reply(200, await ask(stage, jpeg));
    } catch (e) {
      const safe =
        /^(只读缓存，未找到这张图的记录|预算不足，已暂停新请求|视觉服务异常，已暂停新请求|视觉接口返回 [0-9]{3}|需核实模型或用量，已暂停新请求|识别结果不完整)$/.test(
          e.message,
        );
      reply(502, {
        error: safe ? e.message : "识别失败，请检查图片及本机服务",
        spent: ask.spent?.() ?? 0,
      });
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { values } = parseArgs({
    options: { budget: { type: "string", default: "0" } },
  });
  const budget = Number(values.budget);
  const key = process.env.DANQING_API_KEY;
  if (budget && !key) throw Error("请先在环境变量中配置 DANQING_API_KEY");
  const ask = recognizer({
    directory: ".playtest/objects",
    budget,
    key,
    log: ({ stage, ok, cost }) =>
      console.log(
        stage,
        ok ? "完成" : "未完成",
        "本次估算或预留 $" + cost.toFixed(5),
      ),
  });
  const app = await server({ ask, budget });
  app.listen(4189, "127.0.0.1", () =>
    console.log(
      "给家里添点年味 · http://127.0.0.1:4189",
      budget ? "本次启动上限 $" + budget : "只读本机缓存",
    ),
  );
}
