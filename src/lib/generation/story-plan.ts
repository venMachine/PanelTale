import type { CharacterDesign, ComicPage, ComicScript } from "./script";

export type { CharacterDesign } from "./script";

export type StoryPagePlan = ComicPage;
export type StoryPlan = {
  title: string;
  locale: string;
  characterBible: Record<string, CharacterDesign>;
  pages: StoryPagePlan[];
};

export function storyPlanFromScript(script: ComicScript): StoryPlan {
  return {
    title: script.title,
    locale: script.locale,
    characterBible: script.characterBible,
    pages: script.pages,
  };
}
