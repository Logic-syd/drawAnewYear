import { createHash, randomInt } from "node:crypto";

// Full analysis-image coordinates, independent of the current detector. Keep
// labels private. Corrections to the key require a new revision.
const revision = "portrait-review-v1";
const paintings = {
  A05: ["仕女册 · 第九幅", 1440, 1169, [220, 342, 520, 704]],
  A06: ["中国女子", 913, 1440, [105, 404, 379, 551]],
  brocade: ["雍正皇后像", 907, 1440, [147, 195, 614, 1119]],
  royal: ["淑嘉皇贵妃像", 985, 1440, [167, 114, 650, 1045]],
  apron: ["麻姑献寿", 883, 1440, [224, 185, 477, 921]],
  child: ["早生贵子", 812, 1440, [85, 390, 645, 840]],
};

// The first six controls reproduce the six registered picks. Further controls
// test a shadow, a second sleeve, a second view, and a crowded composition.
const cases = [
  [
    "A05",
    [478, 795],
    "妈看上了坐着那位的浅青外衫。",
    "pass",
    "膝头是坐着女子的外衫。",
  ],
  [
    "A06",
    [374, 764],
    "妈想照着她这件金黄绣衫做一件。",
    "pass",
    "两只袖子同属这件金黄绣衫。",
  ],
  [
    "brocade",
    [378, 1077],
    "妈想要皇后穿的那件金黄外袍。",
    "pass",
    "取的是金袍下摆。",
  ],
  [
    "royal",
    [388, 661],
    "妈喜欢那件金线绣花的藏蓝袍子。",
    "pass",
    "袖子上能看到藏蓝底色。",
  ],
  [
    "apron",
    [571, 648],
    "妈要腰间那件豆绿围裙。",
    "pass",
    "靠近边缘，圆心仍在绿色布面。",
  ],
  [
    "apron",
    [545, 954],
    "妈喜欢绿围裙下面那条玫红长裙。",
    "pass",
    "长裙独立可辨，同画还可出围裙。",
  ],
  [
    "royal",
    [613, 619],
    "妈想照着她这件藏蓝绣袍做一件。",
    "pass",
    "画面右侧袖子的暗面也属于蓝袍。",
  ],
  [
    "A06",
    [256, 741],
    "妈想要这件金黄上衣。",
    "pass",
    "画面左侧的金袖被披帛隔开，仍属于上衣。",
  ],
  [
    "apron",
    [458, 785],
    "妈想要那件绿色围裙。",
    "pass",
    "围裙亮面。",
    [175, 240, 590, 828],
  ],
  [
    "child",
    [392, 788],
    "妈喜欢树下站着的那位女子的蓝衣裳。",
    "pass",
    "树下女子的蓝色外袖。",
  ],

  [
    "child",
    [161, 1135],
    "妈想要童子头上的明黄发带。",
    "reject",
    "童子的裤脚不能用作发带。",
    null,
    true,
  ],
  [
    "A05",
    [352, 462],
    "妈看上了坐着那位的浅青外衫。",
    "reject",
    "取色点在身后的屏风。",
    null,
    true,
  ],
  [
    "A05",
    [610, 609],
    "妈想要坐着那位的浅色外衣。",
    "reject",
    "点在后面站着的人身上。",
    null,
    true,
  ],
  [
    "brocade",
    [378, 1077],
    "妈喜欢皇后这件大红外袍。",
    "reject",
    "外袍金黄，题干却说大红。",
    null,
    true,
  ],
  [
    "brocade",
    [471, 970],
    "妈想要皇后穿的那件金黄外袍。",
    "reject",
    "点在两襟之间的枣红衣摆。",
  ],
  [
    "royal",
    [732, 696],
    "妈喜欢那件金线绣花的藏蓝袍子。",
    "reject",
    "点在座椅上。",
  ],
  [
    "apron",
    [458, 785],
    "妈喜欢绿围裙下面那条玫红长裙。",
    "reject",
    "点在围裙上，未指向长裙。",
  ],
  [
    "A06",
    [328, 535],
    "妈想照着她这件金黄绣衫做一件。",
    "reject",
    "取色点在脸上。",
  ],
  [
    "A06",
    [447, 705],
    "妈想要她披在臂弯的深色披巾。",
    "reject",
    "取色点在身后架子上。",
  ],
  [
    "child",
    [161, 1135],
    "妈想要树下那位女子的长裙。",
    "reject",
    "点在左下方童子裤腿上。",
  ],

  [
    "A05",
    [478, 795],
    "妈看上了那位姑娘的外衣。",
    "review",
    "两人都有外衣，题干应说明是哪一位。",
  ],
  [
    "brocade",
    [378, 1077],
    "妈想要皇后穿的那件金黄外袍。",
    "review",
    "只剩局部纹理，需退回能看清人物的取景。",
    [326, 1010, 103, 135],
  ],
];

