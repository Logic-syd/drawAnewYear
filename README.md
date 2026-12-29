# 画个中国年

[开发、预发回归与独立审核](docs/review.md) · 新功能用 `feat/*`，修复用 `fix/*`，两者从 `main` 建立。通过 PR 依次进入 `pre` 和 `main`。

## 版本管理

`main` 保存游戏、丹青工坊、分析后端、题库和测试代码。`gh-pages` 只发布网页成品。版本标签标记源码提交，标签说明记录对应的网页提交。

首个带标签的好友测试版 `v1.0.0-beta.1` 对应 [网页提交 305aed3](https://github.com/Logic-syd/drawAnewYear/commit/305aed3133880d2a1700cda5b9984e8830dfcca9)。网页有 50 题，微信小游戏有 35 题，丹青工坊沿用自己的版本号 1.2。后续测试版依次用 `v1.0.0-beta.2` 等标签，正式版用 `v1.0.0`。

在新的克隆目录中可用以下命令复现这次网页测试版。需要 Node.js 24 和 Chromium，无需 AI 密钥或工坊另存的原图测试包。

```sh
git switch --detach v1.0.0-beta.1
npm ci
npm run friends:50
npm run test:50
```

网页版文件位于 `web/friends50/site/`。可用[发布清单](tests/screening/mama50/web-release.json)核对文件的 SHA-256。空文件 `.nojekyll` 在发布到 GitHub Pages 时添加。

## 妈妈的新衣 · 50 题好友测试

[打开测试版](https://logic-syd.github.io/drawAnewYear/)。本轮采用[丹青工坊 1.2 的 50 道主选](docs/mama-50.md)，使用修订后的取色点和原画颜色。每画一题，随机出题，优先把相近的原色与配方分开。看画时轻触画面任意位置即可进入调色。调色时点「看原画」能看全画。选中颜料后，在调色碟中落笔才会加色。提交过就能跳过，达到 99% 后手动收入丹青谱才会退出抽题。

交卷后点「接着调」，可以保留这碟颜色和已经画过的笔数。每次落笔只加一份颜料。轻点、长按、来回涂都一样，抬手再落笔才会再加一份。想从白碟开始就点「重调」。

点「今日一色」可以接当天的题。交卷会盖日印，点近七天的日印可以看当天最高分的年签。任意分数都能「晒给朋友」。网页可保存带同题二维码的年签或复制链接，微信小游戏可通过原生卡片转发。朋友的成绩只用于比较，分数和收藏仍需自己获得。

**微信小游戏** 仍用 35 题。用 Node.js 24 执行 `npm ci` 和 `npm run wechat`。在微信开发者工具选择「小游戏」，导入 `web/season/wechat/`，也可以解压 `web/season/mama-35-wechat.zip` 再导入。项目根目录仍是旧画廊的入口。[小游戏导入与真机核对](cloak/WECHAT.md)

[试玩看板](https://logic-syd.github.io/drawAnewYear/notes.html) 接收朋友在「丹青谱 → 试玩小记」里复制的回执。GitHub Pages 版只在本机记数，由玩家自行分享。看板能查看首次试玩题数、首次收藏用时、逐题重试、接近 99% 后是否继续以及次日回访。可选的自愿同步服务与部署方式见[试玩小记说明](cloak/trial/README.md)。

在 Node.js 24 下运行 `npm ci` 和 `npm run friends:50` 构建当前好友测试版。网页发布用 `web/friends50/site/`，单文件试玩和看板在 `web/friends50/` 下。用 `npm run test:50` 重放 50 题浏览器测试。此次启用独立的进度、日印和小记。

`npm run season` 仍构建 35 题兼容版本和小游戏。运行 `npm test`、`npm run test:season` 和 `npm run test:friends` 复查题库、手机操作和小记。运行 `npm run test:wechat`、`npm run test:social` 和 `npm run test:posters` 复查小游戏接口、分享、日印与年签。运行 `npm run audit:friends` 复测单笔补色。[制作与验证记录](cloak/SEASON.md)

## 调色引擎实验

用 `npm run mixing:preview` 生成独立的 [调色 0.2 试玩](mixing/README.md)，打开 `web/mixing/play/index.html`。想对照原版 0.1，运行 `npm run test:mixing` 重放两种曲线、复核配方并模拟触屏。常规好友版、微信版和工坊沿用原有混色，实验版分开存档。

## 妈妈的新衣 · 十题试玩版

用 Node.js 24 在根目录运行 `npm ci` 和 `npm run cloak`，直接打开 `web/cloak/index.html` 即可玩。微信开发者工具导入 `web/cloak`。十件衣饰取色自十幅画。点「重调」清空调色碟，每件提交过一次就可跳过。达到 99% 后可手动收藏，只有收入丹青谱的题才会退出随机抽题。详见[玩法、测试与取样记录](cloak/README.md)。

## 丹青工坊 · 给家里添点年味

[家具分析 0.1](studio/objects/README.md) 独立运行。先从无标题缩略图中选画，再量桌案、坐具、床榻、柜架和屏风上看得清的底色。支持批量图片、文件夹和 ZIP，导出离线图册与 JSON。运行 `npm run studio:objects` 只读家具缓存。识别新画前请按说明配置密钥和本次预算。这个入口不出题，原有人物工坊保持不变。

## 丹青工坊 1.2 · 先筛画，再出题

[AI 版使用方法](studio/AI.md)。在根目录运行 `npm ci` 和 `npm run studio`。设置 `DANQING_API_KEY` 后用 `npm run studio:ai` 启动本机服务。选择 AI 模式，导入图片、文件夹或 ZIP，点「导出推荐题」获取干净题图、画中原色和调色配方。解压后打开 `题目一览.html` 看题图，白圈和答案可分别隐藏。整批 ZIP 另含原画分析、暂缓原因和备选。工坊保留衣褶、暗面和刺绣所占的衣物面积，避开混色的取色点，优先把相近的题分开。游戏发布独立进行。

[1.2 筛画验收](studio/screening/README.md) 在人物和衣物识别后检查主色、可见大小、纹样和背景。整幅没有合适的衣物就跳过，原因见整批包里的 `selection.csv`。运行 `npm run test:screening` 可在没有原画包的情况下验证规则。

新衣复核版会把白褶分隔的主色和同一人的两只宽袖一起看。若斜倚人物的下装容易被误认，会按需另看一次局部。参见[十幅新画的验收记录](docs/mama-ten-validation.md)。

[妈妈的新衣 · 50 道主选与 8 道备选](docs/mama-50.md) 记录 062–091 新画盲测与离线试玩。修订版优先在同件衣服的肩袖与侧面选取色点，裙裤和衣摆可保留原位。好友测试版使用 50 题，备选不参与抽题。

使用带三份底图包的复测版运行 `npm run fabric:release`，可离线重放[1.1 选色、推荐与实际导出检查](studio/fabric/README.md)。运行 `npm run test:fabric` 可做快速单测。[1.0 选题](studio/selection/README.md)、[0.9 取景](studio/framing/README.md)与[0.8 人物和衣物](studio/understanding/README.md)的验收记录独立保留。

## 画廊版 · 原色挑战

打开构建后的 `web/画个中国年.html` 可离线玩。从下方蘸颜料拖进碟里涂抹，也可先选好颜料再在碟里画。每次落笔加一份，按住涂抹只延长笔迹。抬手再涂可以继续加色，碟外轻点不加色。第 100 笔完成时提示颜料溢出，点「重来」清空调色碟并保留原题。调色碟最多容纳 30 份颜料。只有加色会超过容量时，才按原比例减少多出的旧颜料。配方用量只保存在本机，不在界面显示。画面只重绘最近 48 笔的轨迹。点画卷可看底图。

初次从《裘装对镜》外衣开始。「落款」查看画作背景和分数。低于 98% 会提示偏色方向，达到 98% 提示接近，达到 99% 可手动收藏到本机「华夏丹青谱」。浏览器禁止本地存储时仅本次有效。可重试同题、轮换同幅画的部位，或随机进入下一幅，每轮 50 幅不重复。

[画目](docs/gallery.jpg) · [来源和取样记录](docs/sources.md) · [首幅拆画方案](docs/mirror.md)

50 幅共 101 题。首幅手描三个区域，其他画各有两个软边圆形局部。目标取自游戏底图实际像素。每处在人工指定的范围内，选取接近局部中间色、且模拟颜料能调到收藏线的像素。测试配方在 `tests/solutions.json`，未打包进游戏。

## 开发与验证

使用 Node 24 和 npm。测试浏览器默认使用 /usr/bin/chromium，可通过 CHROME 指定本机路径。

```sh
npm ci
npm run build
npm test
npm run smoke
npm run layers
npm run gallery
npm run dev
```

开发服务监听 5173 端口，监视 Web 代码。微信小游戏需重新执行构建，用微信开发者工具导入包含 project.config.json 的项目根目录，游戏目录为 minigame。配置使用 touristappid 占位，联调与发布使用实际小游戏 AppID。浏览器测试用模拟接口检查微信入口，微信开发者工具和真机仍需验证。

## 实现

- `src/core.ts` 负责模拟混色、出题、进度及评分。Spectral.js 根据八个色值估算光谱，按固定顺序重算配方。结果不代表实测颜料。OKLab 色差决定纯色得分。
- `src/art.ts` 负责原图和区域着色，`src/ui.ts` 负责游戏画布和命中区域，浏览器与微信各有独立入口。抽题历史存本机，读写失败时退回内存。
- 代码使用 Spectral.js、svgpath 和马善政字体，许可随构建产物提供。原画数字图像授权待复核。部分为长卷局部或馆藏缩略图。试玩无需登录。静态网页不上传试玩小记。
