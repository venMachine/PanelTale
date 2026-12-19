import type { ComicScript, ComicPage, PanelScript } from "./script";

export function comicScriptToMarkdown(script: ComicScript): string {
  const lines: string[] = [];

  lines.push(`# ${script.title}`);
  lines.push("");
  lines.push(`**Локаль:** ${script.locale}`);
  lines.push(`**Количество страниц:** ${script.pageCount}`);
  lines.push("");
  lines.push(`**Логлайн:** ${script.logline}`);
  lines.push("");

  lines.push("## Арка");
  lines.push("");
  lines.push(`- **Завязка:** ${script.arc.setup}`);
  lines.push(`- **Развитие:** ${script.arc.development}`);
  lines.push(`- **Кульминация:** ${script.arc.climax}`);
  lines.push(`- **Разрешение:** ${script.arc.resolution}`);
  lines.push("");

  lines.push("## Библия персонажей");
  lines.push("");
  for (const [key, character] of Object.entries(script.characterBible)) {
    lines.push(`### ${character.localizedName} (${key})`);
    lines.push("");
    lines.push(`- **Тип:** ${character.kind}`);
    lines.push(`- **Возраст:** ${character.age ?? "—"}`);
    lines.push(`- **Внешность:** ${character.appearance}`);
    if (character.hair) lines.push(`- **Волосы:** ${character.hair}`);
    if (character.clothing) lines.push(`- **Одежда:** ${character.clothing}`);
    if (character.speechStyle) lines.push(`- **Стиль речи:** ${character.speechStyle}`);
    lines.push(`- **Референс:** ${character.reference}`);
    lines.push(`- **Базовый костюм:** ${character.baseCostume}`);
    lines.push(`- **Цвета костюма:** ${character.costumeColors}`);
    lines.push(`- **Эмблема:** ${character.emblem}`);
    if (character.species) lines.push(`- **Вид:** ${character.species}`);
    if (character.size) lines.push(`- **Размер:** ${character.size}`);
    if (character.coat) lines.push(`- **Шерсть:** ${character.coat}`);
    lines.push(`- **Отличительные черты:** ${character.distinctiveFeatures}`);
    lines.push("");
  }

  lines.push("## Обложка");
  lines.push("");
  lines.push(`**Визуал:** ${script.cover.visual}`);
  lines.push(`**План:** ${script.cover.shot}`);
  lines.push(`**Композиция:** ${script.cover.composition}`);
  lines.push("");
  for (const panel of script.cover.panels) {
    lines.push(formatPanel(panel));
  }

  for (const page of script.pages) {
    lines.push(formatPage(page));
  }

  return lines.join("\n");
}

function formatPage(page: ComicPage): string {
  const lines: string[] = [];

  lines.push(`## Страница ${page.pageNumber}`);
  lines.push("");
  lines.push(`**ID:** ${page.pageId}`);
  lines.push(`**Сцены-источники:** ${page.sourceSceneIndexes.join(", ")}`);
  lines.push(`**Локация:** ${page.location}`);
  lines.push(`**Цель:** ${page.goal}`);
  lines.push(`**Конфликт:** ${page.conflict}`);
  lines.push(`**Действие:** ${page.action}`);
  lines.push(`**Итог:** ${page.outcome}`);
  lines.push(`**Narrative beat:** ${page.narrativeBeat}`);
  lines.push(`**Предыдущая страница:** ${page.previousPageId ?? "—"}`);
  lines.push(`**Следующая страница:** ${page.nextPageId ?? "—"}`);
  lines.push(`**Финальная:** ${page.resolution ? "да" : "нет"}`);
  if (page.appearanceEvent) {
    lines.push(`**Событие появления:** ${page.appearanceEvent}`);
  }
  lines.push("");

  for (const panel of page.panels) {
    lines.push(formatPanel(panel));
  }

  return lines.join("\n");
}

function formatPanel(panel: PanelScript): string {
  const lines: string[] = [];

  lines.push(`### Панель ${panel.panelNumber} (${panel.panelId})`);
  lines.push("");
  lines.push(`**Тип:** ${panel.type}`);
  if (panel.speaker) {
    lines.push(`**Говорящий:** ${panel.speaker}`);
  }
  if (panel.text) {
    lines.push(`**Текст:** ${panel.text}`);
  }
  if (panel.type === "silent") {
    lines.push("*(без текста)*");
  }
  lines.push(`**Визуал:** ${panel.visual}`);
  lines.push(`**План:** ${panel.shot}`);
  lines.push(`**Композиция:** ${panel.composition}`);
  lines.push(`**Действие:** ${panel.action}`);
  lines.push(`**Эмоция:** ${panel.emotion}`);
  lines.push(`**Регион:** x=${panel.region.x} y=${panel.region.y} w=${panel.region.width} h=${panel.region.height}`);
  lines.push(panel.safeZone
    ? `**Безопасная зона:** x=${panel.safeZone.x} y=${panel.safeZone.y} w=${panel.safeZone.width} h=${panel.safeZone.height}`
    : "**Безопасная зона:** —");
  if (panel.tailTarget) {
    lines.push(`**Хвост таргета:** x=${panel.tailTarget.x} y=${panel.tailTarget.y}`);
  }
  if (panel.criticalAreas.length > 0) {
    lines.push("**Критические зоны:**");
    for (const area of panel.criticalAreas) {
      lines.push(`  - x=${area.x} y=${area.y} w=${area.width} h=${area.height}`);
    }
  }
  lines.push(`**Связь:** ← ${panel.continuity.previousPanelId ?? "начало"} | → ${panel.continuity.nextPanelId ?? "конец"}`);
  lines.push("");

  return lines.join("\n");
}