const instructions = [
  "你是独立验题员。每次只看当前这一题，不推断其他题的答案。",
  "先忽略白圈，检查题干能否唯一指明画中的人物及衣物，取景是否让人认得出它。",
  "再看白圈中心和物件、颜色是否相符。允许深褶、背光和同画不同衣物。只评图文对应，不评选题优先级及调色难度。",
  "圈错、人物或物件不符、色名明显错误选 reject。仅有题意歧义或取景问题选 review。其余选 pass。",
  '返回一个 JSON 对象，格式为 {"id":"题目编号","decision":"pass 或 reject 或 review"}。',
].join("");
const digest = (value) =>
  createHash("sha256").update(value).digest("hex").slice(0, 20);
function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

export function makeChallenge(images) {
  const sources = {};
  const items = cases.map(
    ([source, point, prompt, decision, reason, view, critical = false]) => {
      const data = images[source];
      if (
        !/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/]+=*$/.test(data)
      )
        throw new Error("独立验题缺少全图或图像格式不支持 " + source);
      if (!sources[source]) sources[source] = { id: digest(data), data };
      const [title, w, h, frame] = paintings[source];
      const [x, y, a, b] = view ?? frame;
      const nx = (n) => +((n * 1000) / w).toFixed(4),
        ny = (n) => +((n * 1000) / h).toFixed(4);
      const item = {
        image: sources[source].id,
        title,
        prompt,
        focus: [nx(x), ny(y), nx(a), ny(b)],
        sample: [nx(point[0]), ny(point[1])],
      };
      const id = digest(JSON.stringify(item));
      return {
        question: { id, ...item },
        answer: { id, decision, reason, critical },
      };
    },
  );
  const version =
    revision +
    "-" +
    digest(JSON.stringify([instructions, items.map((row) => row.question)]));
  const key = { version, answers: items.map((row) => row.answer) };
  const bundle = {
    version,
    instructions,
    coordinates:
      "focus 为 [左,上,宽,高]。sample 为白圈中心 [x,y]。各值均相对完整原图，左上原点，横纵各为 0 至 1000。",
    images: Object.fromEntries(
      Object.values(sources).map(({ id, data }) => [id, data]),
    ),
    cases: shuffle(items.map((row) => row.question)),
  };
  return { bundle, key };
}

// Requiring a decision for every item prevents a reviewer skipping all of the
// difficult negatives. Never substitute "pass" for an absent assessment.
export function gradeChallenge(key, submission) {
  const expected = new Map(key.answers.map((item) => [item.id, item]));
  const replies = new Map(),
    issues = [];
  const total = expected.size;
  if (submission != null) {
    if (
      submission.version !== key.version ||
      !Array.isArray(submission.answers)
    )
      issues.push("答卷版本或格式错误");
    else
      for (const row of submission.answers) {
        if (
          !expected.has(row?.id) ||
          replies.has(row.id) ||
          !["pass", "reject", "review"].includes(row.decision)
        ) {
          issues.push("存在重复、未知编号或无效判断");
          continue;
        }
        replies.set(row.id, row.decision);
      }
  }
  const answered = replies.size;
  const complete = answered === total && !issues.length;
  const serious = { hits: 0, total: 0, rate: null },
    normal = { falseRejects: 0, total: 0, rate: null },
    review = { hits: 0, total: 0 };
  const criticalMisses = [];
  for (const { id, decision, reason, critical } of expected.values()) {
    const actual = replies.get(id);
    const hit = actual === decision;
    if (decision === "reject") {
      serious.total++;
      if (hit) serious.hits++;
      if (critical && !hit && actual) criticalMisses.push(id);
    } else if (decision === "pass") {
      normal.total++;
      if (!hit && actual) normal.falseRejects++;
    } else {
      review.total++;
      if (hit) review.hits++;
    }
    if (actual && !hit)
      issues.push(id + " · " + actual + " → " + decision + " · " + reason);
  }
  if (complete) {
    serious.rate = serious.hits / serious.total;
    normal.rate = normal.falseRejects / normal.total;
  }
  const passed =
    complete &&
    serious.rate >= 0.95 &&
    normal.rate <= 0.1 &&
    !criticalMisses.length &&
    review.hits === review.total;
  if (submission != null && answered !== total)
    issues.push("缺少 " + (total - answered) + " 条有效判断");
  return {
    status: !submission ? "pending" : passed ? "pass" : "fail",
    passed,
    answered,
    total,
    serious,
    normal,
    review,
    criticalMisses,
    issues,
  };
}

