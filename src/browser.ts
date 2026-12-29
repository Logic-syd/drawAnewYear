import { series, key, previousKey, startGame } from "./series.ts";
import { player } from "./ui.ts";
import type { diary } from "./trial/diary.ts";
import type { webFestival } from "./festival/web.ts";
// The shared pointer/asset adapter also serves editions without a diary
// or share cards. Only the seasonal entry imports those runtime modules.
export function playBrowser(extensions?: {
  festival: typeof webFestival | (() => undefined);
  notes: typeof diary;
}) {
  const canvas = document.querySelector("canvas")!;
  const layer = document.createElement("canvas");
  layer.width = 600;
  layer.height = 1121;
  const game = startGame(
    {
      read: () => localStorage.getItem(key) ?? "",
      write: (data) => localStorage.setItem(key, data),
    },
    () => localStorage.getItem(previousKey) ?? "",
  );
  const festival = series ? extensions?.festival(game, series, key) : undefined;
  // GitHub Pages serves versioned images. Keep just the next one warm. A
  // failed prefetch does not become a failed question and can be retried.
  let pending: HTMLImageElement | undefined;
  function preload() {
    const next = game.nextId;
    if (!next || PAINTINGS[next].startsWith("data:")) {
      pending = undefined;
      return;
    }
    // A guide or an album visit can finish loading without changing nextId.
    if (pending?.getAttribute("src") === PAINTINGS[next]) return;
    pending = new Image();
    pending.src = PAINTINGS[next];
  }
  firstPainting(PAINTINGS[game.art.id], (image) => {
    preload();
    const app = player(
      canvas.getContext("2d")!,
      layer.getContext("2d", { willReadFrequently: !series })!,
      image,
      game,
      (id, ready, failed) => {
        const src = PAINTINGS[id];
        const cached = pending;
        const next =
          cached &&
          cached.getAttribute("src") === src &&
          (!cached.complete || cached.naturalWidth)
            ? cached
            : new Image();
        const show = () => {
          next.onload = next.onerror = null;
          ready(next);
          preload();
        };
        if (next === cached && next.complete) return show();
        next.onload = show;
        next.onerror = failed;
        if (next !== cached) next.src = src;
      },
      undefined,
      undefined,
      extensions?.notes(game),
      festival,
      extensions && {
        read: () => localStorage.getItem(key + ".guide") ?? "",
        write: (v) => localStorage.setItem(key + ".guide", v),
      },
    );
    function resize() {
      const d = Math.min(devicePixelRatio, 3);
      canvas.width = innerWidth * d;
      canvas.height = innerHeight * d;
      canvas.style.width = innerWidth + "px";
      canvas.style.height = innerHeight + "px";
      app.resize(innerWidth, innerHeight, d);
    }
    window.onresize = resize;
    resize();
    let pointer: number | undefined;
    canvas.onpointerdown = (e) => {
      if (pointer !== undefined || e.button !== 0) return;
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      app.down(e.clientX, e.clientY);
    };
    canvas.onpointermove = (e) => {
      if (pointer === e.pointerId) {
        if (app.move(e.clientX, e.clientY)) canvas.style.cursor = "none";
      } else if (pointer === undefined)
        canvas.style.cursor = app.hover(e.clientX, e.clientY)
          ? "pointer"
          : "default";
    };
    const end = (e: PointerEvent) => {
      if (pointer !== e.pointerId) return;
      pointer = undefined;
      app.up(e.type !== "pointerup");
      canvas.style.cursor = "default";
    };
    canvas.onpointerup =
      canvas.onpointercancel =
      canvas.onlostpointercapture =
        end;
    const interrupt = () => {
      if (pointer === undefined) return;
      pointer = undefined;
      app.up(true);
      canvas.style.cursor = "default";
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) interrupt();
    });
    window.addEventListener("blur", interrupt);
  });
}

// Keep the first JPEG and retry handler out of the long-lived input closures.
function firstPainting(src: string, ready: (img: HTMLImageElement) => void) {
  const opening = document.getElementById("opening");
  const image = new Image();
  image.onerror = () => {
    if (opening) {
      opening.textContent = "画卷没打开，点这里重试";
      opening.onclick = () => {
        opening.textContent = "正在展卷…";
        image.src = src;
      };
    }
  };
  image.onload = () => {
    opening?.remove();
    image.onload = image.onerror = null;
    ready(image);
  };
  image.src = src;
}
