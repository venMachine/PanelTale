import fs from "node:fs/promises";
import path from "node:path";
import { annotateSafeZones, runVlmQa, buildVlmPanelContext } from "../../src/lib/flow2/vlm-qa";
import type { PanelScript } from "../../src/lib/generation/script";
import { requirePaidLiveRun } from "./live-guard";

const panels: PanelScript[] = [
  { panelId: "p1-1", region: { x: 0, y: 0, width: 1, height: 0.25 }, safeZone: { x: 0.03, y: 0.03, width: 0.44, height: 0.11 }, type: "narration", speaker: null, shot: "wide establishing shot", visual: "Ночной музей, витраж с пустой нишей, Ника и бронзовый кот Мартин" },
  { panelId: "p1-2", region: { x: 0, y: 0.25, width: 0.48, height: 0.29 }, safeZone: { x: 0.03, y: 0.28, width: 0.25, height: 0.11 }, type: "dialogue", speaker: "Ника", shot: "medium shot, three-quarter view", visual: "Ника указывает на золотые искры на полу, лицо к зрителю" },
  { panelId: "p1-3", region: { x: 0.48, y: 0.25, width: 0.52, height: 0.29 }, safeZone: { x: 0.74, y: 0.28, width: 0.23, height: 0.11 }, type: "dialogue", speaker: "Мартин", shot: "medium dynamic action shot", visual: "Бронзовый кот Мартин прыгает по перилам лестницы, морда к зрителю" },
  { panelId: "p1-4", region: { x: 0, y: 0.54, width: 0.48, height: 0.24 }, safeZone: { x: 0.03, y: 0.69, width: 0.42, height: 0.075 }, type: "narration", speaker: null, shot: "medium close-up action", visual: "Ника держит светящуюся золотую звезду в ладонях" },
  { panelId: "p1-5", region: { x: 0.48, y: 0.54, width: 0.52, height: 0.24 }, safeZone: { x: 0.51, y: 0.565, width: 0.25, height: 0.105 }, type: "dialogue", speaker: "Ника", shot: "medium close-up emotional reaction, three-quarter view", visual: "Ника обнимает кота Мартына, лицо повёрнуто к зрителю в три четверти, глаза и улыбка видны" },
  { panelId: "p1-6", region: { x: 0, y: 0.78, width: 1, height: 0.22 }, safeZone: { x: 0.03, y: 0.81, width: 0.45, height: 0.10 }, type: "narration", speaker: null, shot: "extreme wide cinematic finale", visual: "Рассвет, звезда вернулась в витраж, Ника и кот на подоконнике" },
] as PanelScript[];

async function main() {
  requirePaidLiveRun();

  const dir = path.join(process.cwd(), ".data", "storage", "test-fresh");
  const raw = await fs.readFile(path.join(dir, "raw.png"));
  const page = await fs.readFile(path.join(dir, "page.png"));
  const ctx = buildVlmPanelContext(panels, "Page 1/1, style=fantasy, test=test-museum-star");
  const annotated = await annotateSafeZones(raw, panels);
  await fs.writeFile(path.join(dir, "annotated.png"), annotated);
  const qaOpts = { enabled: true, orderId: "test-museum-star", revision: 1, pageNumber: 1 };
  const stageA = await runVlmQa(annotated, "A", ctx, qaOpts);
  const stageB = await runVlmQa(page, "B", ctx, qaOpts);
  console.log("VLM_JSON=" + JSON.stringify({ stageA, stageB }));
}

main().catch((e) => { console.error("VLM_FAILED", e); process.exit(1); });
