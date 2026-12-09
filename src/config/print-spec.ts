/**
 * Спецификация печатного PDF. Заполняется по требованиям типографии.
 * Пока требований нет: A5, твёрдая обложка, вылеты 3 мм, добивка до 16 полос.
 */
export const PRINT_SPEC = {
  /** Обрезной формат блока, мм. A5 = 148 × 210. */
  trimWidthMm: 148,
  trimHeightMm: 210,
  /** Вылеты с каждой стороны, мм. */
  bleedMm: 3,
  /** Безопасное поле от линии реза до текста/важных элементов, мм. */
  safeMarginMm: 5,
  dpi: 300,
  /** Итоговое число полос блока (кратность и минимум диктует типография). */
  totalPages: 16,
  /** Кратность полос; если сюжет + служебные не делятся — добиваем. */
  pageMultiple: 4,
  /** Порядок служебных полос до/после сюжета. Добивка заполняет "filler". */
  frontMatter: ["title", "dedication"] as const,
  backMatter: ["heroes", "finale", "filler", "colophon"] as const,
  colorSpace: "RGB" as "RGB" | "CMYK", // конвертацию в CMYK обычно делает типография
  pdfStandard: "PDF/X-4" as const,
  cover: {
    kind: "hardcover" as const,
    /** Клапан/загиб твёрдой обложки на картон, мм. */
    wrapMm: 15,
    /** Толщина корешка, мм — уточнить у типографии (зависит от бумаги и полос). */
    spineMm: 6,
    /** Обложка отдельным файлом (развёртка: задняя + корешок + передняя). */
    separateFile: true,
  },
  /** Имена файлов в письме типографии. */
  fileNames: {
    block: "{orderId}_block.pdf",
    cover: "{orderId}_cover.pdf",
  },
} as const;

export type PrintSpec = typeof PRINT_SPEC;

/** Размер полосы с вылетами в пикселях при заданном dpi. */
export function pagePixels(spec: PrintSpec = PRINT_SPEC) {
  const mmToPx = (mm: number) => Math.round((mm / 25.4) * spec.dpi);
  return {
    width: mmToPx(spec.trimWidthMm + spec.bleedMm * 2),
    height: mmToPx(spec.trimHeightMm + spec.bleedMm * 2),
  };
}
