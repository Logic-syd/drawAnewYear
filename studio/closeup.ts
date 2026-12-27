import { zlibSync } from "fflate";
import type { Person, Scene } from "./scene.ts";

export type Verdict = "人脸" | "非人脸" | "存疑";
type ImageSize = { width: number; height: number };
// Look twice only where two heads are less than a face-width apart on a
// full-height phone preview. Positions on a narrow portrait are anisotropic.
export function crowded({ width, height }: ImageSize, people: Person[]) {
  const long = Math.max(width, height);
  return people
    .filter((p) =>
      people.some(
        (q) =>
          q.id !== p.id &&
          Math.hypot(
            (q.face[0] - p.face[0]) * width,
            (q.face[1] - p.face[1]) * height,
          ) <=
            72 * long,
      ),
    )
    .slice(0, 12);
}

// An exact PNG encoder for RGB scanlines keeps the request bytes identical
// in the browser worker and in Node's offline benchmark.
function png(w: number, h: number, lines: Uint8Array) {
  function chunk(name: string, data: Uint8Array) {
    const bytes = new Uint8Array(data.length + 12),
      view = new DataView(bytes.buffer);
    view.setUint32(0, data.length);
    bytes.set(new TextEncoder().encode(name), 4);
    bytes.set(data, 8);
    let crc = -1;
    for (const byte of bytes.subarray(4, -4)) {
      crc ^= byte;
      for (let k = 0; k < 8; k++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    view.setUint32(bytes.length - 4, ~crc);
    return bytes;
  }
  const header = new Uint8Array(13),
    view = new DataView(header.buffer);
  view.setUint32(0, w);
  view.setUint32(4, h);
  header.set([8, 2], 8);
  const chunks = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlibSync(lines, { level: 1 })),
    chunk("IEND", new Uint8Array()),
  ];
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return bytes;
}

export function faceSheet(src: ImageData, people: Person[]) {
  const subjects = crowded(src, people);
  if (!subjects.length) return null;
  const { width, height, data } = src;
  const cols = Math.ceil(Math.sqrt(subjects.length));
  const size = Math.floor(900 / cols),
    W = size * cols,
    H = size * Math.ceil(subjects.length / cols);
  const lines = new Uint8Array((1 + 3 * W) * H);
  const span = Math.max(width, height) * 0.145;
  for (const [index, p] of subjects.entries()) {
    const left = (index % cols) * size,
      top = Math.floor(index / cols) * size;
    for (let v = 5; v < size - 5; v++) {
      const y = Math.floor(
        (height * p.face[1]) / 1000 + span * ((v + 0.5) / size - 0.5),
      );
      if (y < 0 || y >= height) continue;
      for (let u = 5; u < size - 5; u++) {
        const x = Math.floor(
          (width * p.face[0]) / 1000 + span * ((u + 0.5) / size - 0.5),
        );
        if (x < 0 || x >= width) continue;
        const srcIndex = 4 * (y * width + x),
          dest = 1 + (top + v) * (3 * W + 1) + 3 * (left + u);
        const dx = Math.abs((u + 0.5) / size - 0.5),
          dy = Math.abs((v + 0.5) / size - 0.5);
        // Four short cyan ticks point to the centre without covering it.
        if (
          Math.min(dx, dy) < 0.005 &&
          Math.max(dx, dy) > 0.096 &&
          Math.max(dx, dy) < 0.16
        ) {
          lines.set([0, 245, 255], dest);
        } else {
          lines[dest] = data[srcIndex];
          lines[dest + 1] = data[srcIndex + 1];
          lines[dest + 2] = data[srcIndex + 2];
        }
      }
    }
  }
  return { ids: subjects.map((p) => p.id), image: png(W, H, lines) };
}
export type Verification = { ids: number[]; verdicts: Verdict[] };
export function applyVerification(scene: Scene, v: Verification): Scene {
  if (
    v.ids.length !== v.verdicts.length ||
    new Set(v.ids).size !== v.ids.length ||
    !v.ids.every((id) => scene.people.some((p) => p.id === id)) ||
    !v.verdicts.every((s) => ["人脸", "非人脸", "存疑"].includes(s))
  )
    throw Error("复看结果无效");
  const verdict = (id: number) => v.verdicts[v.ids.indexOf(id)];
  const people = scene.people.filter((p) => verdict(p.id) !== "非人脸");
  const regions = scene.regions
    .filter((g) => verdict(g.owner!) !== "非人脸")
    .map((g) =>
      verdict(g.owner!) === "存疑" ? { ...g, excluded: "人脸待确认" } : g,
    );
  return { people, regions };
}
