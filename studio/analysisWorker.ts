// Keep the verified person/garment pipeline intact. A second message reuses
// its worker (and expensive recipe index) for local curation and clean crops.
import "./worker.ts";
import { frameAssets, type FrameJob } from "./frameAssets.ts";

const analyze = self.onmessage!;
self.onmessage = async function (event: MessageEvent) {
  if (event.data?.kind !== "frames") return analyze.call(self, event);
  try {
    const result = await frameAssets(event.data as FrameJob);
    postMessage(result, {
      transfer: Object.values(result.crops).map((u) => u.buffer),
    });
  } catch (e) {
    postMessage({ error: e instanceof Error ? e.message : "制作题图失败" });
  }
};
