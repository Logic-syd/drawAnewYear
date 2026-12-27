import type { Ctx } from "../brush.ts";
import {
  messageCard,
  poster,
  type Card,
  type Cover,
  type ShareTools,
} from "./card.ts";
import { publicGame, shareQuery, shareTitle } from "./day.ts";
declare const WX_GROUPS: Record<string, string>;

function render(card: Cover | Card, full = false) {
  const surface = wx.createCanvas();
  const k = full ? 3 : 2;
  const width = 360 * k,
    height = (full ? 530 : 288) * k;
  surface.width = width;
  surface.height = height;
  try {
    const c = surface.getContext("2d") as unknown as Ctx;
    c.scale(k, k);
    if (full && "line" in card) poster(c, card);
    else messageCard(c, card);
    const path = surface.toTempFilePathSync({
      fileType: "png",
      x: 0,
      y: 0,
      width,
      height,
      destWidth: width,
      destHeight: height,
    });
    if (!path) throw Error();
    return path;
  } finally {
    surface.width = surface.height = 1;
  }
}
export function sharePayload(card: Cover, friend = true) {
  const title = shareTitle(card.art, card.dye?.rating);
  const query = shareQuery(card.art.id, card.dye?.rating);
  if (friend) {
    try {
      return { title, query, imageUrl: render(card) };
    } catch {
      // Never let the client fall back to a live screenshot of the palette.
      return {
        title,
        query,
        imageUrl: WX_GROUPS[card.art.id] + "/" + card.art.id + ".jpg",
      };
    }
  }
  return { title, query };
}
function save(card: Card) {
  return new Promise<string>((resolve) => {
    const filePath = render(card, true);
    const fallback = () => {
      const denied = () => resolve("未能保存，请检查微信相册权限");
      if (!wx.previewImage) return denied();
      try {
        wx.previewImage({
          urls: [filePath],
          current: filePath,
          success: () => resolve("可在预览里长按图片保存"),
          fail: denied,
        });
      } catch {
        denied();
      }
    };
    if (!wx.saveImageToPhotosAlbum) return fallback();
    try {
      wx.saveImageToPhotosAlbum({
        filePath,
        success: () => resolve("年签已存进相册"),
        fail: (e) => {
          if (/cancel/.test(e?.errMsg)) resolve("已取消保存");
          else fallback();
        },
      });
    } catch {
      fallback();
    }
  });
}
function copy(card: Card) {
  return new Promise<string>((resolve) => {
    if (!wx.setClipboardData) return resolve("可先存下年签，再发给朋友");
    wx.setClipboardData({
      data: publicGame + "?" + shareQuery(card.art.id, card.dye.rating),
      success: () => resolve("已复制网页版同题链接"),
      fail: () => resolve("没能复制，可先存下年签"),
    });
  });
}
export function nativeTools(): ShareTools {
  return {
    save,
    inviteLabel:
      typeof wx.shareAppMessage === "function" ? "发给朋友" : "复制同题链接",
    invite: async (card) => {
      if (!wx.shareAppMessage) return copy(card);
      try {
        wx.shareAppMessage({ ...sharePayload(card), toCurrentGroup: false });
        return "好友点开卡片，就能调同一色";
      } catch {
        return "暂时无法转发，可以先存下年签";
      }
    },
  };
}
