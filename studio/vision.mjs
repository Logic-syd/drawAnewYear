import { roleRequest, parseRoles, validFaces } from "./roleRequest.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const defaultModel = readFileSync(
  new URL("./model.txt", import.meta.url),
  "utf8",
).trim();
const prompt = readFileSync(
  new URL("./garments.txt", import.meta.url),
  "utf8",
).trim();
const validPoint = (q) =>
  Array.isArray(q) &&
  q.length === 2 &&
  q.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000);
function validPolygon(p) {
  return (
    Array.isArray(p) && p.length >= 3 && p.length <= 160 && p.every(validPoint)
  );
}
function decode(text) {
  return JSON.parse(
    text
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, "")
      .replace(/\x60{3}$/, ""),
  );
}
export function parse(text) {
  return garments(decode(text).regions);
}
function garments(regions) {
  if (!Array.isArray(regions) || regions.length > 12) throw Error();
  return regions.map(({ label, polygons, tone, anchors }) => {
    if (
      ![
        "外衣",
        "上衣",
        "裙摆",
        "衣袖",
        "衣领",
        "披帛",
        "裤装",
        "围裙",
        "长裙",
        "披风",
        "外袍",
        "马甲",
        "腰带",
      ].includes(label) ||
      (tone !== undefined &&
        ![
          "红",
          "粉",
          "橙",
          "黄",
          "绿",
          "青",
          "蓝",
          "紫",
          "棕",
          "黑",
          "白",
          "灰",
        ].includes(tone)) ||
      (anchors !== undefined &&
        (!Array.isArray(anchors) ||
          anchors.length < 1 ||
          anchors.length > 5 ||
          !anchors.every(validPoint))) ||
      !Array.isArray(polygons) ||
      !polygons.length ||
      polygons.length > 10 ||
      !polygons.every(validPolygon)
    )
      throw Error();
    return {
      label,
      polygons,
      ...(tone && { tone }),
      ...(anchors && { anchors }),
    };
  });
}
const scenePrompt = readFileSync(
  new URL("./people.txt", import.meta.url),
  "utf8",
).trim();
export function parseScene(text) {
  const raw = decode(text);
  if (!Array.isArray(raw.people) || raw.people.length > 32)
    throw Error("人物清单无效");
  const ids = new Map();
  const people = raw.people.map(({ id, kind, face, cue }) => {
    if (
      !Number.isSafeInteger(id) ||
      id < 1 ||
      id > 32 ||
      ids.has(id) ||
      !["女子", "男子", "孩童", "未明"].includes(kind) ||
      !validPoint(face) ||
      typeof cue !== "string" ||
      !cue.trim() ||
      cue.length > 60 ||
      /[<>\u0000-\u001f]/u.test(cue)
    )
      throw Error("人物标记无效");
    const person = { id, kind, face, cue: cue.trim() };
    ids.set(id, person);
    return person;
  });
  const regions = garments(raw.regions).map((g, i) => {
    const { owner, layer } = raw.regions[i];
    if (
      !ids.has(owner) ||
      !["主衣", "内搭", "外罩", "下装"].includes(layer) ||
      !g.tone ||
      !g.anchors ||
      ["衣领", "腰带"].includes(g.label)
    )
      throw Error("衣物归属无效");
    return { ...g, owner, layer };
  });
  return { people, regions };
}
function validateModel(name) {
  const model = name.trim();
  if (!model || /\s/.test(model)) throw Error("请检查 DANQING_MODEL 配置");
  if (/(?:^|[/:])(?:gpt-)?4\.1(?:$|[-.:/])/i.test(model))
    throw Error("此模型已停用，请清除旧的 DANQING_MODEL 配置。");
  return model;
}
// Shared with offline regression to fingerprint the exact production request.
export function garmentRequest(jpeg, model = defaultModel) {
  return request(jpeg, model, prompt, 2200);
}
export function sceneRequest(jpeg, model = defaultModel) {
  return request(jpeg, model, scenePrompt, 4800);
}
const closeupPrompt = readFileSync(
  new URL("./closeup.txt", import.meta.url),
  "utf8",
).trim();
export function closeupRequest(bytes, n, model = defaultModel) {
  if (!Number.isInteger(n) || n < 2 || n > 12) throw Error("复看请求数量错误");
  return request(
    bytes,
    model,
    closeupPrompt + "\n本次共 " + n + " 个有效格子。",
    1200,
    "png",
  );
}
export function parseCloseup(text, n) {
  const { verdicts } = decode(text);
  if (
    !Array.isArray(verdicts) ||
    verdicts.length !== n ||
    !verdicts.every((s) => ["人脸", "非人脸", "存疑"].includes(s))
  )
    throw Error("复看结果无效");
  return { verdicts };
}
function request(jpeg, model, prompt, max_completion_tokens, format = "jpeg") {
  return JSON.stringify({
    model,
    max_completion_tokens,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          {
            type: "image_url",
            image_url: {
              url:
                "data:image/" + format + ";base64," + jpeg.toString("base64"),
            },
          },
        ],
      },
    ],
  });
}
export function server({
  key,
  model = defaultModel,
  base = "https://api.openai.com/v1",
  send = fetch,
}) {
  model = validateModel(model);
  if (!key || !base) throw Error("请先配置 DANQING_API_KEY");
  const url = new URL(base.replace(/\/+$/, "") + "/chat/completions");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("请使用 HTTPS API 根地址");
  const html = readFileSync(
    new URL("../web/丹青工坊.html", import.meta.url),
    "utf8",
  )
    .replace('id="vision" hidden', 'id="vision"')
    .replace("__DANQING_MODEL__", () =>
      model
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;"),
    );
  return createServer(async (req, res) => {
    const host = "127.0.0.1:" + req.socket.localPort;
    const reply = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    if (req.headers.host !== host) return reply(403, {});
    if (req.url === "/" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/html;charset=utf-8",
        "Content-Security-Policy": "frame-ancestors 'none'; connect-src 'self'",
      });
      return res.end(html);
    }
    const n = Number(
      /^\/verify\?count=([2-9]|1[0-2])$/.exec(req.url)?.[1] ?? 0,
    );
    const faces = req.url.startsWith("/roles?faces=") ? req.url.slice(13) : "";
    const roleCount = validFaces(faces);
    if (
      req.method !== "POST" ||
      (!n && !roleCount && req.url !== "/segment") ||
      req.headers.origin !== "http://" + host ||
      req.headers["content-type"] !== (n ? "image/png" : "image/jpeg")
    )
      return reply(403, {});
    try {
      const chunks = [];
      let size = 0;
      for await (const buf of req) {
        size += buf.length;
        if (size > 2000000) return reply(413, {});
        chunks.push(buf);
      }
      const jpeg = Buffer.concat(chunks);
      if (
        n
          ? !jpeg
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : jpeg[0] !== 255 || jpeg[1] !== 216
      )
        return reply(400, {});
      const response = await send(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: n
          ? closeupRequest(jpeg, n, model)
          : roleCount
            ? roleRequest(jpeg, faces, model)
            : sceneRequest(jpeg, model),
      });
      if (!response.ok)
        return reply(502, { error: "视觉接口返回 " + response.status });
      const data = await response.json();
      const actual = validateModel(data.model ?? model);
      if (
        model === defaultModel &&
        actual !== model &&
        !actual.startsWith(model + "-")
      )
        return reply(502, { error: "视觉接口返回的模型与设置不符" });
      if (data.choices?.[0]?.finish_reason === "length")
        return reply(502, { error: "视觉输出不完整，本次未生成选题" });
      reply(200, {
        ...(n
          ? parseCloseup(data.choices[0].message.content, n)
          : roleCount
            ? parseRoles(data.choices[0].message.content, roleCount)
            : parseScene(data.choices[0].message.content)),
        model: actual,
      });
    } catch {
      reply(502, { error: "视觉请求失败或轮廓格式错误" });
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