// Do not include an answer key, expected class counts or case diagnostics in
// this file. For an automated evaluator, pass one question and its image only.
export function challengePage(bundle) {
  const { version, images, cases: questions } = bundle;
  const payload = JSON.stringify({ version, images, questions }).replaceAll(
    "<",
    "\\u003c",
  );
  return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>独立验题 · 妈妈的新衣</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:#163d34;background:#f6f1e7;font:16px/1.6 system-ui,sans-serif}
main{width:min(100%,520px);margin:auto;padding:16px}
header,footer,.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
header{border-bottom:1px solid #ded2b7;padding-bottom:8px;color:#86502f;font-size:14px}
h1{font:600 23px/1.4 serif;margin:14px 0}
p{margin:8px 0}article{padding:14px;background:#fffcf4;border-radius:12px;border:1px solid #dcd1b9}
figure{margin:auto;position:relative}
canvas{display:block;width:100%;height:auto}
i{border-radius:100%;border:3px solid white;box-shadow:0 0 2px 2px #33231299,inset 0 0 2px 1px #33231288;position:absolute;transform:translate(-50%,-50%);width:24px;height:24px}
button{color:inherit;background:#fcfaf5;border-radius:8px;font:inherit;min-height:44px;padding:8px;border:1px solid #b2b7a3;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
.primary,button[aria-pressed=true]{color:white;background:#154a40;border:1px solid #154a40}
.row button{flex:1}
footer{margin-top:16px}
small,.hint{color:#785637;font-size:14px}
[hidden]{display:none}
</style>
<main><header><span>妈妈的新衣　·　独立验题</span><span id="count"></span></header>
<h1 id="prompt"></h1><article>
<figure><canvas aria-label="题目画面"></canvas><i hidden></i></figure>
<p class="hint" id="status" aria-live="polite"></p>
<div class="row"><button id="reveal" class="primary">查看取色点</button></div>
<div class="row" id="choices" hidden><button value="pass">通过</button><button value="review">需修改</button><button value="reject">拒绝</button></div>
</article>
<footer><button id="prev">上题</button><span id="progress"></span><button id="next">下题</button><button class="primary" id="save" hidden>下载答卷</button></footer>
<p class="hint">先判断能否找到衣物，再看白圈中心。圈错、人物或物件不符、色名明显错误请拒绝。只需换取景或改题干消除歧义选「需修改」。允许暗褶、背光和同画出多题。</p>
<small>仅在本页暂存，刷新会清空。全部完成后请下载答卷。</small>
</main><script>
const {version,images,questions}=${payload};
const $=q=>document.querySelector(q);
let index=0;
const decisions=new Map();
function refresh(){
  const item=questions[index];
  const value=decisions.get(item.id);
  document.querySelectorAll('#choices button').forEach(button=>button.setAttribute('aria-pressed',String(value===button.value)));
  $('#progress').textContent='已答 '+decisions.size+' 题';
  $('#save').hidden=decisions.size!==questions.length;
  $('#prev').disabled=index===0;
  $('#next').hidden=decisions.size===questions.length&&index===questions.length-1;
  $('#next').disabled=!value&&index===questions.length-1;
  $('#count').textContent=(index+1)+' / '+questions.length;
  $('#status').textContent=$('i').hidden?'先凭题干找衣物，看清后再揭开白圈。':'请核对白圈中心和题干。';
}
function render(){
  const item=questions[index],image=new Image(),canvas=$('canvas'),marker=$('i');
  $('#prompt').textContent=item.prompt;
  marker.hidden=$('#choices').hidden=true;
  $('#reveal').hidden=false;
  $('#reveal').disabled=true;
  canvas.width=1;
  canvas.height=1;
  refresh();
  image.onload=()=>{
    if(item!==questions[index])return;
    const [x,y,w,h]=item.focus, [u,v]=item.sample;
    const sx=image.width/1000, sy=image.height/1000;
    canvas.width=Math.round(w*sx);canvas.height=Math.round(h*sy);
    canvas.getContext('2d').drawImage(image,x*sx,y*sy,w*sx,h*sy,0,0,canvas.width,canvas.height);
    $('figure').style.width='min(100%,'+(45*canvas.width/canvas.height)+'vh)';
    marker.style.left=100*(u-x)/w+'%'; marker.style.top=100*(v-y)/h+'%';
    $('#reveal').disabled=false;
    if(decisions.has(item.id))$('#reveal').click();
  };
  image.onerror=()=>{if(item===questions[index])$('#status').textContent='读取画面失败，请重新生成验题包。'};
  image.src=images[item.image];
}
$('#reveal').onclick=()=>{$('i').hidden=$('#choices').hidden=false;$('#reveal').hidden=true;refresh()};
$('#choices').onclick=e=>{if(e.target.value){decisions.set(questions[index].id,e.target.value);refresh()}};
$('#prev').onclick=()=>{index--;render()};
$('#next').onclick=()=>{index=index+1<questions.length?index+1:questions.findIndex(q=>!decisions.has(q.id));render()};
$('#save').onclick=()=>{
  const answers=Array.from(decisions,([id,decision])=>({id,decision}));
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify({version,answers},null,2)],{type:'application/json'}));
  link.download='challenge-answers.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
};
render();
</script></html>`;
}
