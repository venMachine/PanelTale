import type { PageLayout } from "./types";

/** Общие раскладки. Координаты в долях области под кадры (без полей). */
export const LAYOUTS = {
  splash: { id: "splash", slots: [{ x: 0, y: 0, w: 1, h: 1, aspect: "2:3" }] },
  twoRows: {
    id: "twoRows",
    slots: [
      { x: 0, y: 0, w: 1, h: 0.5, aspect: "4:3" },
      { x: 0, y: 0.5, w: 1, h: 0.5, aspect: "4:3" },
    ],
  },
  threeTiers: {
    id: "threeTiers",
    slots: [
      { x: 0, y: 0, w: 1, h: 0.33, aspect: "21:9" },
      { x: 0, y: 0.33, w: 0.5, h: 0.34, aspect: "3:4" },
      { x: 0.5, y: 0.33, w: 0.5, h: 0.34, aspect: "3:4" },
      { x: 0, y: 0.67, w: 1, h: 0.33, aspect: "21:9" },
    ],
  },
  grid4: {
    id: "grid4",
    slots: [
      { x: 0, y: 0, w: 0.5, h: 0.5, aspect: "3:4" },
      { x: 0.5, y: 0, w: 0.5, h: 0.5, aspect: "3:4" },
      { x: 0, y: 0.5, w: 0.5, h: 0.5, aspect: "3:4" },
      { x: 0.5, y: 0.5, w: 0.5, h: 0.5, aspect: "3:4" },
    ],
  },
  bigTopTwoBottom: {
    id: "bigTopTwoBottom",
    slots: [
      { x: 0, y: 0, w: 1, h: 0.6, aspect: "4:3" },
      { x: 0, y: 0.6, w: 0.5, h: 0.4, aspect: "1:1" },
      { x: 0.5, y: 0.6, w: 0.5, h: 0.4, aspect: "1:1" },
    ],
  },
  /** Манга: высокий кадр сбоку + столбец мелких. */
  mangaTallSide: {
    id: "mangaTallSide",
    slots: [
      { x: 0.45, y: 0, w: 0.55, h: 1, aspect: "9:16" },
      { x: 0, y: 0, w: 0.45, h: 0.5, aspect: "3:4" },
      { x: 0, y: 0.5, w: 0.45, h: 0.5, aspect: "3:4" },
    ],
  },
  /** Вебтун: вертикальная лента из 3 широких кадров на «страницу». */
  webtoonStrip: {
    id: "webtoonStrip",
    slots: [
      { x: 0, y: 0, w: 1, h: 0.32, aspect: "4:3" },
      { x: 0, y: 0.34, w: 1, h: 0.32, aspect: "4:3" },
      { x: 0, y: 0.68, w: 1, h: 0.32, aspect: "4:3" },
    ],
  },
} satisfies Record<string, PageLayout>;
