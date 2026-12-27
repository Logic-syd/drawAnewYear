import { playBrowser } from "../browser.ts";
import { diary } from "../trial/diary.ts";
import { webFestival } from "./web.ts";
playBrowser({ festival: webFestival, notes: diary });
