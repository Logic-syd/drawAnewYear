// An independent garment-construction check. No title, answer, colour name,
// proposed garment label or other model text is transmitted with the crop.
import { readFileSync } from "node:fs";
const defaultModel = readFileSync(
  new URL("../model.txt", import.meta.url),
  "utf8",
).trim();
const prompt = readFileSync(
  new URL("./lower.txt", import.meta.url),
  "utf8",
).trim();
export function validLower(value) {
  return (
    typeof value === "string" &&
    /^(?:[1-9]?\d|[1-9]\d\d|1000),(?:[1-9]?\d|[1-9]\d\d|1000)\|(?:[1-9]?\d|[1-9]\d\d|1000),(?:[1-9]?\d|[1-9]\d\d|1000)$/.test(
      value,
    )
  );
}
export function lowerRequest(jpeg, points, model = defaultModel) {
  if (!validLower(points)) throw Error("衣物复核位置无效");
  const [face, cloth] = points.split("|");
  return JSON.stringify({
    model,
    max_completion_tokens: 450,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text:
              prompt +
              `\n女子脸部中心 ${face}，需要辨认的布料内一点 ${cloth}。`,
          },
          {
            type: "image_url",
            image_url: {
              url: "data:image/jpeg;base64," + jpeg.toString("base64"),
            },
          },
        ],
      },
    ],
  });
}
export function parseLower(content) {
  const { structure, evidence, label } = JSON.parse(content);
  if (
    !["裤装", "长裙", "不明"].includes(label) ||
    !["分腿双筒", "连片裙摆", "不明"].includes(structure) ||
    typeof evidence !== "string" ||
    !evidence.trim() ||
    evidence.length > 80 ||
    /[<>\u0000-\u001f]/u.test(evidence)
  )
    throw Error("衣物复核结果无效");
  return { structure, evidence: evidence.trim(), label };
}
