"""Generate automatic SAM point seeds for reviewed clothing colour families."""

import cv2
import numpy as np


def suggest(rgb, family):
    h, w = rgb.shape[:2]
    hue, s, v = cv2.split(
        cv2.cvtColor(cv2.GaussianBlur(rgb, (5, 5), 0), cv2.COLOR_RGB2HSV)
    )
    rules = {
        "红": ((hue < 9) | (hue > 168)) & (s > 118) & (v > 95),
        "绿": (hue >= 36) & (hue <= 84) & (s > 45) & (v > 62),
        "紫": (hue >= 106) & (hue <= 150) & (s > 12) & (v > 108) & (s < 100),
        "蓝": (hue >= 90) & (hue <= 125) & (s > 45) & (v > 72),
        "黄": (hue >= 10) & (hue <= 23) & (s > 122) & (v > 114),
        "粉": (hue <= 13) & (s > 56) & (v > 140) & (s < 162),
    }
    m = rules[family].astype("uint8")
    m[: h // 10] = 0
    m[int(0.94 * h) :] = 0
    m[:, : w // 10] = 0
    m[:, int(0.9 * w) :] = 0
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    _, labels, stats, centers = cv2.connectedComponentsWithStats(m)
    valid = [i for i in range(1, len(stats)) if stats[i, 4] > 0.0015 * w * h]
    if not valid:
        return None

    def weight(i):
        x, y = centers[i] / [w, h]
        return stats[i, 4] / (1 + 6 * (x - 0.5) ** 2 + 5 * (y - 0.52) ** 2)

    best = max(valid, key=weight)
    return np.isin(
        labels,
        [
            i
            for i in valid
            if weight(i) >= weight(best) * 0.23
            and np.linalg.norm((centers[i] - centers[best]) / [w, h]) < 0.42
        ],
    )
