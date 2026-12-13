import type { LocalizedText } from "@/styles/types";

/**
 * Повод = вопросы покупателю + шаблон сюжета (подсказка для LLM).
 * Новый повод: добавить объект в OCCASIONS.
 */
export type OccasionQuestion = {
  id: string;
  label: LocalizedText;
  placeholder: LocalizedText;
  optional?: boolean;
};

export type Occasion = {
  id: string;
  name: LocalizedText;
  /** Сюжетный шаблон: 8 страниц — завязка, развитие, кульминация, тёплый финал. */
  plotTemplate: string;
  questions: OccasionQuestion[];
};

const Q = {
  howMet: {
    id: "howMet",
    label: { ru: "Как вы познакомились?", en: "How did you meet?", zh: "你们是怎么认识的？" },
    placeholder: {
      ru: "Например: в очереди за кофе на втором курсе",
      en: "E.g. in a coffee queue in our second year at uni",
      zh: "例如：大二时在咖啡店排队认识",
    },
  },
  loves: {
    id: "loves",
    label: { ru: "Что он(а) любит?", en: "What do they love?", zh: "TA喜欢什么？" },
    placeholder: {
      ru: "Хобби, еда, места, любимые фразы",
      en: "Hobbies, food, places, favourite sayings",
      zh: "爱好、美食、地点、口头禅",
    },
  },
  funny: {
    id: "funny",
    label: { ru: "Смешной случай", en: "A funny story", zh: "一件趣事" },
    placeholder: {
      ru: "Что вы вспоминаете и смеётесь до сих пор",
      en: "Something you still laugh about",
      zh: "至今想起来还会笑的事",
    },
    optional: true,
  },
  wish: {
    id: "wish",
    label: { ru: "Что хотите пожелать?", en: "What do you wish them?", zh: "你想送上什么祝福？" },
    placeholder: {
      ru: "Пара слов для финальной страницы",
      en: "A few words for the last page",
      zh: "写在最后一页的几句话",
    },
    optional: true,
  },
  kidHero: {
    id: "kidHero",
    label: { ru: "Кем ребёнок мечтает стать?", en: "What does the child dream of being?", zh: "孩子梦想成为什么？" },
    placeholder: {
      ru: "Космонавт, ветеринар, супергерой…",
      en: "Astronaut, vet, superhero…",
      zh: "宇航员、兽医、超级英雄……",
    },
  },
} satisfies Record<string, OccasionQuestion>;

export const OCCASIONS: Occasion[] = [
  {
    id: "birthday",
    name: { ru: "День рождения", en: "Birthday", zh: "生日" },
    plotTemplate:
      "An ordinary day turns into an adventure that leads to a surprise birthday celebration; the birthday person is the hero who saves the day; ends with friends and family together.",
    questions: [Q.loves, Q.funny, Q.wish],
  },
  {
    id: "anniversary",
    name: { ru: "Годовщина", en: "Anniversary", zh: "纪念日" },
    plotTemplate:
      "The couple's story from how they met through shared adventures and a funny mishap to a warm present-day moment together; romantic, light humour.",
    questions: [Q.howMet, Q.loves, Q.funny, Q.wish],
  },
  {
    id: "newyear",
    name: { ru: "Новый год", en: "New Year", zh: "新年" },
    plotTemplate:
      "A winter holiday quest: the heroes must rescue the New Year celebration before midnight; snow, lights, a cosy finale at the festive table.",
    questions: [Q.loves, Q.funny, Q.wish],
  },
  {
    id: "christmas",
    name: { ru: "Рождество", en: "Christmas", zh: "圣诞节" },
    plotTemplate:
      "A Christmas Eve adventure in a snowy town: the heroes prepare a heartfelt surprise, solve a small festive mishap together and finish with a warm celebration by the decorated tree.",
    questions: [Q.loves, Q.funny, Q.wish],
  },
  {
    id: "valentines",
    name: { ru: "14 февраля", en: "Valentine's Day", zh: "情人节" },
    plotTemplate:
      "A romantic comedy: one hero plans a perfect surprise, everything goes wrong in funny ways, and it still ends with a heartfelt moment.",
    questions: [Q.howMet, Q.loves, Q.funny],
  },
  {
    id: "feb23",
    name: { ru: "23 февраля", en: "Defender of the Fatherland Day", zh: "祖国保卫者日" },
    plotTemplate:
      "An action-adventure where the hero shows courage, skill and care for loved ones; a mission with humour, ending with recognition from family.",
    questions: [Q.loves, Q.funny, Q.wish],
  },
  {
    id: "march8",
    name: { ru: "8 Марта", en: "International Women's Day", zh: "三八妇女节" },
    plotTemplate:
      "A spring adventure celebrating the heroine: her talents save the day, the people around her prepare a surprise; warm, bright finale with flowers.",
    questions: [Q.loves, Q.funny, Q.wish],
  },
  {
    id: "kids",
    name: { ru: "Для ребёнка", en: "For a child", zh: "送给孩子" },
    plotTemplate:
      "A kind, safe adventure where the child becomes the hero of their dream, helps friends, overcomes a small fear and returns home proud.",
    questions: [Q.kidHero, Q.loves, Q.funny],
  },
  {
    id: "other",
    name: { ru: "Другое", en: "Other", zh: "其他" },
    plotTemplate:
      "A warm adventure built around the buyer's own story; follow their text closely.",
    questions: [Q.loves, Q.funny, Q.wish],
  },
];

export function getOccasion(id: string): Occasion {
  const o = OCCASIONS.find((x) => x.id === id);
  if (!o) throw new Error(`Unknown occasion: ${id}`);
  return o;
}
