import { LAYOUTS } from "./layouts";
import type { StyleConfig } from "./types";

export const webtoon: StyleConfig = {
  id: "webtoon",
  name: { ru: "Вебтун", en: "Webtoon", zh: "条漫" },
  tagline: {
    ru: "Цветная лента, мягкий свет, как в любимом сериале",
    en: "Full-colour vertical story with soft, cinematic light",
    zh: "全彩竖版条漫，柔和电影感光线",
  },
  promptPreset:
    "Korean webtoon panel, clean digital line art, soft cel shading with gentle gradients, pastel cinematic lighting, attractive modern character design that keeps the reference likeness, romance drama atmosphere",
  negative: "photorealism, rough sketch, heavy halftone, 3D render, extra fingers, deformed face",
  sheetPreset:
    "webtoon character design sheet, front, three-quarter and side views, full body and face close-up, plain soft gradient background, clean digital colour",
  readingDirection: "vertical",
  pageMode: "scroll",
  layouts: [LAYOUTS.webtoonStrip],
  coverAspect: "2:3",
  bubbles: {
    speech: "rounded-rect",
    thought: "cloud",
    shout: "burst",
    stroke: "#2b2b2b",
    fill: "#ffffff",
    strokeWidth: 1.5,
    tail: false,
  },
  fonts: { dialogue: "comic-dialogue", caption: "comic-caption", sfx: "sfx-impact" },
  gutter: 8,
  panelBorder: { width: 0, color: "transparent", radius: 0 },
  pageBackground: "#ffffff",
  accent: "#E2492F",
};
