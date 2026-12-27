"""SAM 2 inference. All coordinates and masks refer to the supplied JPEG."""

import sys
from pathlib import Path
import cv2
import numpy as np
import torch

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / ".models"))
from sam2.build_sam import build_sam2
from sam2.sam2_image_predictor import SAM2ImagePredictor

cv2.setNumThreads(1)
torch.set_num_threads(min(4, torch.get_num_threads()))


def interior(mask, count):
    distance = cv2.distanceTransform(mask.astype("uint8"), cv2.DIST_L2, 5)
    points = []
    for _ in range(count):
        _, radius, _, pt = cv2.minMaxLoc(distance)
        if radius < 2:
            break
        points.append(pt)
        cv2.circle(distance, pt, int(max(radius * 2, min(mask.shape) * 0.06)), 0, -1)
    return points


def clean(mask):
    # Close hairline gaps without filling large cutouts around hands and objects.
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    m = cv2.morphologyEx(mask.astype("uint8"), cv2.MORPH_CLOSE, kernel)
    for value, limit in [(1, 0.00015), (0, 0.00035)]:
        _, labels, stats, _ = cv2.connectedComponentsWithStats(
            (m == value).astype("uint8")
        )
        small = stats[:, 4] < m.size * limit
        small[0] = False
        if not value:
            small[
                np.unique(np.r_[labels[0], labels[-1], labels[:, 0], labels[:, -1]])
            ] = False
        m[small[labels]] = 1 - value
    return m.astype(bool)


class Engine:
    def __init__(self):
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        model = build_sam2(
            "configs/sam2.1/sam2.1_hiera_t.yaml",
            str(ROOT / ".models/sam2.1_t.pt"),
            device=self.device,
        )
        self.predictor = SAM2ImagePredictor(model)

    @torch.inference_mode()
    def refine(self, rgb, seed):
        h, w = seed.shape
        area = int(seed.sum())
        if area < 0.001 * h * w or area > 0.45 * h * w:
            return None, {"reason": "提示面积异常"}
        pos = interior(seed, 4)
        if not pos:
            return None, {"reason": "提示过细"}
        x, y, bw, bh = cv2.boundingRect(seed.astype("uint8"))
        pad = int(max(bw, bh) * 0.12)
        box = np.array(
            [
                max(0, x - pad),
                max(0, y - pad),
                min(w - 1, x + bw + pad),
                min(h - 1, y + bh + pad),
            ]
        )
        outside = np.ones_like(seed)
        outside[box[1] : box[3] + 1, box[0] : box[2] + 1] = False
        neg = interior(outside, 3)
        # A nearby negative point above the garment discourages expansion onto the face.
        if y > bh * 0.09:
            neg.append((x + bw // 2, max(0, y - int(bh * 0.09))))
        p = self.predictor
        p.set_image(rgb)
        best = None
        score = -1
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype("float32")
        median = np.median(lab[seed], axis=0)
        diff = (lab - median) * [0.32, 1, 1]
        similar = np.linalg.norm(diff, axis=2) < 25
        for rect in (None, box):
            masks, quality, _ = p.predict(
                point_coords=np.array(pos + neg),
                point_labels=np.array([1] * len(pos) + [0] * len(neg)),
                box=rect,
                multimask_output=True,
            )
            for mask, q in zip(masks, quality):
                mask = mask > 0.5
                n = int(mask.sum())
                hit = int((mask & seed).sum())
                if n > min(area * 3.4, h * w * 0.24) or hit < 0.60 * area or n == 0:
                    continue
                added = mask & ~seed
                purity = (similar & added).sum() / max(1, added.sum())
                if added.sum() > 0.18 * area and purity < 0.48:
                    continue
                rating = float(q) + 0.55 * hit / area + 0.22 * hit / n + 0.17 * purity
                if rating > score:
                    best, score = mask, rating
        p.reset_predictor()
        if best is None:
            return None, {"reason": "SAM 2 选区偏离提示或混入异色"}
        best[: max(0, y - int(0.04 * bh))] = False
        return clean(best), {"positive": pos, "negative": neg}
