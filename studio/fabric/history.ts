// Small recognition receipts only. Source bytes, paths, prompts, account
// data, artwork titles and reconstructed answers never enter browser storage.

const prefix = "danqing/recognition/1/";
const maxCount = 200;
const maxBytes = 48000;
const encoder = new TextEncoder();
const digest = async (value: string) => {
  const b = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(b), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
};
export type Answer = {
  step: "segment" | "verify" | "roles";
  hash: string;
  body: Record<string, unknown>;
};
export type RecordSet = { model: string; answers: Answer[] };
const hex = /^[a-f0-9]{64}$/;
export function validAnswers(record: RecordSet) {
  const answers = record?.answers;
  return (
    !!record?.model &&
    Array.isArray(answers) &&
    answers.length >= 1 &&
    answers.length <= 2 &&
    answers.every((a, k) => {
      if (
        !a ||
        !hex.test(a.hash) ||
        !a.body ||
        typeof a.body.model !== "string"
      )
        return false;
      const model = a.body.model;
      if (model !== record.model && !model.startsWith(record.model + "-"))
        return false;
      if (!k)
        return (
          a.step === "segment" &&
          Array.isArray(a.body.people) &&
          Array.isArray(a.body.regions)
        );
      return a.step === "verify"
        ? Array.isArray(a.body.verdicts)
        : a.step === "roles" && Array.isArray(a.body.roles);
    })
  );
}
export async function historyKey(revision: string, model: string, id: string) {
  if (!hex.test(id) || !model || !revision) throw Error("无法校验本机识别记录");
  return prefix + (await digest(JSON.stringify([revision, model, id])));
}
export function historyKeys(storage: Storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix) && hex.test(key.slice(prefix.length)))
      keys.push(key);
  }
  return keys;
}
export function clearHistory(storage: Storage) {
  for (const key of historyKeys(storage)) storage.removeItem(key);
}
export async function recalled(storage: Storage, key: string, model: string) {
  try {
    const raw = storage.getItem(key);
    if (!raw || raw.length > maxBytes) return;
    const value = JSON.parse(raw);
    if (value.model !== model || !validAnswers(value)) return;
    if (
      (await digest(JSON.stringify([key, value.model, value.answers]))) !==
      value.sum
    )
      return;
    return value.answers as Answer[];
  } catch {
    return;
  }
}
export async function remember(
  storage: Storage,
  key: string,
  record: RecordSet,
  additional?: (value: unknown, model: string) => unknown,
) {
  try {
    if (
      !key.startsWith(prefix) ||
      !hex.test(key.slice(prefix.length)) ||
      !validAnswers(record)
    )
      return false;
    const { model, answers } = record;
    // Allow only the fields returned by the local recognition parser.
    const safe = answers.map((a) => {
      const { step, hash, body } = a;
      const fields =
        step === "segment"
          ? ["people", "regions"]
          : step === "roles"
            ? ["roles"]
            : ["verdicts"];
      const keys = ["model", ...fields];
      return {
        step,
        hash,
        body: {
          ...Object.fromEntries(keys.map((k) => [k, body[k]])),
          ...(step === "segment" && body.construction && additional
            ? { construction: additional(body.construction, model) }
            : {}),
        },
      };
    });
    const data = JSON.stringify({
      model,
      answers: safe,
      time: Date.now(),
      sum: await digest(JSON.stringify([key, model, safe])),
    });
    if (
      encoder.encode(data).length > maxBytes ||
      /data:image|base64,|https?:\/\/|bearer\s/i.test(data)
    )
      return false;
    // Keep an older valid record if writing fails. A full drive should
    // never turn a completed image into a processing error.
    storage.setItem(key, data);
    const keys = historyKeys(storage);
    if (keys.length > maxCount) {
      const age = (k: string) => {
        try {
          return Number(JSON.parse(storage.getItem(k)!).time) || 0;
        } catch {
          return 0;
        }
      };
      const old = keys
        .filter((k) => k !== key)
        .map((k) => ({ k, t: age(k) }))
        .sort((a, b) => a.t - b.t);
      for (const row of old.slice(0, keys.length - maxCount))
        storage.removeItem(row.k);
    }
    return true;
  } catch {
    return false;
  }
}
