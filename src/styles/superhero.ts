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
    "American superhero comic (супергеройка), FULL-COLOR modern American superhero comic art. Bold ink outlines, rich saturated colors with halftone dots, dramatic heroic lighting, low camera angles, dynamic action poses, strong foreshortening and impactful sound effects. Preserve the reference likeness and costume identity. Do not render as manga, Korean webtoon, watercolor picture book or monochrome art.",
  coverPromptPreset:
    "American superhero comic (супергеройка), FULL-COLOR superhero comic book cover. Dramatic heroic low-angle composition, powerful silhouettes, dynamic poses, strong foreshortening, bold ink outlines, saturated colors, halftone texture and atmospheric dramatic lighting. Not manga, webtoon, watercolor or monochrome.",
  negative:
    "monochrome, black-and-white manga, Korean webtoon rendering, watercolor picture book, photorealism, anime eyes, 3D render, blurry, extra fingers, deformed face",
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
