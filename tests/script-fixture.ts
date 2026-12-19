import type { PreviewInput } from "../src/lib/generation/provider";
import { FakeComicScriptWriter } from "../src/lib/generation/fake-script-writer";
import { scriptWriterInputFromPreview, type ComicScriptWriterInput } from "../src/lib/generation/script-writer";

export function previewInput(overrides: Partial<PreviewInput> = {}): PreviewInput {
  return {
    title: "Наша история",
    styleId: "superhero",
    occasion: "anniversary",
    heroes: [{ name: "Джесика", role: "Главная героиня", appearance: "Розовые волосы и очки", photoKeys: ["private-photo-key"] }],
    story: { meeting: "в клубе", likes: "собак и горы", funny: "Буся прячется в рюкзаке" },
    scenes: [
      "Очередь за кофе, капучино летит на конспект",
      "Саша приносит новый конспект, переписанный от руки",
      "Первая поездка в горы",
      "Буся прячется в рюкзаке",
      "Гроза на перевале",
      "Сырники на костре",
      "Саша готовит сюрприз",
      "Годовщина: та же кофейня",
    ],
    dedication: { to: "Джесике", from: "Саши", text: "С любовью" },
    locale: "ru",
    productKind: "DIGITAL",
    ...overrides,
  };
}

export function writerInput(overrides: Partial<ComicScriptWriterInput> = {}): ComicScriptWriterInput {
  return { ...scriptWriterInputFromPreview(previewInput(), 20), ...overrides };
}

export async function fakeScript(input: PreviewInput = previewInput(), pageCount = 20) {
  const writer = new FakeComicScriptWriter();
  return (await writer.write(scriptWriterInputFromPreview(input, pageCount))).script;
}
