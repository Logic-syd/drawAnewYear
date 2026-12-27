"""Loopback-only studio and independent image analysis API."""

import base64
import io
import json
import os
import re
import threading
from contextlib import asynccontextmanager
from html import escape
from typing import Annotated, Literal

import cv2
import httpx
import numpy as np
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse
from PIL import Image
from pydantic import BaseModel, Field, model_validator
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .model import MODEL, cache_id, reply_model
from .engine import Engine, ROOT

CACHE = ROOT / ".cache"
CACHE.mkdir(exist_ok=True)
lock = threading.Lock()
PROMPT = (ROOT.parent / "studio/people.txt").read_text(encoding="utf8").strip()
CHECK = (ROOT.parent / "studio/closeup.txt").read_text(encoding="utf8").strip()
ROLE = (ROOT.parent / "studio/roles.txt").read_text(encoding="utf8").strip()
C = r"(?:0|[1-9][0-9]{0,2}|1000)"
PAIR = re.compile(C + "," + C)


@asynccontextmanager
async def lifespan(app):
    app.state.engine = Engine()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])


class Problem(Exception):
    pass


@app.exception_handler(Problem)
async def error(request, exc):
    return JSONResponse({"error": str(exc)}, status_code=422)


@app.middleware("http")
async def guard(request, call_next):
    if request.method == "POST":
        origin = request.headers.get("origin")
        if (
            origin and origin != "http://" + request.headers["host"]
        ) or request.headers.get("sec-fetch-site", "same-origin") != "same-origin":
            return JSONResponse({"error": "仅允许同源请求"}, 403)
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = (
        "frame-ancestors 'none'; connect-src 'self'"
    )
    return response


@app.get("/")
def home():
    html = (ROOT.parent / "web/丹青工坊.html").read_text(encoding="utf8")
    return HTMLResponse(
        html.replace('id="vision" hidden', 'id="vision"')
        .replace("AI 识别人物和衣物", "GPT + SAM 2 识别人物和衣物")
        .replace("__DANQING_MODEL__", escape(MODEL))
    )


@app.get("/health")
def health():
    return {
        "device": app.state.engine.device,
        "model": MODEL,
        "segmenter": "SAM 2.1 Tiny",
        "cache_only": os.getenv("DANQING_CACHE_ONLY") == "1",
    }


Coordinate = Annotated[int, Field(strict=True, ge=0, le=1000)]
Point = tuple[Coordinate, Coordinate]
Polygon = Annotated[list[Point], Field(min_length=3, max_length=160)]


PersonID = Annotated[int, Field(strict=True, ge=1, le=32)]


class Person(BaseModel):
    id: PersonID
    kind: Literal["女子", "男子", "孩童", "未明"]
    face: Point
    cue: str = Field(min_length=1, max_length=60, pattern=r"^[^<>\x00-\x1f]+$")


class Region(BaseModel):
    owner: PersonID
    layer: Literal["主衣", "外罩", "内搭", "下装"]
    label: str = Field(
        pattern="^(外衣|上衣|裙摆|衣袖|披帛|裤装|围裙|长裙|披风|外袍|马甲)$"
    )
    polygons: list[Polygon] = Field(min_length=1, max_length=10)
    tone: Literal[
        "红", "粉", "橙", "黄", "绿", "青", "蓝", "紫", "棕", "黑", "白", "灰"
    ]
    anchors: list[Point] = Field(min_length=1, max_length=5)


class Hints(BaseModel):
    people: list[Person] = Field(max_length=32)
    regions: list[Region] = Field(max_length=12)

    @model_validator(mode="after")
    def check_owners(self):
        ids = {p.id for p in self.people}
        if len(ids) != len(self.people) or any(r.owner not in ids for r in self.regions):
            raise ValueError("人物编号重复或衣物归属缺失")
        for p in self.people:
            p.cue = p.cue.strip()
            if not p.cue:
                raise ValueError("人物说明为空")
        return self


class Closeup(BaseModel):
    verdicts: list[Literal["人脸", "非人脸", "存疑"]] = Field(min_length=2, max_length=12)


class Construction(BaseModel):
    structure: Literal["分腿双筒", "连片裙摆", "不明"]
    label: Literal["裤装", "长裙", "不明"]
    evidence: str = Field(min_length=1, max_length=80, pattern=r"^[^<>\x00-\x1f]+$")


class Role(BaseModel):
    kind: Literal["女子", "男子", "孩童", "未明"]
    clue: str = Field(min_length=1, max_length=64, pattern=r"^[^<>\x00-\x1f]+$")


class RoleList(BaseModel):
    roles: list[Role] = Field(min_length=1, max_length=12)


def check_faces(faces):
    pairs = faces.split("|")
    if len(faces) > 120 or len(pairs) > 12 or not all(PAIR.fullmatch(p) for p in pairs):
        raise Problem("角色复核坐标错误")
    return len(pairs)


def parse(content, count=0, faces="", lower=""):
    try:
        if lower:
            item = Construction.model_validate_json(content)
            item.evidence = item.evidence.strip()
            if not item.evidence:
                raise Problem("下装复核依据为空")
            return item.model_dump(mode="json")
        if faces:
            review = RoleList.model_validate_json(content)
            if len(review.roles) != check_faces(faces):
                raise Problem("角色复核数量错误")
            for role in review.roles:
                role.clue = role.clue.strip()
                if not role.clue:
                    raise Problem("角色依据为空")
            return review.model_dump(mode="json")
        if count:
            checks = Closeup.model_validate_json(content)
            if len(checks.verdicts) != count:
                raise Problem("复看数量错误")
            return checks.model_dump(mode="json")
        data = Hints.model_validate_json(content)
        return data.model_dump(mode="json", exclude_none=True)
    except ValueError:
        raise Problem("定位格式错误")


