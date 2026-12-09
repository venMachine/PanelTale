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
    "Japanese manga panel, black and white ink line art, screentone shading, dynamic speed lines where action happens, expressive large eyes kept true to the reference likeness, clean professional manga illustration",
  negative: "color, photorealism, 3D render, blurry, extra fingers, deformed face",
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
