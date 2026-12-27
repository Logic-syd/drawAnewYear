"""Integration check with a local painting, simulated GPT and the actual SAM weights."""

import base64
import hashlib
import io
import json
import os
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from fastapi.testclient import TestClient
from PIL import Image
from . import app as service
from . import model, screen


class BackendTest(unittest.TestCase):
    def test_model_selection(self):
        self.assertEqual(service.MODEL, screen.MODEL)
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(model.configured_model(), "gpt-6.1-sol")
            os.environ["DANQING_MODEL"] = " custom-vision "
            self.assertEqual(model.configured_model(), "custom-vision")
            for name in (
                "gpt-4.1", "GPT-4.1-mini", "4.1-nano",
                "openai/gpt-4.1-2025-04-14", "ft:gpt-4.1:test", " ",
            ):
                os.environ["DANQING_MODEL"] = name
                with self.subTest(name=name), self.assertRaises(ValueError):
                    model.configured_model()

    def test_response_model(self):
        default = model.DEFAULT_MODEL
        dated = default + "-2026-01-01"
        self.assertEqual(model.reply_model(default, dated), dated)
        for actual in ("gpt-4.1-mini", "another-model"):
            with self.assertRaises(ValueError):
                model.reply_model(default, actual)

    def test_workshop_displays_configured_model_as_text(self):
        with (
            patch.object(Path, "read_text", return_value='<div id="vision" hidden>__DANQING_MODEL__</div>'),
            patch.object(service, "MODEL", "vision<test>"),
        ):
            markup = service.home().body.decode()
            self.assertEqual(markup, '<div id="vision">vision&lt;test&gt;</div>')

    def test_garment_hints(self):
        people = [{"id": 1, "kind": "女子", "face": [455, 232], "cue":"持杖女子"}]
        region = {
            "owner": 1, "layer": "外罩",
            "label": "围裙",
            "tone": "绿",
            "anchors": [[420, 400], [475, 585], [550, 525]],
            "polygons": [[[400, 300], [600, 300], [575, 625], [400, 600]]],
        }
        data = {"people":people,"regions": [region]}
        self.assertEqual(service.parse(json.dumps(data)), data)
        for invalid in (
            {"tone": "N/A"},
            {"layer": "头饰"}, {"owner":2}, {"owner":True},
            {"anchors": []},
            {"anchors": [[500, 300]] * 6},
            {"anchors": [[1001, 200]]},
            {"anchors": [[0.5, 0.1]]},
            {"polygons": [[[100, 200], [200, 300]]]},
        ):
            with self.subTest(invalid=invalid), self.assertRaises(service.Problem):
                service.parse(json.dumps({"people":people,"regions": [region | invalid]}))
        for bad in [[],people*2,[people[0] | {"face":[1502,19]}],[people[0] | {"cue":"  "}]]:
            with self.subTest(people=bad), self.assertRaises(service.Problem):
                service.parse(json.dumps({**data,"people":bad}))

    def test_cache_version_and_offline_compatibility(self):
        jpeg = b"identical jpeg"
        old = {"regions": [{"label": "衣袖", "polygons": [[[1, 2], [4, 2], [1, 6]]]}]}
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(service, "CACHE", Path(tmp)),
            patch.dict(os.environ, {"DANQING_API_KEY": "fake", "DANQING_CACHE_ONLY": "0"}),
            patch.object(service.httpx, "post") as gpt,
        ):
            legacy = Path(tmp) / (hashlib.sha256(jpeg).hexdigest() + ".hint")
            legacy.write_text(json.dumps(old))
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                with self.assertRaises(service.Problem):
                    service.locate(jpeg)
                gpt.assert_not_called()
            with patch.dict(os.environ, {"DANQING_API_KEY": ""}):
                with self.assertRaises(service.Problem):
                    service.locate(jpeg)
                gpt.assert_not_called()
            gpt.return_value.json.return_value = {
                "choices": [{"message": {"content": '{"people":[],"regions":[]}'}}]
            }
            self.assertEqual(service.locate(jpeg), {"people": [], "regions": [], "model": service.MODEL})
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                self.assertEqual(service.locate(jpeg), {"people": [], "regions": [], "model": service.MODEL})
            self.assertEqual(gpt.call_count, 1)
            with patch.object(service, "MODEL", "test-other"):
                with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                    with self.assertRaises(service.Problem):
                        service.locate(jpeg)
                service.locate(jpeg)
                self.assertEqual(gpt.call_args.kwargs["json"]["model"], "test-other")
            with patch.object(service, "PROMPT", service.PROMPT + " revised"):
                service.locate(jpeg)
            self.assertEqual(gpt.call_count, 3)

    def test_model_error_stops_after_one_call(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(service, "CACHE", Path(tmp)),
            patch.dict(os.environ, {"DANQING_API_KEY": "fake", "DANQING_CACHE_ONLY": "0"}),
            patch.object(service.httpx, "post") as gpt,
        ):
            gpt.return_value.is_success = False
            gpt.return_value.status_code = 404
            with self.assertRaisesRegex(service.Problem, "404"):
                service.locate(b"jpeg")
            gpt.assert_called_once()
            self.assertEqual(gpt.call_args.kwargs["json"]["model"], service.MODEL)
            self.assertFalse(list(Path(tmp).glob("*.hint")))

    def test_screen_model_and_offline_cache(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.dict(os.environ, {"DANQING_API_KEY": "fake", "DANQING_CACHE_ONLY": "0"}),
            patch.object(screen.httpx, "post") as gpt,
        ):
            out = Path(tmp)
            (out / "img.jpg").write_bytes(b"jpeg")
            (out / "img.json").write_text('{"target":"old-cache"}')
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                with self.assertRaises(RuntimeError):
                    screen.assess(out, "img")
            gpt.assert_not_called()
            scores = {f"q{i}": value for i, value in enumerate(screen.LIMITS)}
            gpt.return_value.json.return_value = {
                "choices": [{"message": {"content": json.dumps(scores)}}],
                "usage": {"total_tokens": 125},
            }
            result = screen.assess(out, "img")
            request = gpt.call_args.kwargs["json"]
            self.assertEqual(request["model"], screen.MODEL)
            self.assertNotIn("temperature", request)
            self.assertEqual(result["model"], screen.MODEL)
            self.assertEqual(result["scores"], screen.LIMITS)
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                self.assertEqual(screen.assess(out, "img"), result)
                with patch.object(screen, "MODEL", "test-other"):
                    with self.assertRaises(RuntimeError):
                        screen.assess(out, "img")
            gpt.assert_called_once()

    def test_closeup(self):
        image = io.BytesIO()
        Image.new("RGB", (900, 450), color="ivory").save(image, format="PNG")
        png = image.getvalue()
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(service, "CACHE", Path(tmp)),
            patch.dict(os.environ, {"DANQING_API_KEY": "fake", "DANQING_CACHE_ONLY": "0"}),
            patch.object(service.httpx, "post") as gpt,
            patch.object(service, "Engine"),
            TestClient(service.app, base_url="http://127.0.0.1") as client,
        ):
            def send(path="/verify?count=2", body=png, mime="image/png", origin="http://127.0.0.1"):
                return client.post(path, content=body, headers={"content-type": mime, "origin": origin})
            for path in ("/verify", "/verify?count=1", "/verify?count=13", "/verify?count=2.0"):
                self.assertEqual(send(path).status_code, 422)
            self.assertEqual(send(origin="https://invalid.example").status_code, 403)
            self.assertEqual(send(mime="image/jpeg").status_code, 422)
            self.assertEqual(send(body=b"bad").status_code, 422)
            gpt.assert_not_called()
            for statuses in (["人脸"], ["人脸", "不是人"], ["人脸", "存疑", "非人脸"]):
                with self.assertRaises(service.Problem):
                    service.parse(json.dumps({"verdicts": statuses}), 2)
            verdicts = ["人脸", "非人脸"]
            gpt.return_value.json.return_value = {"choices": [{"message": {
                "content": json.dumps({"verdicts": verdicts})
            }}]}
            self.assertEqual(send().json(), {"verdicts": verdicts, "model": service.MODEL})
            sent = gpt.call_args.kwargs["json"]
            self.assertEqual(sent["max_completion_tokens"], 1200)
            content = sent["messages"][0]["content"]
            self.assertEqual(content[0]["text"], service.CHECK + "\n本次共 2 个有效格子。")
            self.assertTrue(content[1]["image_url"]["url"].startswith("data:image/png;base64,"))
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                self.assertEqual(send().json()["verdicts"], verdicts)
                self.assertEqual(send("/verify?count=3").status_code, 422)
            gpt.assert_called_once()

    def test_role_review(self):
        image = io.BytesIO()
        Image.new("RGB", (880, 400), color="ivory").save(image, format="JPEG")
        jpeg = image.getvalue()
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(service, "CACHE", Path(tmp)),
            patch.dict(os.environ, {"DANQING_API_KEY": "fake", "DANQING_CACHE_ONLY": "0"}),
            patch.object(service.httpx, "post") as gpt,
            patch.object(service, "Engine") as engine,
            TestClient(service.app, base_url="http://127.0.0.1") as client,
        ):
            coords = "0,527|512,1000"
            def send(faces=coords, body=jpeg, mime="image/jpeg", origin="http://127.0.0.1"):
                return client.post("/roles", params={"faces":faces}, content=body,
                                   headers={"content-type": mime, "origin": origin})
            for bad in ["", "1001,500", "-1,1", "1,2.1", "012,22", "2,3|", "1,2|5,6演示", "|".join(["0,0"] * 13)]:
                self.assertEqual(send(bad).status_code, 422)
            self.assertEqual(send(origin="https://invalid.example").status_code, 403)
            self.assertEqual(send(mime="image/png").status_code, 422)
            self.assertEqual(send(body=b"bad").status_code, 422)
            gpt.assert_not_called()
            roles = [{"kind": "女子", "clue": "长发"}, {"kind": "孩童", "clue":"小儿"}]
            for bad in [roles[:1], roles*2, [roles[0], {"kind":"未知","clue":"长发"}],
                        [roles[0], {"kind":"未明","clue":"   "}], [roles[0], {"kind":"未明","clue":"<"}]]:
                with self.assertRaises(service.Problem):
                    service.parse(json.dumps({"roles": bad}), faces=coords)
            gpt.return_value.json.return_value = {"choices": [{"message": {
                "content": json.dumps({"roles": roles})
            }}]}
            self.assertEqual(send().json(), {"roles": roles, "model": service.MODEL})
            sent = gpt.call_args.kwargs["json"]
            self.assertEqual(sent["max_completion_tokens"], 1200)
            content = sent["messages"][0]["content"]
            self.assertEqual(content[0]["text"], service.ROLE + "\n脸部中心点按顺序为 " + coords + "。")
            self.assertTrue(content[1]["image_url"]["url"].startswith("data:image/jpeg;base64,"))
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                self.assertEqual(send().json()["roles"], roles)
                self.assertEqual(send("512,1000|0,527").status_code, 422)
                self.assertEqual(client.post("/segment",content=jpeg,headers={"content-type":"image/jpeg"}).status_code,422)
            gpt.assert_called_once()
            engine.return_value.refine.assert_not_called()

    def test_lower_review(self):
        image = io.BytesIO()
        Image.new("RGB", (432, 256), color="ivory").save(image, format="JPEG")
        jpeg = image.getvalue()
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(service, "CACHE", Path(tmp)),
            patch.dict(os.environ, {"DANQING_API_KEY": "fake", "DANQING_CACHE_ONLY": "0"}),
            patch.object(service.httpx, "post") as gpt,
            patch.object(service, "Engine") as engine,
            TestClient(service.app, base_url="http://127.0.0.1") as client,
        ):
            coords = "215,328|751,660"

            def send(points=coords):
                return client.post("/lower?points="+points, content=jpeg, headers={"Content-Type": "image/jpeg"})

            for points in ["", "0,0", "1,2|3,1001", "1,2|3,4|5,6", "1,2|3,4&x=y"]:
                self.assertEqual(send(points).status_code, 422)
            gpt.assert_not_called()
            answer = {"label": "长裙", "structure": "连片裙摆", "evidence": "一条连续裙摆"}
            gpt.return_value.json.return_value = {"choices": [{"message": {
                "content": json.dumps(answer)
            }}]}
            self.assertEqual(send().json(), {**answer, "model": service.MODEL})
            sent = gpt.call_args.kwargs["json"]
            self.assertEqual(sent["max_completion_tokens"], 450)
            text = sent["messages"][0]["content"][0]["text"]
            self.assertTrue(text.endswith("女子脸部中心 215,328，需要辨认的布料内一点 751,660。"))
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                self.assertEqual(send().json()["label"], "长裙")
                self.assertEqual(send("215,328|752,660").status_code, 422)
            for change in [{"label": "外衣"}, {"evidence": " "}, {"structure": "无依据"}]:
                with self.assertRaises(service.Problem):
                    service.parse(json.dumps({**answer, **change}), lower=coords)
            gpt.assert_called_once()
            engine.return_value.predict.assert_not_called()

    def test_api(self):
        image = Image.open(service.ROOT.parent / "assets/mirror.jpg")
        image.thumbnail((960, 960))
        buf = io.BytesIO()
        image.save(buf, format="JPEG")
        jpeg = buf.getvalue()
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(service, "CACHE", Path(tmp)),
            patch.dict(
                os.environ, {"DANQING_API_KEY": "fake", "DANQING_CACHE_ONLY": "0"}
            ),
            patch.object(service.httpx, "post") as gpt,
            TestClient(service.app, base_url="http://127.0.0.1") as client,
        ):
            gpt.return_value.json.return_value = {
                "choices": [
                    {
                        "message": {
                            "content": '{"people":[{"id":1,"kind":"女子","face":[610,352],"cue":"照镜的女子"}],"regions":[{"owner":1,"layer":"主衣","label":"衣袖","tone":"蓝","anchors":[[790,449],[805,510]],"polygons":[[[734,389],[852,413],[877,525],[790,565],[695,530]]]}]}'
                        }
                    }
                ]
            }

            def call(path, blob=jpeg, **headers):
                return client.post(
                    path,
                    content=blob,
                    headers={"content-type": "image/jpeg", **headers},
                )

            self.assertEqual(
                call("/segment", origin="https://invalid.example").status_code, 403
            )
            self.assertEqual(call("/segment", b"bad").status_code, 422)
            segment = call("/segment")
            self.assertEqual(segment.status_code, 200)
            request = gpt.call_args.kwargs["json"]
            self.assertEqual(request["model"], service.MODEL)
            self.assertEqual(client.get("/health").json()["model"], service.MODEL)
            self.assertEqual(segment.json()["model"], service.MODEL)
            self.assertEqual(request["max_completion_tokens"], 4800)
            self.assertEqual(request["messages"][0]["content"][0]["text"], service.PROMPT)
            result = call("/analyze").json()
            self.assertEqual(gpt.call_count, 1)
            self.assertEqual(result["regions"], segment.json()["regions"])
            self.assertEqual(result["regions"][0]["tone"], "蓝")
            self.assertEqual(result["regions"][0]["owner"],result["people"][0]["id"])
            self.assertEqual(result["regions"][0]["anchors"], [[790, 449], [805, 510]])
            self.assertIn("mask", result)
            mask = Image.open(io.BytesIO(base64.b64decode(result["mask"])))
            self.assertEqual(mask.size, image.size)
            self.assertEqual(mask.histogram()[255], result["pixels"])
            self.assertGreater(result["pixels"], 0)
            with patch.dict(os.environ, {"DANQING_CACHE_ONLY": "1"}):
                self.assertEqual(call("/segment", jpeg + b" ").status_code, 422)
            self.assertEqual(gpt.call_count, 1)
