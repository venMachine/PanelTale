import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { typesetPageBuffer } from "../src/lib/generation/typesetting";
import { detectFaces } from "../src/lib/flow2/face-detection";
import { annotateSafeZones, runVlmQa, buildVlmPanelContext } from "../src/lib/flow2/vlm-qa";
import type { PanelScript } from "../src/lib/generation/script";

const panels: PanelScript[] = [
  { pageNumber: 1, panelId: "p1-1", panelNumber: 1, region: { x: 0, y: 0, width: 1, height: 0.25 }, safeZone: { x: 0.03, y: 0.03, width: 0.44, height: 0.11 }, type: "narration", speaker: null, shot: "wide establishing shot", visual: "Ночной музей, витраж с пустой нишей, Ника и бронзовый кот Мартин", text: "В полночь из музейного витража пропала звезда. До рассвета оставался один час.", tailTarget: null, criticalAreas: [] },
  { pageNumber: 1, panelId: "p1-2", panelNumber: 2, region: { x: 0, y: 0.25, width: 0.48, height: 0.29 }, safeZone: { x: 0.03, y: 0.28, width: 0.25, height: 0.11 }, type: "dialogue", speaker: "Ника", shot: "medium shot, three-quarter view", visual: "Ника указывает на золотые искры на полу, лицо к зрителю", text: "Мартин, след ведёт на старую лестницу!", tailTarget: { x: 0.32, y: 0.41 }, criticalAreas: [] },
  { pageNumber: 1, panelId: "p1-3", panelNumber: 3, region: { x: 0.48, y: 0.25, width: 0.52, height: 0.29 }, safeZone: { x: 0.75, y: 0.26, width: 0.24, height: 0.08 }, type: "dialogue", speaker: "Мартин", shot: "medium dynamic action shot", visual: "Бронзовый кот Мартин прыгает по перилам лестницы, морда к зрителю", text: "Тогда не стой — за мной!", tailTarget: { x: 0.70, y: 0.35 }, criticalAreas: [{ x: 0.55, y: 0.265, width: 0.21, height: 0.13 }] },
  { pageNumber: 1, panelId: "p1-4", panelNumber: 4, region: { x: 0, y: 0.54, width: 0.48, height: 0.24 }, safeZone: { x: 0.03, y: 0.69, width: 0.42, height: 0.075 }, type: "narration", speaker: null, shot: "medium close-up action", visual: "Ника держит светящуюся золотую звезду в ладонях", text: "Звезда билась в её ладонях, как маленький тёплый зверёк.", tailTarget: null, criticalAreas: [] },
  { pageNumber: 1, panelId: "p1-5", panelNumber: 5, region: { x: 0.48, y: 0.54, width: 0.52, height: 0.24 }, safeZone: { x: 0.51, y: 0.565, width: 0.25, height: 0.105 }, type: "dialogue", speaker: "Ника", shot: "medium close-up emotional reaction, three-quarter view", visual: "Ника обнимает кота Мартына, лицо повёрнуто к зрителю в три четверти, глаза и улыбка видны", text: "Теперь ты не потеряешься. Мы вернём тебя домой!", tailTarget: { x: 0.79, y: 0.63 }, criticalAreas: [] },
  { pageNumber: 1, panelId: "p1-6", panelNumber: 6, region: { x: 0, y: 0.78, width: 1, height: 0.22 }, safeZone: { x: 0.03, y: 0.81, width: 0.45, height: 0.10 }, type: "narration", speaker: null, shot: "extreme wide cinematic finale", visual: "Рассвет, звезда вернулась в витраж, Ника и кот на подоконнике", text: "И с тех пор каждое утро в музее начиналось с маленького чуда.", tailTarget: null, criticalAreas: [] },
] as PanelScript[];

async function main() {
  const dir = path.join(process.cwd(), ".data", "storage", "test-fresh");
  const raw = await fs.readFile(path.join(dir, "raw.png"));
  const faces = await detectFaces(raw);
  console.log("FACES=" + JSON.stringify(faces));
  const strictAreasByPanel: Record<string, Array<{ x: number; y: number; width: number; height: number }>> = {};
  for (const panel of panels) {
    const inPanel = faces.filter((f) => {
      const cx = f.x + f.width / 2, cy = f.y + f.height / 2;
      return cx >= panel.region.x && cx <= panel.region.x + panel.region.width && cy >= panel.region.y && cy <= panel.region.y + panel.region.height;
    });
    if (inPanel.length) strictAreasByPanel[panel.panelId] = inPanel;
  }
  const warnings: string[] = [];
  const page = await typesetPageBuffer(raw, panels, { locale: "ru", strictAreasByPanel, warnings });
  await fs.writeFile(path.join(dir, "page-v2.png"), page);
  const meta = await sharp(raw).metadata();
  await sharp(page).extract({ left: Math.round(meta.width! * 0.48), top: Math.round(meta.height! * 0.25), width: Math.round(meta.width! * 0.52), height: Math.round(meta.height! * 0.29) }).toFile(path.join(dir, "crop-3-v2.png"));
  const ctx = buildVlmPanelContext(panels, "Page 1/1, style=fantasy, test=test-museum-star");
  const stageB = await runVlmQa(page, "B", ctx, { enabled: true, orderId: "test-museum-star", revision: 1, pageNumber: 1 });
  console.log("VLM_B=" + JSON.stringify({ stageB, warnings }));
}

main().catch((e) => { console.error("FAILED", e); process.exit(1); });
