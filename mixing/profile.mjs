import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const source = (name) =>
  fileURLToPath(new URL("../src/" + name, import.meta.url));

// Only the experimental bundle opts in. The original implementation is
// still imported normally by the adapter, Studio and the reference game.
// Redirecting the core import covers preview, scoring and save validation.
export const previewCurve = {
  name: "mixing-02",
  setup(builder) {
    let active = false;
    builder.onResolve({ filter: /^spectral\.js$/ }, ({ importer }) => {
      if (importer !== source("core.ts")) return;
      active = true;
      return { path: source("paintCurve.ts") };
    });
    builder.onEnd(() => {
      if (!active) throw Error("未接入调色 0.2");
    });
  },
};

// Replay exactly the same core and brush in Node, isolated from the
// baseline imports. No shared module mutation or global mixer switch.
export async function previewEngine() {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: source(""),
      contents: `
        export { mix } from "./core.ts";
        export { Mixing } from "./mixing.ts";
        export { SeasonRound } from "./seasonRound.ts";
        export { Tutorial } from "./guide.ts";
      `,
    },
    plugins: [previewCurve],
    format: "esm",
    bundle: true,
    write: false,
  });
  const code = Buffer.from(outputFiles[0].contents).toString("base64");
  return import("data:text/javascript;base64," + code);
}
