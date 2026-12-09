import { LAYOUTS } from "./layouts";
import type { StyleConfig } from "./types";

export const superhero: StyleConfig = {
  id: "superhero",
  name: { ru: "Супергерои", en: "Superhero", zh: "美式超级英雄" },
  tagline: {
    ru: "Яркий цвет, плотная тень и героические ракурсы",
    en: "Bold colour, deep shadows, heroic angles",
    zh: "鲜艳色彩、浓重阴影与英雄视角",
  },
  promptPreset:
    "modern American superhero comic book panel, bold ink outlines, rich saturated flat colours with halftone dots, dramatic lighting and heroic low camera angles, dynamic poses, professional comic illustration",
  negative: "photorealism, anime eyes, 3D render, blurry, extra fingers, deformed face",
  sheetPreset:
    "comic book character model sheet, front, three-quarter and side views, full body and face close-up, plain light background, consistent costume derived from everyday clothes, bold ink and flat colour",
  readingDirection: "ltr",
  pageMode: "pages",
  layouts: [LAYOUTS.threeTiers, LAYOUTS.bigTopTwoBottom, LAYOUTS.grid4, LAYOUTS.twoRows],
  coverAspect: "2:3",
  bubbles: {
    speech: "round",
    thought: "cloud",
    shout: "burst",
    stroke: "#111111",
    fill: "#ffffff",
    strokeWidth: 2.5,
    tail: true,
  },
  fonts: { dialogue: "comic-dialogue", caption: "comic-caption", sfx: "sfx-impact" },
  gutter: 3,
  panelBorder: { width: 2.5, color: "#111111", radius: 0 },
  pageBackground: "#ffffff",
  accent: "#E2492F",
};
