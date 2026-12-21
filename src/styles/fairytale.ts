import { LAYOUTS } from "./layouts";
import type { StyleConfig } from "./types";

export const fairytale: StyleConfig = {
  id: "fairytale",
  name: { ru: "Детская сказка", en: "Watercolour tale", zh: "水彩童话" },
  tagline: {
    ru: "Мягкая акварель, тёплый свет, как в любимой книжке",
    en: "Soft watercolour and warm light, like a favourite picture book",
    zh: "柔和水彩与温暖光线，像心爱的绘本",
  },
  promptPreset:
    "Children's picture book fairy tale (сказка), FULL-COLOR children's picture book illustration. Soft watercolour washes on textured paper, gentle pencil outlines, warm cosy light, friendly rounded shapes, whimsical fairy-tale atmosphere and expressive appealing characters. Use a harmonious gentle color palette on every page. Do not render as black-and-white manga, superhero comic or Korean webtoon.",
  coverPromptPreset:
    "Children's picture book fairy tale (сказка), FULL-COLOR picture book cover. Soft watercolour and pencil on textured paper, warm inviting light, a clear magical focal scene, friendly whimsical shapes and a harmonious rich but gentle palette. Not monochrome, not manga, not a superhero or webtoon cover.",
  negative:
    "black-and-white pages, monochrome, manga screentones, superhero comic rendering, Korean webtoon rendering, photorealism, harsh shadows, scary, violent, 3D render, extra fingers, deformed face",
  sheetPreset:
    "storybook character turnaround, front, three-quarter and side views, full body and face close-up, plain warm paper background, watercolour and pencil",
  readingDirection: "ltr",
  pageMode: "pages",
  layouts: [LAYOUTS.splash, LAYOUTS.twoRows, LAYOUTS.bigTopTwoBottom],
  coverAspect: "2:3",
  bubbles: {
    speech: "round",
    thought: "cloud",
    shout: "round",
    stroke: "#5b4636",
    fill: "#fffaf0",
    strokeWidth: 1.5,
    tail: true,
  },
  fonts: { dialogue: "storybook", caption: "storybook", sfx: "storybook" },
  gutter: 5,
  panelBorder: { width: 0, color: "transparent", radius: 6 },
  pageBackground: "#fbf6ec",
  accent: "#3358A6",
};
