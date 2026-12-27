// A dedicated worker receives one analysis job at a time. Isolate the
// transport from the original recognition logic and all historical builds.
// Neither the enclosing page nor other fetch calls are patched.
import { recognitionSession } from "./transport.ts";

let session: ReturnType<typeof recognitionSession> | undefined;
self.addEventListener(
  "message",
  (event: MessageEvent) => {
    session =
      event.data?.endpoint && event.data?.recognition
        ? recognitionSession(
            event.data.recognition,
            globalThis.fetch.bind(globalThis),
          )
        : undefined;
  },
  true,
);

function request(input: RequestInfo | URL, init?: RequestInit) {
  return session ? session.fetch(input, init) : globalThis.fetch(input, init);
}
function reply(value: any, options?: StructuredSerializeOptions) {
  if (session && value?.vision && !value.error)
    value.recognition = session.finish();
  session = undefined;
  globalThis.postMessage(value, options);
}
export { request as fetch, reply as postMessage };
