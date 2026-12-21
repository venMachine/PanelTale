import { LAYOUTS } from "./layouts";
import type { StyleConfig } from "./types";

export const manga: StyleConfig = {
  id: "manga",
  name: { ru: "Манга", en: "Manga", zh: "日式漫画" },
  tagline: {
    ru: "Чёрно-белая тушь, скринтон и выразительные эмоции",
    en: "Black ink, screentone and big emotions",
    zh: "黑白墨线、网点与丰富表情",
  },
  promptPreset:
    "Japanese manga (манга), authentic Japanese black-and-white comic art. INTERIOR PAGES ARE STRICTLY BLACK AND WHITE: black ink, white paper and neutral gray screentones only. Fine ink linework, cross-hatching, solid high-contrast blacks, dynamic manga panel composition, expressive manga anatomy, dramatic speed lines and sound effects. NO color anywhere on interior pages, no colored hair or eyes, no colored lighting, no neon, no watercolor and no full-color comic rendering.",
  coverPromptPreset:
    "Japanese manga (манга), manga cover artwork drawn primarily in black ink, white paper and gray screentones. Allow only one limited accent color, such as red, on a small focal detail or effect; keep most of the cover monochrome. Dynamic manga composition and expressive ink linework, not a full-color superhero or webtoon illustration.",
  negative:
    "full-color interior pages, colored hair, colored lighting, neon palette, superhero comic rendering, photorealism, color photo, 3D render, blurry, extra fingers, deformed face",
  sheetPreset:
    "manga character reference sheet, front view, three-quarter view and side profile, full body and close-up face, neutral white background, consistent outfit, black ink with screentone",
  // Для русскоязычного покупателя по умолчанию слева направо; при желании стиль
  // «manga-rtl» можно добавить отдельным конфигом.
  readingDirection: "ltr",
  pageMode: "pages",
  layouts: [LAYOUTS.mangaTallSide, LAYOUTS.threeTiers, LAYOUTS.bigTopTwoBottom, LAYOUTS.grid4],
  coverAspect: "2:3",
  bubbles: {
    speech: "vertical-oval",
    thought: "cloud",
    shout: "burst",
    stroke: "#111111",
    fill: "#ffffff",
    strokeWidth: 2,
    tail: true,
  },
  fonts: { dialogue: "comic-dialogue", caption: "comic-caption", sfx: "sfx-brush" },
  gutter: 3,
  panelBorder: { width: 2, color: "#111111", radius: 0 },
  pageBackground: "#ffffff",
  accent: "#1C1B2E",
};
