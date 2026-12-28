import { edition, localKeyFor } from "./edition.ts";
import { wardrobe, type Order } from "./mama.ts";
import { trialDeck } from "./strokeDeck.ts";
import { Game, type Store, type Recipe } from "./core.ts";
import { SingleDoseGame } from "./brushRound.ts";
import { SeasonRound, type PlaySession } from "./seasonRound.ts";

declare const STROKE_TRIAL: boolean;
declare const MAMA_BATCH: Order[];
const trial = typeof STROKE_TRIAL !== "undefined" && STROKE_TRIAL;
const seasonal = typeof MAMA_BATCH !== "undefined";
export const series = seasonal
  ? MAMA_BATCH
  : trial
    ? trialDeck()
    : typeof MAMA_TEN !== "undefined" && MAMA_TEN
      ? wardrobe
      : undefined;
export const previousKey = "nian.cloak.brush-window.v1";
export const key = seasonal
  ? localKeyFor("nian.cloak.studio.v1")
  : trial
    ? previousKey
    : series
      ? "nian.cloak.v1"
      : "nian.gallery.v1";

// Import a result only when the painting, dyed item AND scoring target
// agree. Leave the old store intact for rollback and for archived swatches.
export function openBatch(
  batch: Order[],
  store: Store,
  previous: () => string,
) {
  const old = trialDeck();
  const archive: SeasonRound["archive"] = [];
  const saved: Recipe[] = [];
  const best: Record<string, Recipe> = {};
  function migrate(r: Recipe, collected: boolean) {
    const work = old.find((w) => w.id === r.id)!;
    const { name, color } = work.parts[r.part];
    const same = batch.find(
      (w) =>
        w.title === work.title &&
        w.parts[0].name === name &&
        w.parts[0].color === color,
    );
    if (same) {
      const current = { ...r, id: same.id, part: 0 };
      if (collected) saved.push(current);
      else best[same.id] = current;
    } else if (collected) archive.push({ ...r, title: work.title, name });
  }
  let raw = "";
  try {
    raw = previous();
  } catch {
    /* Private storage. */
  }
  if (raw) {
    // Let the original game revalidate the earlier targets and recipes.
    const data = new Game({ read: () => raw, write: () => {} }, old);
    for (const r of data.saved) migrate(r, true);
    for (const r of Object.values(data.best)) migrate(r, false);
  }
  const game = new SeasonRound(
    {
      read: () => store.read() || JSON.stringify({ saved, best }),
      write: (data) => store.write(data),
    },
    batch,
  );
  game.archive = archive;
  return game;
}

export function startGame(store: Store, previous: () => string): PlaySession {
  if (seasonal && edition) return new SeasonRound(store, MAMA_BATCH);
  return seasonal
    ? openBatch(MAMA_BATCH, store, previous)
    : new SingleDoseGame(store, series);
}
