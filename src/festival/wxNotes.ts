import type { PlaySession } from "../seasonRound.ts";
import type { Store } from "../core.ts";
import { TrialLog, type TrialActions } from "../trial/log.ts";

export function storage(key: string): Store {
  return {
    read: () => wx.getStorageSync(key) || "",
    write: (value) => wx.setStorageSync(key, value),
  };
}
// A random local tag only de-duplicates voluntary receipts. It is not a
// credential or a WeChat identity. No connection is made to a receiver.
function localTag() {
  return Array.from({ length: 12 }, () =>
    Math.floor(256 * Math.random())
      .toString(16)
      .padStart(2, "0"),
  ).join("");
}
export function wechatNotes(
  game: PlaySession,
): TrialActions & { visible: (show: boolean) => void } {
  const key = "nian.cloak.playtest.1",
    store = storage(key),
    setting = storage(key + ".paused");
  let paused = false,
    foreground = true;
  try {
    paused = setting.read() === "1";
  } catch {}
  const ids = new Set(game.works.map((a) => a.id));
  const create = () =>
    new TrialLog(
      ids,
      store,
      Object.keys(game.best).length > 0 || !!game.archive?.length,
      () => {},
      Date.now,
      localTag,
    );
  let log = create();
  if (!paused) log.visible(true);
  const notify = (title: string) => wx.showToast?.({ title, icon: "none" });
  function pause(next: boolean) {
    paused = next;
    log.visible(foreground && !paused);
    try {
      setting.write(paused ? "1" : "0");
      return true;
    } catch {
      return false;
    }
  }
  function open() {
    if (!wx.showActionSheet) return;
    const info =
      "仅本机记录随机编号、日期、用时和各类次数，不含微信号、好友、笔迹或配方。";
    wx.showActionSheet({
      alertText: info,
      itemList: [
        "复制小记给作者",
        paused ? "恢复记录" : "暂停记录",
        "清除小记",
      ],
      success({ tapIndex }) {
        if (tapIndex === 0) {
          if (!log.code) return notify("还没有小记");
          wx.showModal({
            title: "复制试玩小记？",
            content: info + "复制后可自行发给作者。",
            confirmText: "复制",
            success({ confirm }) {
              if (!confirm) return;
              if (!wx.setClipboardData) return notify("当前版本无法复制");
              wx.setClipboardData({
                data: log.code,
                fail: () => notify("没能复制，请重试"),
              });
            },
          });
        } else if (tapIndex === 1) {
          notify(
            pause(!paused)
              ? paused
                ? "已暂停记录"
                : "已恢复记录"
              : "本次生效，未能保存设置",
          );
        } else if (tapIndex === 2) {
          wx.showModal({
            title: "清除试玩小记？",
            content: "清除本机小记并暂停记录。丹青谱、日印和分数都会保留。",
            confirmText: "清除",
            success({ confirm }) {
              if (!confirm) return;
              const saved = pause(true);
              try {
                wx.removeStorageSync(key);
                log = create();
                notify(saved ? "已清除小记" : "小记已清，暂停仅本次有效");
              } catch {
                notify("清除失败，请再试一次");
              }
            },
          });
        }
      },
    });
  }
  return {
    open,
    visible(show) {
      foreground = show;
      log.visible(!paused && foreground);
    },
    event: (...args) => {
      if (!paused) log.event(...args);
    },
    activity: (kind) => {
      if (!paused) log.activity(kind);
    },
    suspend: () => log.suspend(),
  };
}
