import { chromium } from "playwright-core";

// Generate only the two views of the current question. Do not send annotations,
// source files, other questions or the scoring key to the reviewer.
export async function judgeRequests({ instructions, images, cases }) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--no-sandbox", "--force-color-profile=srgb", "--disable-gpu"],
  });
  try {
    const page = await browser.newPage({ offline: true });
    const frames = await page.evaluate(
      async ({ images, cases }) => {
        const loaded = new Map();
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { alpha: false });
        const result = [];
        for (const {
          image,
          focus: [x, y, w, h],
          sample: [u, v],
        } of cases) {
          if (!loaded.has(image)) {
            const img = new Image();
            if (!/^data:image\/(?:png|jpe?g|webp);base64,/.test(images[image]))
              throw Error("验题必须使用本地图片");
            img.src = images[image];
            await img.decode();
            loaded.set(image, img);
          }
          const img = loaded.get(image);
          const sx = img.width / 1000,
            sy = img.height / 1000;
          const scale = 768 / Math.max(w * sx, h * sy);
          canvas.width = Math.round(w * sx * scale);
          canvas.height = Math.round(h * sy * scale);
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(
            img,
            x * sx,
            y * sy,
            w * sx,
            h * sy,
            0,
            0,
            canvas.width,
            canvas.height,
          );
          const clean = canvas.toDataURL("image/jpeg", 0.96);
          const radius = Math.max(
            11,
            Math.min(canvas.width, canvas.height) * 0.034,
          );
          ctx.beginPath();
          ctx.arc(
            ((u - x) / w) * canvas.width,
            ((v - y) / h) * canvas.height,
            radius,
            0,
            2 * Math.PI,
          );
          ctx.lineWidth = 6;
          ctx.strokeStyle = "#251d17";
          ctx.stroke();
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = "#fff";
          ctx.stroke();
          result.push([clean, canvas.toDataURL("image/jpeg", 0.96)]);
        }
        return result;
      },
      { images, cases },
    );
    return cases.map(({ id, prompt }, i) => {
      const content = [
        {
          type: "text",
          text: [
            instructions,
            "图一为未标注题面，图二为同一题面的取色位置。以白圈中心为准。",
            "题目编号 " + id,
            "题干 " + prompt,
          ].join("\n"),
        },
        ...frames[i].map((url) => ({ type: "image_url", image_url: { url } })),
      ];
      return {
        id,
        body: JSON.stringify({
          model: "gpt-6.1-sol",
          max_completion_tokens: 1000,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content }],
        }),
      };
    });
  } finally {
    await browser.close();
  }
}

export function parseJudgment(id, content) {
  let row;
  try {
    row = JSON.parse(content);
  } catch {
    throw Error("验题结果应为 JSON");
  }
  if (
    typeof id !== "string" ||
    !id ||
    row?.id !== id ||
    !["pass", "reject", "review"].includes(row.decision)
  )
    throw Error("验题结果的题号或结论无效");
  return { id, decision: row.decision };
}
