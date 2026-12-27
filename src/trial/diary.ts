import { localKeyFor } from "../edition.ts";
import type { PlaySession } from "../seasonRound.ts";
import { TrialLog, type TrialActions } from "./log.ts";
import { randomId, summarize } from "./records.ts";

function setting(name: string) {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}
function saveSetting(name: string, value?: string) {
  try {
    if (value === undefined) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
    return true;
  } catch {
    return false;
  }
}

export function diary(game: PlaySession): TrialActions | undefined {
  // An old embedded browser without these APIs must still be able to play.
  if (!window.crypto?.getRandomValues) return;
  const key = localKeyFor("nian.cloak.playtest.1"),
    // Respect the player’s opt-out across test editions.
    pausedKey = "nian.cloak.playtest.1.paused",
    permitKey = key + ".share";
  const endpoint = "./api/notes";
  const get = (id: string) => document.getElementById(id)!;
  const dialog = get("diary"),
    message = get("noteMessage");
  const text = get("noteText") as HTMLTextAreaElement;
  const canUpload =
    !!document.querySelector('meta[name="playtest-receiver"]') &&
    (location.protocol === "https:" ||
      ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
  const ids = new Set(game.works.map((a) => a.id));
  let paused = setting(pausedKey) === "1";
  let permit = canUpload ? setting(permitKey) : null;
  let synced = 0,
    syncProblem = false,
    busy: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let clearing = false;
  let deferredView = "";
  const createLog = () =>
    new TrialLog(
      ids,
      {
        read: () => localStorage.getItem(key) ?? "",
        write: (v) => {
          if (setting(pausedKey) !== "1") localStorage.setItem(key, v);
        },
      },
      Object.keys(game.best).length > 0 || !!game.archive?.length,
      () => schedule(),
    );
  let log = createLog();
  if (!log.report || !permit || !permit.startsWith(log.report.id + "."))
    permit = null;

  function status() {
    get("noteServer").hidden = !canUpload || !log.report;
    if (!canUpload) return;
    get("noteUpload").textContent = permit
      ? syncProblem
        ? "暂时没连上。小记仍在本机，联网后会重试。"
        : paused
          ? "已暂停同步。"
          : synced === log.report?.revision
            ? "已同步给作者。"
            : "正在同步小记…"
      : "可自愿同步给作者。最后更新 90 天后清除。";
    get("noteAllow").textContent = permit ? "停止同步" : "同意同步给作者";
    get("noteAllow").hidden = paused && !permit;
  }
  async function send(method: "PUT" | "DELETE", access: string, code: string) {
    const c = new AbortController();
    const timeout = setTimeout(() => c.abort(), 8000);
    try {
      const r = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ access, code }),
        mode: "same-origin",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        keepalive: true,
        signal: c.signal,
      });
      if (!r.ok || r.status !== 204) throw Error();
    } finally {
      clearTimeout(timeout);
    }
  }
  function schedule(soon = false) {
    if (!permit || clearing || paused || !canUpload) return;
    if (soon) {
      clearTimeout(timer);
      timer = undefined;
      void flush();
    } else
      timer ??= setTimeout(() => {
        timer = undefined;
        void flush();
      }, 1200);
  }
  function flush() {
    const report = log.report,
      access = permit;
    if (
      !access ||
      !report ||
      paused ||
      clearing ||
      !canUpload ||
      busy ||
      synced === report.revision
    )
      return;
    if (setting(permitKey) !== access || setting(pausedKey) === "1") return;
    const version = report.revision;
    busy = send("PUT", access, log.code)
      .then(() => {
        if (permit === access) {
          synced = version;
          syncProblem = false;
        }
      })
      .catch(() => {
        if (permit === access) syncProblem = true;
      })
      .finally(() => {
        busy = undefined;
        if (
          permit === access &&
          !syncProblem &&
          version !== log.report?.revision
        )
          schedule(true);
        if (!dialog.hidden) status();
      });
  }
  function active(visible: boolean) {
    if (paused) return;
    log.visible(visible);
    if (visible && deferredView) {
      log.event("view", deferredView);
      deferredView = "";
    }
    if (!visible) schedule(true);
  }
  active(!document.hidden);
  window.addEventListener("online", () => schedule(true));
  window.addEventListener("pagehide", () => active(false));
  window.addEventListener("pageshow", () => active(!document.hidden));
  document.addEventListener("visibilitychange", () => active(!document.hidden));
  window.addEventListener("storage", (e) => {
    if (
      e.key !== null &&
      e.key !== key &&
      e.key !== pausedKey &&
      e.key !== permitKey
    )
      return;
    if (permit && setting(permitKey) !== permit) {
      permit = null;
      clearTimeout(timer);
      timer = undefined;
    }
    const disabled = setting(pausedKey) === "1" || e.key === null;
    if (
      disabled !== paused ||
      e.key === null ||
      (e.key === key && !e.newValue)
    ) {
      paused = disabled;
      deferredView = "";
      log = createLog();
      text.value = "";
      text.hidden = true;
      if (!paused) active(!document.hidden);
    } else if (e.key === key && !paused) {
      log.updateFrom(createLog());
    }
    if (!dialog.hidden) paint();
  });

  function paint() {
    const r = log.report;
    get("noteFacts").hidden = !r;
    get("noteCopy").hidden = !r;
    get("noteDelete").hidden = !r;
    if (r) {
      const summary = summarize([r]),
        q = summary.counts;
      get("notePlayed").textContent = String(
        Object.values(summary.cards).filter((x) => x.submitted).length,
      );
      get("noteSaved").textContent = String(q.saved);
      get("noteRetry").textContent = String(
        Object.values(summary.cards).reduce((n, c) => n + c.retries, 0),
      );
      get("noteWin").textContent =
        r.firstCollection < 0
          ? "从这版开始记，等你收下第一件新衣。"
          : "第一次收下新衣，用了" + formatTime(r.firstCollection) + "。";
      get("noteClose").textContent = q.near
        ? "有 " +
          q.near +
          " 次只差一点到 99%，接着画了 " +
          q.continued +
          " 次。"
        : "重调了 " + q.cleared + " 次，接着调了 " + q.resumed + " 次。";
    }
    get("noteInfo").textContent = paused
      ? "已暂停记录。游戏进度和丹青谱照常保存。"
      : !log.local
        ? "浏览器无法保存小记，只在这次打开时有效。"
        : permit
          ? "已开启自愿同步。可随时停止或清除小记。"
          : "只记在本机。可以复制发给邀请你试玩的人。";
    get("notePause").textContent = paused ? "恢复记录" : "暂停记录";
    status();
  }
  function close() {
    dialog.hidden = true;
    text.value = "";
    text.hidden = true;
  }
  get("noteBack").onclick = close;
  // The opening gesture starts on the canvas. Mobile browsers may deliver
  // its synthetic click to a *different* element after the sheet appears.
  let pressedInside = false;
  dialog.addEventListener(
    "pointerdown",
    () => {
      pressedInside = true;
    },
    true,
  );
  dialog.addEventListener(
    "click",
    (e) => {
      if (e.detail && !pressedInside) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      pressedInside = false;
      if (e.target === dialog) close();
    },
    true,
  );
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  function open() {
    pressedInside = false;
    message.textContent = "";
    if (syncProblem) schedule(true);
    get("noteDeleteConfirm").hidden = true;
    paint();
    dialog.hidden = false;
    dialog.querySelector("article")!.scrollTop = 0;
    get("noteBack").focus({ preventScroll: true });
  }
  get("notePause").onclick = () => {
    if (!paused) log.visible(false);
    paused = !paused;
    const stored = saveSetting(pausedKey, paused ? "1" : undefined);
    if (!paused) active(!document.hidden);
    paint();
    message.textContent = stored ? "" : "本次生效。浏览器未能保存设置。";
  };
  get("noteCopy").onclick = async () => {
    if (!log.report) return;
    const code = log.code;
    const link = /^https?:$/.test(location.protocol)
      ? new URL("./notes.html", location.href).href + "#"
      : "";
    const token = "画个中国年 · 试玩小记\n" + link + code;
    text.value = token;
    text.hidden = false;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(token);
        copied = true;
      }
    } catch {}
    if (!copied) {
      text.focus();
      text.select();
      try {
        copied = document.execCommand("copy");
      } catch {}
    }
    text.hidden = copied;
    message.textContent = copied
      ? "已复制，可以粘贴到微信发给作者。"
      : "长按上方文字，全部复制后发给作者。";
  };
  get("noteAllow").onclick = () => {
    if (!canUpload || !log.report || clearing) return;
    if (permit) {
      permit = null;
      saveSetting(permitKey);
      message.textContent = "已停止同步。清除小记可删除已同步的记录。";
    } else {
      const cached = setting(permitKey + ".access");
      permit = cached?.startsWith(log.report.id + ".")
        ? cached
        : log.report.id + "." + randomId() + randomId();
      if (
        !saveSetting(permitKey + ".access", permit) ||
        !saveSetting(permitKey, permit)
      ) {
        permit = null;
        message.textContent = "当前浏览器无法保存同步设置，请使用复制小记。";
      } else {
        synced = 0;
        syncProblem = false;
        message.textContent = "";
        schedule(true);
      }
    }
    paint();
  };
  get("noteDelete").onclick = () => {
    get("noteDeleteConfirm").hidden = false;
    const remove = canUpload && setting(permitKey + ".access");
    get("noteExplain").textContent =
      "清除本机小记" +
      (remove ? "和已同步的副本" : "") +
      "并暂停记录？丹青谱和分数都会保留。";
    get("noteCancel").focus();
  };
  get("noteCancel").onclick = () => (get("noteDeleteConfirm").hidden = true);
  get("noteErase").onclick = async () => {
    if (clearing) return;
    clearing = true;
    try {
      const access = canUpload && setting(permitKey + ".access");
      if (access && log.report && access.startsWith(log.report.id + ".")) {
        await busy;
        await send("DELETE", access, log.code);
      }
      permit = null;
      paused = true;
      saveSetting(pausedKey, "1");
      saveSetting(permitKey);
      saveSetting(permitKey + ".access");
      if (!saveSetting(key) && setting(key)) throw Error();
      log = createLog();
      text.hidden = true;
      text.value = "";
      message.textContent = "小记已清除，游戏进度还在。";
    } catch {
      message.textContent = "暂未清除，请检查网络和浏览器存储后重试。";
    } finally {
      clearing = false;
      get("noteDeleteConfirm").hidden = true;
      paint();
    }
  };
  return {
    open,
    suspend: () => log.suspend(),
    activity: (kind) => {
      if (!paused) log.activity(kind);
    },
    event: (kind, id, rating) => {
      if (paused) return;
      if (kind === "view" && document.hidden) deferredView = id;
      else log.event(kind, id, rating);
    },
  };
}

export function formatTime(s: number) {
  if (s < 1) return "不到 1 秒";
  return (
    (s >= 60 ? Math.floor(s / 60) + " 分 " : "") +
    (s % 60 || s < 60 ? (s % 60) + " 秒" : "")
  );
}
