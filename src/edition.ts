// A new public test uses its own local progress, calendar and receipts.
// Builds without a separate edition keep their original storage keys.
declare const PLAYTEST_EDITION: string;
export const edition =
  typeof PLAYTEST_EDITION === "undefined" ? "" : PLAYTEST_EDITION;
export function localKeyFor(key: string) {
  return edition ? key + "." + edition : key;
}
