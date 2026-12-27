import { key, previousKey, startGame } from "./series.ts";
import { player } from "./ui.ts";
import type { Ctx } from "./brush.ts";
const screen = wx.createCanvas();
const layer = wx.createCanvas();
layer.width = 600;
layer.height = 1121;
const game = startGame(
  {
    read: () => wx.getStorageSync(key),
    write: (data) => wx.setStorageSync(key, data),
  },
  () => wx.getStorageSync(previousKey),
);
const img = wx.createImage();
img.onload = () => {
  const ctx = screen.getContext("2d") as unknown as Ctx;
  const {
    windowWidth: w,
    windowHeight: h,
    pixelRatio,
    safeArea,
  } = wx.getWindowInfo();
  const top =
    Math.max(safeArea?.top ?? 0, wx.getMenuButtonBoundingClientRect().bottom) +
    4;
  const bottom = Math.min(h, safeArea?.bottom ?? h);
  const d = Math.min(3, pixelRatio);
  screen.width = w * d;
  screen.height = h * d;
  const board = wx.createCanvas();
  board.width = screen.width;
  board.height = (bottom - top) * d;
  const stage = player(
    board.getContext("2d") as unknown as Ctx,
    layer.getContext("2d") as unknown as Ctx,
    img as unknown as CanvasImageSource,
    game,
    (id, ready, failed) => {
      const next = wx.createImage();
      next.onload = () => ready(next as unknown as CanvasImageSource);
      next.onerror = failed;
      next.src = file(id);
    },
    show,
  );
  stage.resize(w, bottom - top, d);
  function show() {
    ctx.fillStyle = "#9a191e";
    ctx.fillRect(0, 0, screen.width, screen.height);
    ctx.drawImage(board as unknown as CanvasImageSource, 0, top * d);
  }
  show();
  wx.onShow(show);
  let pointer: number | undefined;
  wx.onTouchStart((e) => {
    if (pointer !== undefined) return;
    const t = e.changedTouches[0];
    if (!t) return;
    pointer = t.identifier;
    stage.down(t.clientX, t.clientY - top);
    show();
  });
  wx.onTouchMove((e) => {
    for (const t of e.changedTouches)
      if (t.identifier === pointer && stage.move(t.clientX, t.clientY - top))
        show();
  });
  function end(cancel: boolean) {
    pointer = undefined;
    if (stage.up(cancel)) show();
  }
  wx.onTouchEnd((e) => {
    if (e.changedTouches.some((t) => t.identifier === pointer)) end(false);
  });
  wx.onTouchCancel(() => end(true));
};
function file(id: string) {
  return id === "mirror" ? "mirror.jpg" : "art/" + id + ".jpg";
}
img.src = file(game.art.id);
