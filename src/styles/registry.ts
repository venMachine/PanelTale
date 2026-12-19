import { fairytale } from "./fairytale";
import { manga } from "./manga";
import { superhero } from "./superhero";
import type { StyleConfig } from "./types";
import { webtoon } from "./webtoon";
import { isComicStyleId } from "../config/book";

/** Новый стиль: создать файл-конфиг и добавить сюда. Больше ничего менять не нужно. */
export const STYLES: StyleConfig[] = [manga, superhero, fairytale, webtoon];

export function getStyle(id: string): StyleConfig {
  const s = STYLES.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown style: ${id}`);
  return s;
}

export function isStyleId(id: string): boolean {
  return isComicStyleId(id) && STYLES.some((x) => x.id === id);
}
