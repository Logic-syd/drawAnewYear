import { reviewed } from "./zoom.mjs";
import { linkScene } from "../scene.ts";
import { garmentDyes } from "../garmentDyes.ts";
import { planDyes } from "../palette.ts";
import { reviewDyes } from "../wardrobe.ts";

// Same stages as the browser. The answer key is not available here.
export function predict(source, response, checkCache = {}, visualOnly = false) {
  const empty = { people: [], regions: [], items: [] };
  if (!response || response.error)
    return { ...empty, error: response?.error ?? "缺少同请求记录" };
  let scene;
  try {
    const input = reviewed(source, response, checkCache);
    scene = {
      ...linkScene(input.scene),
      verification: input.check,
      initial: input.raw,
      usage: input.usage,
    };
  } catch (e) {
    return { ...empty, error: e.message || "人物或衣物格式错误" };
  }
  if (visualOnly) return { ...scene, items: [] };
  const { src, file, size, id } = source;
  const items = reviewDyes(file, size, garmentDyes(src, scene.regions)).map(
    (p) => ({ ...p, folder: id, source: file }),
  );
  const primary = planDyes(items)[0]?.garment.index;
  return { ...scene, items, primary };
}
