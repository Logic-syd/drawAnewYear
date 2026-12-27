// Only counters and calendar days cross the reporting boundary. No recipe,
// contact path, URL, exact timestamp or device/account identifier is exported.
export const counters = [
  "views",
  "started",
  "submitted",
  "resumed",
  "cleared",
  "skipped",
  "saved",
  "near",
  "continued",
  "resubmitted",
  "recovered",
  "spill",
] as const;
export type CardRecord = Record<(typeof counters)[number], number>;
export function cardRecord(): CardRecord {
  return {
    views: 0,
    started: 0,
    submitted: 0,
    resumed: 0,
    cleared: 0,
    skipped: 0,
    saved: 0,
    near: 0,
    continued: 0,
    resubmitted: 0,
    recovered: 0,
    spill: 0,
  };
}
export const activityNames = [
  "card",
  "invite",
  "save",
  "friend",
  "answer",
  "today",
  "stamp",
] as const;
export type Activity = (typeof activityNames)[number];
export const activityRecord = () => ({
  card: 0,
  invite: 0,
  save: 0,
  friend: 0,
  answer: 0,
  today: 0,
  stamp: 0,
});
export type Report = {
  id: string;
  revision: number;
  firstDay: number;
  lastDay: number;
  returned: boolean;
  returningPlayer: boolean;
  firstCollection: number;
  firstDepth: number;
  depths: number[];
  cards: Record<string, CardRecord>;
  activity?: ReturnType<typeof activityRecord>;
};
export function localDay(now: number) {
  const d = new Date(now);
  return Math.floor(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000,
  );
}
export function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (i) =>
    i.toString(16).padStart(2, "0"),
  ).join("");
}
export function blankReport(id: string, day: number, prior: boolean): Report {
  return {
    id,
    revision: 0,
    firstDay: day,
    lastDay: day,
    returned: false,
    returningPlayer: prior,
    firstCollection: -1,
    firstDepth: 0,
    depths: [0, 0, 0, 0, 0],
    cards: {},
  };
}
export const depthLabels = ["0 题", "1 题", "2～4 题", "5～9 题", "10 题以上"];
export const bin = (n: number) => (n < 2 ? n : n < 5 ? 2 : n < 10 ? 3 : 4);
const bit = (x: unknown) => x === 0 || x === 1;
const uint = (n: unknown, max = 1e7) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max;
const fail = (): never => {
  throw Error("小记格式有误，请复制完整内容");
};
export const tokenPattern = /DQ[12]\.[a-zA-Z0-9_-]+/g;
// WeChat's game runtime has neither DOM nor window.atob. Both the old
// and the extended receipt contain only ASCII (numeric rows and ids).
const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function packText(s: string) {
  let out = "",
    buffer = 0,
    bits = 0;
  for (let i = 0; i < s.length; i++) {
    const b = s.charCodeAt(i);
    if (b > 127) return fail();
    buffer = (buffer << 8) | b;
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      out += alphabet[(buffer >>> bits) & 63];
    }
  }
  if (bits) out += alphabet[(buffer << (6 - bits)) & 63];
  return out;
}
export function unpackText(s: string) {
  if (s.length % 4 === 1) return fail();
  let out = "",
    buffer = 0,
    bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = alphabet.indexOf(s[i]);
    if (v < 0) return fail();
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      const b = (buffer >>> bits) & 255;
      if (b > 127) return fail();
      out += String.fromCharCode(b);
    }
  }
  if ((buffer & ((1 << bits) - 1)) !== 0) return fail();
  return out;
}
// One replaceable snapshot per browser. The envelope is deliberately
// bounded and uncompressed so it can also be validated on the receiving side.
export function encodeReport(r: Report) {
  const rows = Object.entries(r.cards).map(([k, row]) => [
    k,
    ...counters.map((c) => row[c]),
  ]);
  const packet = [
    r.id,
    r.revision,
    r.firstDay,
    r.lastDay,
    +r.returned,
    +r.returningPlayer,
    r.firstCollection,
    r.firstDepth,
    r.depths,
    rows,
  ];
  if (r.activity) packet.push(activityNames.map((k) => r.activity![k]));
  return (r.activity ? "DQ2." : "DQ1.") + packText(JSON.stringify(packet));
}
export function decodeReport(code: string, ids: ReadonlySet<string>): Report {
  if (
    typeof code !== "string" ||
    code.length > 8192 ||
    !/^DQ[12]\.[A-Za-z0-9_-]+$/.test(code)
  )
    return fail();
  let p;
  try {
    p = JSON.parse(unpackText(code.slice(4)));
  } catch {
    return fail();
  }
  if (!Array.isArray(p) || p.length !== (code.startsWith("DQ2.") ? 11 : 10))
    return fail();
  const [
    id,
    revision,
    firstDay,
    lastDay,
    again,
    prior,
    firstCollection,
    firstDepth,
    depths,
    rows,
  ] = p;
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{24}$/.test(id) ||
    !uint(revision, 1e9) ||
    revision < 1 ||
    !uint(firstDay, 200000) ||
    !uint(lastDay, 200000) ||
    lastDay < firstDay ||
    !bit(again) ||
    !bit(prior) ||
    (again && lastDay === firstDay) ||
    (lastDay === firstDay + 1 && !again) ||
    !(firstCollection === -1 || uint(firstCollection, 1e9)) ||
    !uint(firstDepth, ids.size) ||
    !Array.isArray(depths) ||
    depths.length !== depthLabels.length ||
    !depths.every((v) => uint(v)) ||
    !depths.some(Boolean) ||
    depths.reduce((a, b) => a + b, 0) > revision ||
    !Array.isArray(rows) ||
    rows.length > ids.size
  )
    return fail();
  const cards: Report["cards"] = {};
  let submitted = 0,
    saved = 0;
  for (const a of rows) {
    if (
      !Array.isArray(a) ||
      a.length !== 1 + counters.length ||
      !a.slice(1).every((v) => uint(v))
    )
      return fail();
    const key = a[0];
    if (
      typeof key !== "string" ||
      !ids.has(key) ||
      Object.prototype.hasOwnProperty.call(cards, key)
    )
      return fail();
    const row = cardRecord();
    counters.forEach((name, i) => (row[name] = a[i + 1]));
    if (
      row.recovered > row.resubmitted ||
      row.resubmitted > row.continued ||
      row.continued > row.near ||
      row.near > row.submitted ||
      row.continued > row.resumed ||
      row.saved > 1 ||
      row.submitted > revision ||
      Math.max(...a.slice(1)) > revision
    )
      return fail();
    cards[key] = row;
    submitted += Number(row.submitted > 0);
    saved += row.saved;
  }
  if (
    firstDepth > submitted ||
    !depths[bin(firstDepth)] ||
    Boolean(saved) !== firstCollection >= 0
  )
    return fail();
  let activity: Report["activity"];
  if (p.length === 11) {
    const stats = p[10];
    if (
      !Array.isArray(stats) ||
      stats.length !== activityNames.length ||
      stats.some((v) => !uint(v) || v > revision)
    )
      return fail();
    activity = activityRecord();
    activityNames.forEach((key, i) => (activity![key] = stats[i]));
    if (
      activity.answer > activity.friend ||
      activity.stamp > lastDay - firstDay + 1
    )
      return fail();
  }
  return {
    ...(activity ? { activity } : {}),
    id,
    revision,
    firstDay,
    lastDay,
    returned: !!again,
    returningPlayer: !!prior,
    firstCollection,
    firstDepth,
    depths,
    cards,
  };
}
export function mergeReport(target: Map<string, Report>, r: Report) {
  if ((target.get(r.id)?.revision ?? 0) >= r.revision) return false;
  target.set(r.id, r);
  return true;
}
export function summarize(reports: Report[], day?: number) {
  const activity = activityRecord(),
    participants = activityRecord();
  const counts = cardRecord(),
    depths = depthLabels.map(() => 0),
    firstDepths: number[] = [];
  const cards: Record<
    string,
    CardRecord & { people: number; retries: number; repeaters: number }
  > = {};
  const firstTimes: number[] = [];
  let players = 0,
    second = 0,
    returning = 0,
    kept = 0,
    observed = 0,
    collections = 0,
    first = 0;
  for (const r of reports) {
    let played = false;
    for (const k of activityNames) {
      const count = r.activity?.[k] ?? 0;
      activity[k] += count;
      if (count) participants[k]++;
    }
    firstDepths[r.firstDepth] = (firstDepths[r.firstDepth] ?? 0) + 1;
    if (r.firstDepth >= 1) first++;
    if (r.firstDepth >= 2) second++;
    if (r.returningPlayer) returning++;
    if (r.returned) kept++;
    // A copied day-zero report is right-censored. A continuously observed
    // cohort can be counted once its entire next calendar day has elapsed.
    if (
      r.returned ||
      r.lastDay > r.firstDay + 1 ||
      (day !== undefined && day > r.firstDay + 1)
    )
      observed++;
    if (r.firstCollection >= 0) {
      collections++;
      if (!r.returningPlayer) firstTimes.push(r.firstCollection);
    }
    r.depths.forEach((n, i) => (depths[i] += n));
    for (const [id, q] of Object.entries(r.cards)) {
      const t = (cards[id] ??= {
        ...cardRecord(),
        people: 0,
        retries: 0,
        repeaters: 0,
      });
      for (const field of counters) {
        t[field] += q[field];
        counts[field] += q[field];
      }
      if (q.submitted) {
        t.people++;
        played = true;
      }
      if (q.submitted > 1) {
        t.repeaters++;
        t.retries += q.submitted - 1;
      }
    }
    if (played) players++;
  }
  firstTimes.sort((a, b) => a - b);
  const half = Math.floor(firstTimes.length / 2);
  const median = firstTimes.length
    ? Math.round(
        (firstTimes[half] +
          firstTimes[Math.floor((firstTimes.length - 1) / 2)]) /
          2,
      )
    : null;
  return {
    total: reports.length,
    players,
    first,
    second,
    returning,
    kept,
    observed,
    collections,
    median,
    firstCount: firstTimes.length,
    depths,
    firstDepths,
    activity,
    participants,
    counts,
    cards,
  };
}
