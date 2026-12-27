// Optional same-origin playtest server. GitHub Pages builds have no
// receiver meta tag, so they never make these requests.
import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  mkdirSync,
  readFileSync as file,
  readdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createHash, timingSafeEqual, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { season } from "../season.mjs";
import { decodeReport, encodeReport } from "../../src/trial/records.ts";

const base = fileURLToPath(new URL("../../", import.meta.url));
const ids = new Set(season.map((c) => c.id));
const hash = (s) => createHash("sha256").update(s).digest();
const lifetime = 90 * 86400000;
const maxBody = 9000;
export function playtestServer({
  dbFile,
  admin,
  origin,
  now = Date.now,
  site = join(base, "web/season/site"),
}) {
  if (!admin || admin.length < 24)
    throw Error("请设置至少 24 位的独立管理口令");
  if (
    origin &&
    (new URL(origin).origin !== origin || new URL(origin).protocol !== "https:")
  )
    throw Error("请填写不带路径的 HTTPS 域名");
  const adminProof = hash("Bearer " + admin);
  const docs = new Map();
  for (const name of ["index.html", "notes.html"]) {
    const html = file(join(site, name), "utf8");
    const head = html.replace(
      /<meta charset="utf-8"\s*\/?>/,
      (m) => m + '<meta name="playtest-receiver" content="1">',
    );
    if (head === html) throw Error("请运行 npm run season 更新网页");
    docs.set("/" + name, head);
  }
  const pictures = new Set(
    readdirSync(join(site, "silk"))
      .filter((x) => /^[A-Z]\d\d-[\da-f]{12}\.jpg$/.test(x))
      .map((x) => "/silk/" + x),
  );
  if (dbFile !== ":memory:")
    mkdirSync(dirname(dbFile), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbFile);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, digest BLOB NOT NULL, revision INTEGER NOT NULL, touched INTEGER NOT NULL, code TEXT NOT NULL); CREATE INDEX IF NOT EXISTS expiry ON notes(touched);",
  );
  const lookup = db.prepare("SELECT digest,revision FROM notes WHERE id=?");
  const upsert = db.prepare(
    "INSERT INTO notes VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,touched=excluded.touched,code=excluded.code WHERE excluded.revision>notes.revision AND notes.digest=excluded.digest",
  );
  const read = db.prepare("SELECT code FROM notes ORDER BY touched DESC");
  const remove = db.prepare("DELETE FROM notes WHERE id=? AND digest=?");
  const expire = db.prepare("DELETE FROM notes WHERE touched<=?");
  const count = db.prepare("SELECT count(*) AS n FROM notes");
  const purge = () => expire.run(now() - lifetime);
  purge();
  const sweep = setInterval(purge, 3600000);
  sweep.unref();
  // Bounds apply to the service, without keeping IP addresses or user agents.
  let tokens = 400,
    at = now();
  function limited() {
    const stamp = now();
    tokens = Math.min(400, tokens + Math.max(0, stamp - at) * 0.1);
    at = stamp;
    if (tokens < 1) return true;
    tokens--;
    return false;
  }
  const server = createServer(
    { requestTimeout: 12000, headersTimeout: 9000, maxHeaderSize: 8192 },
    async (req, res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Frame-Options", "DENY");
      const end = (status, body, type = "text/plain; charset=utf-8") => {
        if (res.destroyed || res.headersSent) return;
        res.statusCode = status;
        if (body !== undefined) res.setHeader("Content-Type", type);
        res.end(body);
      };
      try {
        const host = req.headers.host || "";
        if (
          !origin &&
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(host)
        )
          return end(403);
        const path = (req.url || "").split("?")[0];
        const method = req.method;
        if (path !== "/api/notes") {
          if (method !== "GET" && method !== "HEAD") return end(405);
          const html = docs.get(path === "/" ? "/index.html" : path);
          if (html) return end(200, html, "text/html; charset=utf-8");
          if (pictures.has(path)) {
            res.setHeader("Cache-Control", "public, max-age=604800, immutable");
            return end(200, file(join(site, path)), "image/jpeg");
          }
          if (path === "/favicon.ico") return end(204);
          return end(404);
        }
        if (
          req.headers.origin &&
          req.headers.origin !== (origin || "http://" + host)
        )
          return end(403);
        if (req.headers["sec-fetch-site"] === "cross-site") return end(403);
        if (limited()) return end(429);
        if (method === "GET") {
          if (
            !timingSafeEqual(hash(req.headers.authorization || ""), adminProof)
          )
            return end(401);
          purge();
          return end(
            200,
            JSON.stringify(read.all().map((row) => row.code)),
            "application/json",
          );
        }
        if (!["PUT", "DELETE"].includes(method)) return end(405);
        if (
          !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")
        )
          return end(415);
        if (Number(req.headers["content-length"]) > maxBody) return end(413);
        const chunks = [];
        let size = 0;
        for await (const buf of req) {
          size += buf.length;
          if (size > maxBody) return end(413);
          chunks.push(buf);
        }
        let note, access, code;
        try {
          const input = JSON.parse(Buffer.concat(chunks).toString());
          if (
            !input ||
            typeof input.access !== "string" ||
            !/^[a-f0-9]{24}\.[a-f0-9]{48}$/.test(input.access)
          )
            return end(400);
          note = decodeReport(input.code, ids);
          if (!input.access.startsWith(note.id + ".")) return end(400);
          access = hash(input.access);
          code = encodeReport(note);
        } catch {
          return end(400);
        }
        const prev = lookup.get(note.id);
        if (prev && !timingSafeEqual(prev.digest, access)) return end(403);
        if (method === "DELETE") {
          remove.run(note.id, access);
          return end(204);
        }
        if (!prev && count.get().n >= 15000) return end(503);
        upsert.run(note.id, access, note.revision, now(), code);
        return end(204);
      } catch {
        return end(500);
      }
    },
  );
  server.once("close", () => {
    clearInterval(sweep);
    db.close();
  });
  return server;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const dir = resolve(process.env.DANQING_STATS_DIR || join(base, ".playtest"));
  const port = Number(process.env.PORT || 3177);
  const host = process.env.HOST || "127.0.0.1";
  const origin = process.env.DANQING_STATS_ORIGIN;
  const local = ["localhost", "127.0.0.1", "::1"].includes(host);
  if (!local && (!origin || !process.env.DANQING_STATS_TOKEN))
    throw Error("非本机服务需显式配置 HTTPS 域名和独立管理口令");
  process.umask(0o077);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let admin = process.env.DANQING_STATS_TOKEN;
  if (!admin) {
    const secret = join(dir, "admin.txt");
    if (!existsSync(secret))
      writeFileSync(secret, randomBytes(32).toString("base64url"), {
        mode: 0o600,
        flag: "wx",
      });
    admin = file(secret, "utf8").trim();
    console.log("本机管理口令保存在", secret);
  }
  const s = playtestServer({
    dbFile: join(dir, "sessions.sqlite"),
    admin,
    origin,
  });
  s.listen(port, host, () => {
    const url =
      origin ||
      "http://" + (host === "::1" ? "[::1]" : host) + ":" + s.address().port;
    console.log("试玩入口", url + "/");
    console.log("数据看板", url + "/notes.html");
  });
}
