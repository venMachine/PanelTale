/**
 * Стиль комикса = один конфиг. Чтобы добавить стиль (сёдзё, сэйнэн, BD, нуар,
 * Silver Age, маньхуа), создайте файл рядом и добавьте его в registry.ts.
 */

export type LocalizedText = { ru: string; en: string; zh: string };

/** Ячейка раскладки в долях страницы (0..1), без учёта полей. */
export type LayoutSlot = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Соотношение сторон для генерации, из поддерживаемых моделью. */
  aspect: "1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "4:5" | "5:4" | "9:16" | "16:9" | "21:9";
};

export type PageLayout = {
  id: string;
  slots: LayoutSlot[];
};

export type BubbleShape =
  | "round" // классический овал (западный комикс, сказка)
  | "vertical-oval" // вытянутый по вертикали (манга, удобен для вертикального CJK)
  | "rounded-rect" // вебтун
  | "cloud" // мысли
  | "burst"; // крик

export type StyleConfig = {
  id: string;
  name: LocalizedText;
  tagline: LocalizedText;
  /** Добавляется к каждому промпту внутренней страницы. Без упоминаний текста. */
  promptPreset: string;
  /** Отдельные правила обложки; если не заданы, используется promptPreset. */
  coverPromptPreset?: string;
  /** Чего избегать. «Никакого текста» добавляется всегда отдельно. */
  negative: string;
  /** Подсказка для листа персонажа (ракурсы, нейтральный фон). */
  sheetPreset: string;
  readingDirection: "ltr" | "rtl" | "vertical";
  /** Webtoon — непрерывная лента; для печати режется на страницы. */
  pageMode: "pages" | "scroll";
  layouts: PageLayout[];
  coverAspect: LayoutSlot["aspect"];
  bubbles: {
    speech: BubbleShape;
    thought: BubbleShape;
    shout: BubbleShape;
    stroke: string;
    fill: string;
    strokeWidth: number;
    /** Есть ли «хвост» у пузыря. */
    tail: boolean;
  };
  fonts: {
    /** Ключи из src/lib/fonts.ts; кириллица и CJK обязательны. */
    dialogue: string;
    caption: string;
    sfx: string;
  };
  gutter: number; // зазор между кадрами в мм (печать)
  panelBorder: { width: number; color: string; radius: number };
  pageBackground: string;
  /** Цвет полей/фона превью-карточки в визарде. */
  accent: string;
};
