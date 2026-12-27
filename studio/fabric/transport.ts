// esbuild injects this transport into the 1.1 analysis worker only. Each
// file has at most one scene and one review. Never mix live and saved steps.
import type { Answer, RecordSet } from "./history.ts";
import { validAnswers } from "./history.ts";

type Send = typeof fetch;
export function recognitionSession(request: RecordSet, send: Send) {
  const prior = validAnswers(request) ? request.answers : [];
  let matches = 0,
    live = false,
    invalid = false;
  const answers: Answer[] = [];
  const fetchRequest: Send = async (input, init) => {
    const url = new URL(String(input));
    const step = url.pathname.slice(1);
    if (
      init?.method !== "POST" ||
      !(init.body instanceof Blob || init.body instanceof Uint8Array) ||
      (step !== "segment" && step !== "verify" && step !== "roles")
    ) {
      invalid = true;
      return send(input, init);
    }
    // The full scene and roles use a JPEG Blob. Face verification sends
    // the exact visible bytes of the PNG typed array (including subviews).
    const mime =
      new Headers(init.headers).get("Content-Type") ||
      (init.body instanceof Blob ? init.body.type : "");
    const body =
      init.body instanceof Blob ? init.body : new Uint8Array(init.body);
    const b = await crypto.subtle.digest(
      "SHA-256",
      await new Blob([
        JSON.stringify([step, url.search, mime]),
        body,
      ]).arrayBuffer(),
    );
    const hash = Array.from(new Uint8Array(b), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    const hit = prior[answers.length];
    if (!live && hit?.hash === hash && hit.step === step) {
      matches++;
      answers.push(hit);
      return new Response(JSON.stringify(hit.body), {
        headers: { "Content-Type": "application/json" },
      });
    }
    if (matches)
      throw Error("复核记录不一致，已停止复用。请关闭沿用后重新导入");
    live = true;
    const response = await send(input, init);
    if (!response.ok) {
      invalid = true;
      return response;
    }
    try {
      const body = await response.clone().json();
      if (body.sam || body.error) invalid = true;
      answers.push({ hash, step, body });
    } catch {
      invalid = true;
    }
    return response;
  };
  return {
    fetch: fetchRequest,
    finish() {
      if (matches && matches !== prior.length)
        throw Error("复核记录不完整，请关闭沿用后重新导入");
      const record = { model: request.model, answers };
      if (!invalid && validAnswers(record))
        return { ...record, reused: !!matches };
    },
  };
}
