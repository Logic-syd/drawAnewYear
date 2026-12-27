import qrcode from "qrcode-generator";
import type { Order } from "../mama.ts";
import type { PlaySession } from "../seasonRound.ts";
import {
  calendarKey,
  invitation,
  publicGame,
  shareQuery,
  shareTitle,
} from "./day.ts";
import { poster, type Card, type ShareTools } from "./card.ts";
import { Festival } from "./screen.ts";

// Links carry the question and a friendly score only. Never copy a local
// filename, a preview credential, a diary fragment or unrelated query fields.
function link(card: Card) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const host =
    /^https?:$/.test(location.protocol) && !local
      ? location.origin + new URL("./", location.href).pathname
      : publicGame;
  const base = host.length < 160 ? host : publicGame;
  return base + "?" + shareQuery(card.art.id, card.dye.rating);
}
function matrix(card: Card) {
  // A public invitation is 62–65 ASCII bytes. Version 4-L fits this even
  // with a four-digit mark, leaving a four-module clear margin all around.
  const qr = qrcode(0, "L");
  qr.addData(link(card));
  qr.make();
  const rows = Array.from({ length: qr.getModuleCount() }, (_, i) => i);
  return rows.map((i) => rows.map((j) => qr.isDark(i, j)));
}
function sheet(hint: string) {
  const dialog = document.createElement("section");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", hint);
  dialog.style.cssText =
    "position:fixed;inset:0;z-index:6;background:#0d2525f5;color:#ffefc3;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:14px;font:16px/1.5 serif";
  const label = document.createElement("div");
  label.textContent = hint;
  const back = document.createElement("button");
  back.textContent = "返回";
  back.style.cssText =
    "background:#fff7e6;color:#123f3d;font:inherit;border:none;border-radius:8px;min-width:105px;min-height:44px;cursor:pointer";
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };
  function close() {
    dialog.remove();
    document.removeEventListener("keydown", onKey);
  }
  back.onclick = close;
  const row = document.createElement("div");
  row.style.cssText = "display:flex;align-items:center;gap:14px";
  row.append(back);
  dialog.append(label, row);
  // Touch browsers can aim a synthetic click at the new sheet, although
  // the original touch began on the canvas underneath the sheet.
  let pressed = false;
  dialog.addEventListener(
    "pointerdown",
    () => {
      pressed = true;
    },
    true,
  );
  dialog.addEventListener(
    "click",
    (event) => {
      if (event.detail && !pressed) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
      pressed = false;
    },
    true,
  );
  document.body.append(dialog);
  document.addEventListener("keydown", onKey);
  back.focus();
  return { row, put: (el: HTMLElement) => dialog.insertBefore(el, row), close };
}
function manual(url: string) {
  const { put } = sheet("长按复制链接，发给朋友就能玩同一题");
  const field = document.createElement("textarea");
  field.setAttribute("aria-label", "好友同题链接");
  field.value = url;
  field.readOnly = true;
  field.style.cssText =
    "width:min(80vw,480px);min-height:110px;padding:12px;font:16px/1.55 sans-serif;color:#123f3d;background:#fff8e9;word-break:break-all;border-radius:8px";
  put(field);
  field.focus();
  field.select();
}
async function copy(card: Card) {
  const url = link(card);
  try {
    await navigator.clipboard.writeText(url);
    return "同题链接已复制，去发给朋友吧";
  } catch {
    manual(url);
    return "把链接发给朋友，试试谁更像";
  }
}
async function invite(card: Card) {
  try {
    await navigator.share({
      title: "画个中国年 · 妈妈的新衣",
      text: shareTitle(card.art, card.dye.rating),
      url: link(card),
    });
    return "也可以存下年签，晒晒你的手艺";
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return "年签还在这儿，想发再发";
    return copy(card);
  }
}
async function save(card: Card) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1590;
  const c = canvas.getContext("2d")!;
  c.scale(3, 3);
  poster(c, card, matrix(card));
  const data = canvas.toDataURL("image/png");
  if (data.length < 100) throw Error();
  const { put, row } = sheet("长按图片保存年签，或点下方下载");
  const picture = new Image();
  picture.src = data;
  picture.alt = card.art.parts[0].name + "年签";
  picture.style.cssText =
    "display:block;max-height:calc(100% - 144px);max-width:92vw;min-height:0;object-fit:contain;touch-action:auto;-webkit-touch-callout:default";
  put(picture);
  const download = document.createElement("a");
  download.download = "画个中国年-" + card.art.parts[0].name + ".png";
  download.href = data;
  download.textContent = "下载年签";
  download.style.cssText =
    "text-decoration:none;padding:10px 24px;color:#fff4d6;background:#b2221c;border-radius:8px";
  row.append(download);
  return "朋友识别年签上的码，也能调同一色";
}
// Native Web Share needs the release event for a touch gesture, while
// painting and score effects need pointerdown to remain immediate.
function onRelease(action: (card: Card) => Promise<string>) {
  return (card: Card) => {
    if (!navigator.userActivation || navigator.userActivation.isActive)
      return action(card);
    return new Promise<string>((resolve) => {
      const done = (e: Event) => {
        window.removeEventListener("pointerup", done);
        window.removeEventListener("pointercancel", done);
        window.clearTimeout(timer);
        if (e.type === "pointerup") resolve(action(card));
        else resolve("年签还在这儿，想发再发");
      };
      const timer = window.setTimeout(() => done(new Event("timeout")), 6000);
      window.addEventListener("pointerup", done);
      window.addEventListener("pointercancel", done);
    });
  };
}
export function webFestival(
  game: PlaySession,
  deck: Order[],
  progressKey: string,
) {
  const native = typeof navigator.share === "function";
  const tools: ShareTools = {
    matrix,
    save,
    inviteLabel: native ? "发给朋友" : "复制同题链接",
    invite: onRelease(native ? invite : copy),
    copy: native ? onRelease(copy) : undefined,
  };
  const url = new URL(location.href);
  const query = {
    challenge: url.searchParams.get("challenge"),
    mark: url.searchParams.get("mark"),
  };
  const festival = new Festival(
    game,
    deck,
    {
      read: () => localStorage.getItem(calendarKey) ?? "",
      write: (v) => localStorage.setItem(calendarKey, v),
    },
    tools,
    query,
  );
  if (invitation(query, deck)) {
    url.searchParams.delete("challenge");
    url.searchParams.delete("mark");
    try {
      history.replaceState(history.state, "", url.href);
    } catch {
      /* A sandboxed page can forbid replacing its address. */
    }
  }
  function back() {
    try {
      game.syncProgress?.(localStorage.getItem(progressKey) ?? "");
    } catch {
      /* Private storage. */
    }
    festival.onShow();
  }
  window.addEventListener("storage", (e) => {
    if (
      e.key === calendarKey ||
      (e.key === progressKey && e.newValue && game.syncProgress?.(e.newValue))
    )
      festival.onShow();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) back();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) back();
  });
  return festival;
}
