import { describe, expect, it } from "vitest";
import { buildFlow2StoryPrompt } from "../src/lib/flow2/prompts";

describe("flow2 story panel range", () => {
  it("requests five to six panels per story page", () => {
    const prompt = buildFlow2StoryPrompt({
      occasion: "birthday",
      styleId: "superhero",
      pageCount: 20,
      locale: "ru",
      heroes: [{ name: "Джесика", role: "Главная героиня", description: "Розовые волосы" }],
      wishes: "",
    });

    expect(prompt).toContain('"panels": [ 5..6 panel objects');
    expect(prompt).toContain("Each page has 5..6 panels");
    expect(prompt).not.toContain("Each page has 2..8 panels");
  });
});
