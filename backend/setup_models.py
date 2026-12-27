"""Fetch pinned Meta source and FP16 SAM 2.1 Tiny weights without CUDA extensions."""

import hashlib
from pathlib import Path
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent / ".models"
REV = "2b90b9f5ceec907a1c18123530e92e794ad901a4"
DIGEST = "3c1e81ca9b037dd39d70a014ddb9a813d6c4c4e12555420db7eaff31689bd4e3"


def fetch(url, path, digest):
    if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        print("Downloading", url, flush=True)
        with tempfile.TemporaryDirectory(dir=ROOT) as folder:
            temp = Path(folder) / "download"
            urllib.request.urlretrieve(url, temp)
            if hashlib.sha256(temp.read_bytes()).hexdigest() != digest:
                raise RuntimeError("文件校验失败，请检查下载来源")
            temp.replace(path)


def setup():
    ROOT.mkdir(exist_ok=True)
    source = ROOT / "source.zip"
    fetch(
        "https://codeload.github.com/facebookresearch/sam2/zip/" + REV,
        source,
        "fe93082a71a885a427894b1eab76341768781b6b58a298a0717e03862097d137",
    )
    with zipfile.ZipFile(source) as archive:
        for name in archive.namelist():
            rel = name.removeprefix("sam2-" + REV + "/")
            if (
                rel.startswith("sam2/")
                and rel.endswith((".py", ".yaml"))
                or rel == "LICENSE"
            ):
                target = ROOT / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(name))
    fetch(
        "https://github.com/ultralytics/assets/releases/download/v8.3.0/sam2.1_t.pt",
        ROOT / "sam2.1_t.pt",
        DIGEST,
    )


if __name__ == "__main__":
    setup()
