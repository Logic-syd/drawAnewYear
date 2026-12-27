import { series, key, previousKey, startGame } from "../series.ts";
import { player } from "../ui.ts";
import { brush, type Ctx } from "../brush.ts";
import { storage, wechatNotes } from "./wxNotes.ts";
import { nativeTools, sharePayload } from "./wxShare.ts";
import { artPackages } from "./packages.ts";
import { Festival } from "./screen.ts";
import { calendarKey, invitation } from "./day.ts";

declare const WX_GROUPS: Record<string, string>;

// In a WeChat game the FIRST canvas is the physical screen.
const screen = wx.createCanvas();
const board = wx.createCanvas();
const layer = wx.createCanvas();
const display = screen.getContext("2d") as unknown as Ctx;
const context = board.getContext("2d") as unknown as Ctx;
const game = startGame(storage(key), storage(previousKey).read);
const deck = series!;
function launch() {
  try {
    return wx.getLaunchOptionsSync?.()?.query;
  } catch {
    return;
  }
}
const query = launch();
const festival = new Festival(
  game,
  deck,
  storage(calendarKey),
  nativeTools(),
  query,
);
const notes = wechatNotes(game);
let stage: ReturnType<typeof player> | undefined;
let pointer: number | undefined;
let ratio = 1,
  w = 0,
  h = 0,
  top = 0;
let failed = false,
  progress = 0,
  foreground = true;
let picture: { id: string; source: CanvasImageSource } | undefined;

const request = artPackages(WX_GROUPS, ({ name, success, fail, progress }) => {
  if (!wx.loadSubpackage) return success(); // Older hosts can mount all assets at launch.
  const task = wx.loadSubpackage({ name, success, fail, complete() {} });
  task?.onProgressUpdate?.((info) => progress(info.progress));
});
function load(
  id: string,
  ready: (i: CanvasImageSource) => void,
  failed: () => void,
  progress?: (p: number) => void,
) {
  if (picture?.id === id) return ready(picture.source);
  function decode(path: string) {
    const image = wx.createImage();
    let live = true;
    const timeout = setTimeout(() => finish(false), 15000);
    function finish(ok: boolean) {
      if (!live) return;
      live = false;
      clearTimeout(timeout);
      image.onload = image.onerror = () => {};
      if (!ok) return failed();
      const source = image as unknown as CanvasImageSource;
      if (game.art.id === id) picture = { id, source };
      ready(source);
    }
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    try {
      image.src = path;
    } catch {
      finish(false);
    }
  }
  if (id === "T00") decode("T00.jpg");
  else request(id, decode, failed, progress);
}
function present() {
  if (!foreground) return;
  display.fillStyle = "#9a191e";
  display.fillRect(0, 0, screen.width, screen.height);
  display.drawImage(
    board as unknown as CanvasImageSource,
    0,
    Math.round(top * ratio),
  );
}
function opening() {
  const { at, path, text, box } = brush(context);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  box(0, 0, w, h, 0, "#9a191e");
  const k = Math.min(1, w / 300);
  at(w / 2 - 125 * k, h / 2 - 86 * k, k, () => path(TITLE, "#ffe19b"));
  text(
    failed ? "画卷没打开，点这里重试" : "正在展卷…",
    w / 2,
    h / 2 + 12,
    17,
    "#fff4cd",
    true,
    true,
  );
  if (!failed) {
    box(w / 2 - 90, h / 2 + 44, 180, 4, 2, "#641811");
    if (progress > 2)
      box(w / 2 - 90, h / 2 + 44, progress * 1.8, 4, 2, "#efcc80");
  }
  present();
}
function end(cancel: boolean) {
  if (!stage || pointer === undefined) return;
  pointer = undefined;
  if (stage.up(cancel)) present();
}
function resize() {
  end(true);
  const info = wx.getWindowInfo?.() ?? wx.getSystemInfoSync();
  const { windowWidth, windowHeight, safeArea, pixelRatio } = info;
  w = windowWidth;
  let menuBottom = 0;
  try {
    menuBottom = wx.getMenuButtonBoundingClientRect?.()?.bottom || 0;
  } catch {}
  top = Math.max(safeArea?.top || 0, menuBottom) + 4;
  const bottom = Math.min(windowHeight, safeArea?.bottom || windowHeight);
  h = bottom - top;
  if (!(h > 0)) {
    top = 0;
    h = windowHeight;
  }
  ratio = Math.min(3, pixelRatio || 1);
  screen.width = board.width = Math.round(w * ratio);
  screen.height = Math.round(windowHeight * ratio);
  board.height = Math.round(h * ratio);
  if (stage) {
    stage.resize(w, h, ratio);
    present();
  } else opening();
}
function start() {
  progress = 0;
  failed = false;
  opening();
  load(
    game.art.id,
    (img) => {
      stage = player(
        context,
        layer.getContext("2d") as unknown as Ctx,
        img,
        game,
        load,
        present,
        undefined,
        notes,
        festival,
        storage(key + ".guide"),
      );
      stage.resize(w, h, ratio);
      present();
    },
    () => {
      failed = true;
      opening();
    },
    (n) => {
      progress = n;
      opening();
    },
  );
}
wx.onTouchStart((e) => {
  if (!stage) {
    if (failed) start();
    return;
  }
  if (pointer !== undefined || !foreground) return;
  const t = e.changedTouches[0];
  if (!t || t.clientY < top || t.clientY >= h + top) return;
  pointer = t.identifier;
  stage.down(t.clientX, t.clientY - top);
  present();
});
wx.onTouchMove((e) => {
  if (!stage || pointer === undefined) return;
  for (const t of e.changedTouches) {
    if (t.identifier === pointer && stage.move(t.clientX, t.clientY - top))
      present();
  }
});
wx.onTouchEnd((e) => {
  if (e.changedTouches.some((t) => t.identifier === pointer)) end(false);
});
wx.onTouchCancel((e) => {
  if (
    !e?.changedTouches?.length ||
    e.changedTouches.some((t) => t.identifier === pointer)
  )
    end(true);
});
wx.onHide(() => {
  foreground = false;
  end(true);
  notes.visible(false);
});
wx.onWindowResize?.(resize);
let lastEntry = invitation(query, deck);
wx.onShow((options) => {
  end(true);
  foreground = true;
  notes.visible(true);
  const req = invitation(options?.query, deck);
  // Some clients deliver the same launch query again on every resume,
  // e.g. after the share sheet. Never interrupt a second time for that.
  const different =
    req && (lastEntry?.id !== req.id || lastEntry.rating !== req.rating);
  lastEntry = req;
  festival.onShow(different ? options.query : undefined);
  if (stage) present();
  else opening();
});

function menu(friend: boolean) {
  notes.activity?.("invite");
  return sharePayload(festival.cover, friend);
}
wx.onShareAppMessage?.(() => menu(true));
wx.onShareTimeline?.(() => menu(false));
wx.showShareMenu?.({
  withShareTicket: false,
  menus:
    typeof wx.onShareTimeline === "function"
      ? ["shareAppMessage", "shareTimeline"]
      : ["shareAppMessage"],
});
resize();
start();
