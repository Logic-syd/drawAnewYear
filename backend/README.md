# 丹青工坊 · GPT 与 SAM 2

Python 3.12，CPU 可运行，默认监听本机 127.0.0.1:4188。下载版已包含编译好的页面，不需要 Node.js 才能使用。以下命令从解压目录运行。

## 安装和运行

```sh
python -m venv .venv
# macOS 或 Linux
source .venv/bin/activate
# Windows PowerShell 改用 .\.venv\Scripts\Activate.ps1

# Windows 和 Linux CPU 版，macOS 跳过此行
python -m pip install torch==2.8.0 torchvision==0.23.0 --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r backend/requirements.txt
python backend/setup_models.py
python -m backend
```

按提示输入 OpenAI API Key，或提前设置 DANQING_API_KEY。直接回车仅使用本地缓存。启动后打开 http://127.0.0.1:4188 ，勾选「GPT + SAM 2 识别人物和衣物并选题」，选择图片、文件夹或多个 ZIP。等待整批完成后下载报告和 ZIP。Ctrl+C 停止。双击 HTML 仅运行普通离线版。

首次安装会下载 Meta 的 SAM 2 源码及 Ultralytics 发布的 SAM 2.1 Tiny 半精度权重，安装脚本校验固定版本和文件摘要。源码来自 https://github.com/facebookresearch/sam2 ，许可证保存在 backend/.models/LICENSE。下载包不含模型、密钥或用户图像缓存。后台优先使用可用的 CUDA，否则使用 CPU。

## 视觉模型与缓存

- 工坊、Python 后端和批量选画脚本共用 `studio/model.txt` 中的默认模型 `gpt-6.1-sol`。启动前可通过 `DANQING_MODEL` 显式指定模型。已停用的 GPT-4.1 系列会在启动时被拒绝，请清除旧配置。工坊页面和 `GET /health` 均显示当前模型。
- Python 端使用 OpenAI Chat Completions 接口。遇到模型无权限、请求失败或输出不完整时，该图片的处理会报错，不会自动更换模型或接口。
- 工坊把定位缓存保存在 `backend/.cache`，批量选画脚本将评分缓存写入指定输出目录。两个入口都要求缩略图字节、模型名和提示词同时匹配。使用新模型或提示词后，第一次在线处理可能重新计费。无法确认来源模型的旧缓存会被忽略，原文件保留。
- 设置 `DANQING_CACHE_ONLY=1` 或不提供密钥时只读取匹配缓存。缺少匹配记录时会明确报错，不会请求网络。

## 数据流

- 工坊将重新编码的 JPEG（最长边 960 像素）送到 Python。在线处理且未命中缓存时，Python 发送缩略图和 `studio/people.txt` 中的提示词给配置的视觉模型。人脸密集时，浏览器会额外发送一张局部拼图，请求同一模型判断是否把手或纹样误识别为人。其余画面若不超过 12 人且有男子、孩童或身份未明者，则改为追加完整缩略图与脸部坐标，复核角色。初筛通过的斜倚人物下装可能需要区分裙裤。工坊通过 `/lower` 另送一次人物局部图及脸部、衣物内点两个坐标，由 `studio/screening/lower.txt` 指示模型区分裤脚和裙摆。此结果只供工坊判断衣名，不改动 SAM 的轮廓。在线调用会产生费用，单幅新图最多三次视觉请求。请同时保留 `studio/people.txt`、`studio/closeup.txt`、`studio/roles.txt` 和 `studio/model.txt`。
- 识别按整件衣物分组，轮廓包含同一布面的阴影、折线和高光。每个 `people` 项有编号 `id`、人物类型 `kind`、面部中心 `face` 和指认短语 `cue`。每个 `regions` 项包含归属编号 `owner`、层次 `layer`、衣物类别 `label`、可见区域 `polygons`、主色系 `tone` 和 1 到 5 个明暗不同的衣料内部点 `anchors`。坐标均为相对输入缩略图的整数，左上角为 [0,0]，右下角为 [1000,1000]。工坊在底图上取色，验证配方并导出。
- 蒙版单独处理。Python 根据网页提交的初选区域自动放置正负点，SAM 2 分别尝试带框和不带框的分割，OpenCV 修补小缝隙。每幅图的蒙版至多保留一处，`analysis.json` 中的 `vision.sam2` 记录提示点或回退原因，蒙版与导出的 `image.png` 尺寸相同。错误的初选仍可能得到边界清晰的背景蒙版，配方分数无法判断服饰是否选对。

## 批量选画

运行 `python -m backend.screen paintings.zip --out screening` 仅生成缩略图和图片清单。追加 `--live` 后会读取缓存并在允许联网的情况下发送未命中的缩略图（最长边 800 像素）评分，结果写入 `screening/screen.json`。每条结果包含 `model` 字段。

## API

- GET /health 返回设备、模型和只读缓存开关。
- POST /analyze 接收 image/jpeg 原始字节，最长边 960。无需网页即可独立使用 GPT 第一组轮廓作为 SAM 2 初选。输出 JSON 含 people、regions、width、height，成功时 mask 为 Base64 灰度 PNG，白色为选区。无衣物时 regions 为空，拒绝候选时查看 info.reason。该简化接口没有网页的色块预筛，效果可能不同。
- POST `/segment` 返回人物和衣物初识别。POST `/verify?count=2` 接收 PNG 局部拼图，count 为实际格子数，范围 2 至 12。返回等长的 `verdicts` 数组，依次为人脸、非人脸或存疑。浏览器按原始人物编号移除非人脸及关联衣物，存疑项禁止出题，再合并衣层并验证配方。
- POST `/roles?faces=300,215%7C685,241` 接收与首轮相同的 JPEG。参数为 1 到 12 组千分坐标，用竖线分隔。返回等长的 `roles`，含 `kind` 与画面依据 `clue`。同一画面只调用局部复看、角色复核中的一项。直接调用 `/analyze` 不含浏览器端复看、按人合并和选题排序。
- 工坊另用 POST /refine 细分蒙版。该接口接收 application/json，image 为相同 JPEG 的 Base64，seed 为黑底白色选区 PNG 的 Base64，不加数据 URI 前缀。请求最大 3 MB。仅供本机单用户使用，模型串行处理。
- 运行 python -m unittest backend.test_backend 可用模拟 GPT、真实 SAM 测试独立接口。修改网页后用 npm ci 和 npm run studio 重建。安装 Chromium 后可用 node tests/sam.mjs a.zip b.zip 回放缓存，输出在 web/sam-audit。真实调用测试需显式设 LIVE_SAM=1。

## 1.0 的自动取景与原色选题

启动 Python 后端后，同一个工坊页面会在浏览器端计算每件衣物的取景、衣料底色和首选次序，导出无标记题图和框内坐标。使用已完成的人物和衣物识别结果，不会为取景发送第二组视觉请求。直接请求 `/analyze` 不包含网页的取景、选题与打包步骤。

## 识别接口一致性

完整测试包内可运行 `python -m unittest backend.test_backend backend.test_replay`。前者含本地 SAM 2 测试，需先安装权重。后者走两轮录制的 90 张全画缩略图请求和 10 次角色复核，验证本地缓存重读，并解析另 10 次局部复看的回复。均不会调用在线 API。Python 只做接口与蒙版处理，主题资格和叠穿整理仍在浏览器端。
