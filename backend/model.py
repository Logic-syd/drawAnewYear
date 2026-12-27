"""Model selection and cache identity shared by both Python vision clients."""

import hashlib
import json
import os
import re
from pathlib import Path


def validate_model(name):
    name = name.strip()
    if not name or any(ch.isspace() for ch in name):
        raise ValueError("请检查 DANQING_MODEL 配置")
    if re.search(r"(?:^|[/:])(?:gpt-)?4\.1(?:$|[-.:/])", name, re.IGNORECASE):
        raise ValueError("此模型已停用，请清除旧的 DANQING_MODEL 配置")
    return name


DEFAULT_MODEL = validate_model(
    (Path(__file__).resolve().parents[1] / "studio/model.txt").read_text(encoding="utf8")
)


def configured_model():
    return validate_model(os.getenv("DANQING_MODEL", DEFAULT_MODEL))


def reply_model(requested, actual):
    actual = validate_model(actual)
    if requested == DEFAULT_MODEL and actual != requested and not actual.startswith(requested + "-"):
        raise ValueError("视觉接口返回的模型与设置不符")
    return actual


def cache_id(model, prompt, jpeg):
    version = json.dumps([model, prompt], ensure_ascii=False).encode()
    return hashlib.sha256(version + b"\0" + jpeg).hexdigest()


MODEL = configured_model()
