// There are two separate live observations per image. Keep the two ledgers
// strictly separate, including their derived close-up jobs. Never choose the
// better answer or fall back from one series to the other.
import { roleFile } from "./roleJobs.mjs";
import { folder, records } from "./inputs.mjs";
import { zoomRecords } from "./zoom.mjs";
export function paths(repeat = false) {
  return repeat
    ? {
        roles: roleFile(true),
        initial: new URL("repeat/responses.json", folder),
        verification: new URL("repeat/checks.json", folder),
      }
    : { initial: records, verification: zoomRecords, roles: roleFile(false) };
}
