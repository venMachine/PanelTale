import { describe, expect, it } from "vitest";
import { chooseCoverFont, buildCoverFrameSvg } from "../src/lib/generation/cover-typography";

describe("cover-typography", () => {
  it("детерминированно выбирает шрифт и масштабирует кегль под доступную полосу", () => {
    const shortTitle = chooseCoverFont(["КОСМОС"], { maxWidthPx: 704, maxHeightPx: 160 });
    expect(shortTitle).not.toBeNull();
    expect(shortTitle!.fontId).toBe("russo");
    expect(shortTitle!.fontSize).toBeGreaterThanOrEqual(14);
    expect(chooseCoverFont(["КОСМОС"], { maxWidthPx: 704, maxHeightPx: 160 })).toEqual(shortTitle);

    const narrow = chooseCoverFont(["ОЧЕНЬ ДЛИННОЕ НАЗВАНИЕ КОМИКСА"], { maxWidthPx: 300, maxHeightPx: 180 });
    expect(narrow).not.toBeNull();
    expect(narrow!.fontSize).toBeLessThan(100);
  });

  it("возвращает null, если текст не помещается в полосу над лицом даже на минимальном кегле", () => {
    expect(chooseCoverFont(["Маша: Сердце города"], { maxWidthPx: 704, maxHeightPx: 6 })).toBeNull();
  });

  it("строит двойную рамку, опуская стороны с критическими областями, и null при полном перекрытии", () => {
    const frame = buildCoverFrameSvg({
      width: 800,
      height: 1200,
      criticalAreas: [{ x: 0, y: 0, width: 1, height: 0.05 }],
    });
    expect(frame).not.toBeNull();
    expect(frame).toContain("#ff2f9e");
    expect(frame).toContain("#ffe45c");
    expect(buildCoverFrameSvg({
      width: 800,
      height: 1200,
      criticalAreas: [{ x: 0, y: 0, width: 1, height: 1 }],
    })).toBeNull();
  });
});