def locate(jpeg, count=0, faces="", lower=""):
    prompt = CHECK + f"\n本次共 {count} 个有效格子。" if count else PROMPT
    if faces:
        check_faces(faces)
        prompt = ROLE + "\n脸部中心点按顺序为 " + faces + "。"
    if lower:
        if check_faces(lower) != 2 or count or faces:
            raise Problem("下装复核需要人脸和布料两个点")
        face, cloth = lower.split("|")
        prompt = (ROOT.parent / "studio/screening/lower.txt").read_text(encoding="utf8").strip()
        prompt += f"\n女子脸部中心 {face}，需要辨认的布料内一点 {cloth}。"
    path = CACHE / (cache_id(MODEL, prompt, jpeg) + ".hint")
    if path.exists():
        content = path.read_text(encoding="utf8")
        hints = parse(content, count, faces, lower)
        try:
            hints["model"] = reply_model(MODEL, json.loads(content)["model"])
        except (ValueError, KeyError, AttributeError):
            raise Problem("缓存中的模型与设置不符")
        return hints
    key = os.getenv("DANQING_API_KEY")
    if not key or os.getenv("DANQING_CACHE_ONLY") == "1":
        raise Problem("当前模型和提示词无匹配缓存，请检查 API 密钥或离线设置")
    fmt = "png" if count else "jpeg"
    url = f"data:image/{fmt};base64," + base64.b64encode(jpeg).decode()
    try:
        res = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": "Bearer " + key},
            timeout=180,
            json={
                "model": MODEL,
                "response_format": {"type": "json_object"},
                "max_completion_tokens": 450 if lower else 1200 if (count or faces) else 4800,
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {"type": "image_url", "image_url": {"url": url}},
                        ],
                    }
                ],
            },
        )
        if not res.is_success:
            raise Problem("视觉接口返回 " + str(res.status_code))
        data = res.json()
        actual = reply_model(MODEL, data.get("model", MODEL))
        choice = data["choices"][0]
        if choice.get("finish_reason") == "length":
            raise Problem("视觉输出不完整，本次未生成选题")
        hints = parse(choice["message"]["content"], count, faces, lower)
        hints["model"] = actual
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, AttributeError):
        raise Problem("视觉接口连接或响应异常")
    path.write_text(json.dumps(hints), encoding="utf8")
    return hints


def decode(blob, fmt, limit):
    try:
        with Image.open(io.BytesIO(blob), formats=[fmt]) as im:
            if min(im.size) < 1 or max(im.size) > limit:
                raise ValueError()
            return np.array(im.convert("RGB" if fmt == "JPEG" else "L"))
    except (ValueError, OSError, Image.DecompressionBombError):
        raise Problem("图片格式或尺寸错误")


def process(jpeg, mode, seed_png=None, count=0, faces="", lower=""):
    if mode in ("verify", "roles", "lower"):
        decode(jpeg, "PNG" if mode == "verify" else "JPEG", 960)
        with lock:
            return locate(jpeg, count, faces, lower)
    rgb = decode(jpeg, "JPEG", 960)
    h, w = rgb.shape[:2]
    with lock:
        hints = locate(jpeg)
        result = {**hints, "sam": True, "width": w, "height": h}
        if mode == "segment" or not hints["regions"]:
            return result
        if mode == "refine":
            seed = (
                cv2.resize(
                    decode(seed_png, "PNG", 960),
                    (w, h),
                    interpolation=cv2.INTER_NEAREST,
                )
                > 127
            )
        else:
            seed = np.zeros((h, w), np.uint8)
            for poly in hints["regions"][0]["polygons"]:
                cv2.fillPoly(
                    seed, [np.int32(np.array(poly) * [w - 1, h - 1] / 1000)], 1
                )
            seed = seed.astype(bool)
        mask, info = app.state.engine.refine(rgb, seed)
        result["info"] = info
        if mask is not None:
            result["mask"] = base64.b64encode(
                cv2.imencode(".png", mask.astype("uint8") * 255)[1]
            ).decode()
            result["pixels"] = int(mask.sum())
        return result


@app.post("/{mode}")
async def analyze(mode: str, request: Request):
    if mode not in ("segment", "analyze", "refine", "verify", "roles", "lower"):
        return JSONResponse({}, 404)
    mime = "application/json" if mode == "refine" else "image/jpeg"
    count = 0
    faces = ""
    lower = ""
    if mode == "lower":
        lower = request.query_params.get("points", "")
        if len(request.query_params.multi_items()) != 1 or check_faces(lower) != 2:
            raise Problem("下装复核需要人脸和布料两个点")
    if mode == "roles":
        faces = request.query_params.get("faces", "")
        check_faces(faces)
    if mode == "verify":
        mime = "image/png"
        value = request.query_params.get("count")
        if value not in {str(n) for n in range(2, 13)}:
            raise Problem("复看请求数量错误")
        count = int(value)
    if request.headers.get("content-type") != mime:
        raise Problem("请按接口约定发送图片")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > 3000000:
            raise Problem("请求超过 3 MB")
        data.extend(chunk)
    seed = None
    jpeg = bytes(data)
    if mode == "refine":
        try:
            body = json.loads(data)
            jpeg = base64.b64decode(body["image"], validate=True)
            seed = base64.b64decode(body["seed"], validate=True)
        except (ValueError, TypeError, KeyError):
            raise Problem("请提交图片与初始蒙版")
    return await run_in_threadpool(process, jpeg, mode, seed, count, faces, lower)
