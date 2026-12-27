import { readFileSync } from "node:fs";
const prompt = readFileSync(
  new URL("./roles.txt", import.meta.url),
  "utf8",
).trim();
const modelName = readFileSync(
  new URL("./model.txt", import.meta.url),
  "utf8",
).trim();
export function validFaces(value) {
  if (typeof value !== "string" || !value || value.length > 120) return 0;
  const pairs = value.split("|");
  if (
    pairs.length > 12 ||
    !pairs.every((p) =>
      /^(?:0|[1-9]\d{0,2}|1000),(?:0|[1-9]\d{0,2}|1000)$/.test(p),
    )
  )
    return 0;
  return pairs.length;
}
export function roleRequest(image, faces, model = modelName) {
  if (!validFaces(faces)) throw Error("复核位置无效");
  return JSON.stringify({
    model,
    max_completion_tokens: 1200,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: prompt + "\n脸部中心点按顺序为 " + faces + "。",
          },
          {
            type: "image_url",
            image_url: {
              url: "data:image/jpeg;base64," + image.toString("base64"),
            },
          },
        ],
      },
    ],
  });
}
export function parseRoles(text, count) {
  const { roles } = JSON.parse(text);
  if (
    !Array.isArray(roles) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 12 ||
    roles.length !== count
  )
    throw Error("角色复核数量无效");
  return {
    roles: roles.map(({ clue, kind }) => {
      if (
        !["女子", "男子", "孩童", "未明"].includes(kind) ||
        typeof clue !== "string" ||
        !clue.trim() ||
        clue.length > 64 ||
        /[<>\u0000-\u001f]/u.test(clue)
      )
        throw Error("角色复核无效");
      return { clue: clue.trim(), kind };
    }),
  };
}
