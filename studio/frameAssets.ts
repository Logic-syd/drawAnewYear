import type { prepareFrames } from "./autoFrame.ts";
import type { Scene } from "./scene.ts";
import { curate } from "./curate.ts";

export type FrameJob = {
  kind: "frames";
  image: Uint8Array;
  plan: ReturnType<typeof prepareFrames>;
  scene: Scene;
  folder: string;
  legacy: boolean;
};

function dataURI(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(Error("无法读取题面预览"));
    reader.readAsDataURL(blob);
  });
}

// Never burn the answer ring or annotations into an asset. Extract at 1:1
// from the exact base used by the colour solver, including on HiDPI screens.
export async function frameAssets({
  image,
  scene,
  folder,
  plan,
  legacy,
}: FrameJob) {
  const source = await createImageBitmap(
    new Blob([new Uint8Array(image)], { type: "image/png" }),
  );
  const crops: Record<string, Uint8Array> = {};
  try {
    const factor = Math.min(1, 960 / Math.max(source.width, source.height));
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(source.width * factor)),
      Math.max(1, Math.round(source.height * factor)),
    );
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const artwork = await dataURI(
      await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 }),
    );
    if (!legacy) {
      canvas.width = source.width;
      canvas.height = source.height;
      ctx.drawImage(source, 0, 0);
      plan = curate(
        ctx.getImageData(0, 0, canvas.width, canvas.height),
        scene,
        plan.frames,
        folder,
      );
    }
    for (const f of plan.frames) {
      if (!f.file || f.mode === "full") continue;
      const [x, y, w, h] = f.focus;
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(source, x, y, w, h, 0, 0, w, h);
      const png = await canvas.convertToBlob({ type: "image/png" });
      crops[f.file.slice(f.file.indexOf("/") + 1)] = new Uint8Array(
        await png.arrayBuffer(),
      );
    }
    return { artwork, crops, plan };
  } finally {
    source.close();
  }
}
