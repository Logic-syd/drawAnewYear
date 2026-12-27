"""Offline cross-check of the Python service against both 0.8 vision ledgers.

No API, no SAM weights and no original upload paths needed. The browser test
covers the exact PNG body from the local crops. We validate those responses
here and reconstruct the JPEG requests from the archived thumbnails.
"""
import base64
import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from . import app as service

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "tests" / "understanding"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def body_key(params):
    # The Node ledger hashes UTF-8 bytes with the original field order.
    raw = {k: params[k] for k in ("model", "max_completion_tokens", "response_format", "messages")}
    encoded = json.dumps(raw, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


class CachedResponse:
    is_success = True

    def __init__(self, record):
        self.record = record

    def json(self):
        return {
            "model": self.record["model"],
            "choices": [{"message": {"content": self.record["content"]}, "finish_reason": "stop"}],
        }


class TestReplay(unittest.TestCase):
    def test_records(self):
        images = {}
        for folder in (ROOT / "tests" / "portraits", DATA):
            with ZipFile(folder / "images.zip") as archive:
                for source in read(folder / "sources.json"):
                    images[source["id"]] = archive.read(source["id"] + ".jpg")
        self.assertEqual(len(images), 45)
        for ledger in (DATA, DATA / "repeat"):
            full = read(ledger / "responses.json")
            roles = read(ledger / "roles.json")
            faces = read(ledger / "checks.json")
            sent = set()
            self.assertEqual((len(full), len(roles), len(faces)), (45, 5, 5))

            def send(url, *, json, **_):
                key = body_key(json)
                self.assertEqual(url, "https://api.openai.com/v1/chat/completions")
                self.assertEqual(json["model"], "gpt-6.1-sol")
                self.assertNotIn(key, sent)
                sent.add(key)
                return CachedResponse((full | roles)[key])

            with (
                self.subTest(ledger=ledger.name),
                tempfile.TemporaryDirectory() as tmp,
                patch.object(service, "CACHE", Path(tmp)),
                patch.object(service, "MODEL", "gpt-6.1-sol"),
                patch.dict(os.environ, {"DANQING_API_KEY": "mock", "DANQING_CACHE_ONLY": "0"}),
                patch.object(service.httpx, "post", side_effect=send),
            ):
                cached = {}
                for ident, jpeg in images.items():
                    result = service.process(jpeg, "segment")
                    cached[ident] = result
                    self.assertTrue(result["sam"])
                    self.assertEqual(result["model"], "gpt-6.1-sol")
                    ids = {p["id"] for p in result["people"]}
                    self.assertTrue(all(g["owner"] in ids for g in result["regions"]))
                    people = result["people"]
                    if not any(p["kind"] != "女子" for p in people):
                        continue
                    coords = "|".join(f"{p['face'][0]},{p['face'][1]}" for p in people)
                    url = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()
                    prompt = service.ROLE + "\n脸部中心点按顺序为 " + coords + "。"
                    key = body_key({
                        "model": service.MODEL,
                        "max_completion_tokens": 1200,
                        "response_format": {"type": "json_object"},
                        "messages": [{"role": "user", "content": [
                            {"type": "text", "text": prompt},
                            {"type": "image_url", "image_url": {"url": url}},
                        ]}],
                    })
                    if key in roles:
                        check = service.process(jpeg, "roles", faces=coords)
                        self.assertEqual(check["roles"], json.loads(roles[key]["content"])["roles"])
                self.assertEqual(sent, full.keys() | roles.keys())
                for record in faces.values():
                    raw = record["content"]
                    n = len(json.loads(raw)["verdicts"])
                    self.assertEqual(service.parse(raw, n), json.loads(raw))
                with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                    for ident, jpeg in images.items():
                        self.assertEqual(cached[ident], service.process(jpeg, "segment"))
