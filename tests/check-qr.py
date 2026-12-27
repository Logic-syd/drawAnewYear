"""Verify the original and a compressed phone copy of each real PNG export.

Run after npm run test:posters with an existing OpenCV installation.
No output image is modified or written.
"""
import json
import sys
from pathlib import Path

import cv2

root = Path(sys.argv[1] if len(sys.argv) > 1 else "web/season/posters")
links = json.loads((root / "links.json").read_text(encoding="utf-8"))
expected = int(sys.argv[2]) if len(sys.argv) > 2 else 35
assert expected in (35, 50) and len(links) == expected
detector = cv2.QRCodeDetector()
failed = []
for name, link in links.items():
    img = cv2.imread(str(root / (name + ".png")))
    assert img.shape == (1590, 1080, 3)
    small = cv2.resize(img, (540, 795), interpolation=cv2.INTER_AREA)
    ok, packed = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 75])
    assert ok
    for form, data in [("png", img), ("jpeg", cv2.imdecode(packed, 1))]:
        value = detector.detectAndDecode(data)[0]
        if value != link:
            failed.append((name, form, value))
print("OpenCV", cv2.__version__, "correct links", 2*len(links)-len(failed), "/", 2*len(links))
if failed:
    print("Mismatch", failed)
    sys.exit(1)
