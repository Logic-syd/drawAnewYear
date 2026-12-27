// Optional, tightly scoped review. Store a validated receipt with the scene;
// a cache hit must never lead to a subsequent billable request.
import { recognitionSession as original } from "../fabric/transport.ts";
import type { RecordSet } from "../fabric/history.ts";
import { reviewRecord } from "./receipt.ts";
export function recognitionSession(request: RecordSet, send: typeof fetch) {
  const session = original(request, send);
  let used = false,
    failed = false;
  const fetchRequest: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname !== "/lower") return session.fetch(input, init);
    if (
      used ||
      init?.method !== "POST" ||
      !(init.body instanceof Blob) ||
      init.body.type !== "image/jpeg"
    )
      throw Error("每幅画只能补看一次下装");
    used = true;
    const scene = session.finish();
    if (!scene) return send(input, init);
    const answer = scene.answers[0].body;
    const bytes = new Blob(["lower/v1", url.search, init.body]);
    const sum = await crypto.subtle.digest(
      "SHA-256",
      await bytes.arrayBuffer(),
    );
    const hash = Array.from(new Uint8Array(sum), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
    if (scene.reused) {
      const saved = reviewRecord(answer.construction, request.model);
      if (!saved || saved.hash !== hash)
        return Response.json(
          { error: "本机未保存这次衣物复核，请关闭沿用后重新导入" },
          { status: 409 },
        );
      return Response.json(saved);
    }
    failed = true;
    const response = await send(input, init);
    if (response.ok) {
      const result = reviewRecord(
        { ...(await response.clone().json()), hash },
        request.model,
      );
      if (!result) throw Error("衣物复核结果无效");
      answer.construction = result;
      failed = false;
    }
    return response;
  };
  return {
    fetch: fetchRequest,
    finish: () => (failed ? undefined : session.finish()),
  };
}
