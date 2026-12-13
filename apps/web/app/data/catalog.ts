/**
 * Данные для статичных макетов этапа 1. После одобрения дизайна переедут в
 * packages/shared (источник — src/styles/* и src/occasions/* из этапа 0).
 */
export type OccasionItem = { id: string; name: string; hint: string };
export type StyleItem = { id: string; name: string; tagline: string; image: string; wizardImage: string };

export const OCCASIONS: OccasionItem[] = [
  { id: "birthday", name: "День рождения", hint: "Приключение, которое заканчивается праздником-сюрпризом" },
  { id: "anniversary", name: "Годовщина", hint: "Ваша история от знакомства до сегодняшнего дня" },
  { id: "newyear", name: "Новый год", hint: "Спасти праздник до полуночи" },
  { id: "christmas", name: "Рождество", hint: "Украсить ёлку и подготовить сюрприз до прихода гостей" },
  { id: "valentines", name: "14 февраля", hint: "Романтическая комедия, где всё идёт не по плану" },
  { id: "feb23", name: "23 февраля", hint: "Миссия, в которой герой выручает своих" },
  { id: "march8", name: "8 Марта", hint: "Весенняя история о героине и сюрпризе для неё" },
  { id: "kids", name: "Для ребёнка", hint: "Добрая сказка, где ребёнок становится тем, кем мечтает" },
  { id: "other", name: "Другой повод", hint: "Сюжет по вашему рассказу" },
];

export const STYLES: StyleItem[] = [
  { id: "manga", name: "Манга", tagline: "Чёрно-белая тушь, скринтон и выразительные эмоции", image: "style-manga", wizardImage: "stylecover-manga" },
  { id: "superhero", name: "Супергерои", tagline: "Яркий цвет, плотная тень и героические ракурсы", image: "style-superhero", wizardImage: "stylecover-superhero" },
  { id: "fairytale", name: "Детская сказка", tagline: "Мягкая акварель и тёплый свет, как в любимой книжке", image: "style-fairytale", wizardImage: "stylecover-fairytale" },
  { id: "webtoon", name: "Вебтун", tagline: "Цветная лента и мягкий свет, как в любимом сериале", image: "style-webtoon", wizardImage: "stylecover-webtoon" },
];

export const WIZARD_STEPS = [
  { id: "occasion", name: "Повод", path: "/create/occasion" },
  { id: "style", name: "Стиль", path: "/create/style" },
  { id: "heroes", name: "Герои", path: "/create/heroes" },
  { id: "story", name: "Сюжет", path: "/create/story" },
  { id: "preview", name: "Превью", path: "/preview" },
];
