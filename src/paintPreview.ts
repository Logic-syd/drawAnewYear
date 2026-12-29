import { playBrowser } from "./browser.ts";

// Use the normal tutorial and game, without sharing links to a different
// edition or recording these experiments in the testers' diary.
playBrowser({ festival: () => undefined, notes: () => undefined });
