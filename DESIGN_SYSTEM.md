# PanelTale — Design System

> Документ описывает текущий визуальный стиль главной страницы PanelTale и результаты браузерного аудита.
> Только фиксация состояния, без предложений по редизайну.

**Дата аудита:** 2026-12-21
**Источники:** `apps/web/app/assets/css/{tokens,base,fonts}.css`, `apps/web/app/pages/index.vue`, `apps/web/app/layouts/default.vue`, `apps/web/app/components/landing/*.vue`, `apps/web/app/components/{SiteHeader,SiteFooter,UiButton,UiFrame,AppPicture,AppIcon}.vue`, `apps/web/nuxt.config.ts`

---

## 1. Палитра

| Токен | Значение | Роль |
|-------|----------|------|
| `--ink` | `#1c1b2e` | Основной тёмный: фоны hero/final, текст, бордеры, тени |
| `--paper` | `#f3eadb` | Основной светлый фон страниц, текст на тёмном |
| `--paper-deep` | `#e7dac3` | Углублённый бумажный: фоны панелей, hover кнопок |
| `--paper-on-ink` | `rgb(243 234 219 / 0.72)` | Приглушённый текст на тёмном (footer) |
| `--field` | `#fffdf8` | Чистое поле: фоны карточек UiFrame, панелей комикса |
| `--vermilion` | `#e2492f` | Акцент: иконки, бейджи, верхняя линия главной карточки цен |
| `--halftone` | `#3358a6` | Вторичный акцент: ссылки, фокус, номера шагов |
| `--ink-soft` | `#4a4860` | Приглушённый текст: lead-параграфы, подписи |

**Кнопки:**
- Primary: `#e85336`, hover `#f05e41` (отдельный цвет, не через токен vermilion)
- Primary shadow: `4px 4px 0 var(--ink)` — «печатная» тень
- Primary active: `translate(4px, 4px)` + shadow убирается — эффект вдавливания

**Градиенты и паттерны:**
- `--halftone-dots`: `radial-gradient(rgb(51 88 166 / 0.18) 1px, transparent 1.4px) 0 0 / 6px 6px` — точечный паттерн (определён, но не используется на главной)

---

## 2. Типографика

### Семья шрифтов

| Роль | Семейство | Fallback | Источник |
|------|-----------|----------|----------|
| Display (заголовки) | `Tenor Sans` | `Noto Sans SC`, sans-serif | Google Fonts (nuxt.config.ts) |
| Text (основной) | `Onest` | `Noto Sans SC`, sans-serif | Google Fonts (nuxt.config.ts) |
| Logo | `Unbounded` | sans-serif | Google Fonts (nuxt.config.ts) |

**Примечание:** в `tokens.css` определены `--font-display: "Dela Gothic One"` и `--font-text: "Golos Text Variable"`, но на главной они переопределены через scoped-стили `index.vue` (строки 27–28) на Tenor Sans / Onest. Токены из `tokens.css` фактически не применяются на главной.

**Fallback-шрифты** (`fonts.css`):
- `Golos Fallback` → `Arial`, `size-adjust: 101%`, `ascent-override: 92%`, `descent-override: 24%`
- `Dela Fallback` → `Arial Black`/`Arial`, `size-adjust: 96%`, `ascent-override: 98%`, `descent-override: 22%`

### Размеры и роли

| Переменная | Значение (clamp) | Применение |
|------------|-----------------|------------|
| `--fs-display` | `clamp(2.5rem, 1.2rem + 4.4vw, 4.5rem)` | Не используется на главной |
| `--fs-h1` | `clamp(2.125rem, 1.4rem + 2.4vw, 3.25rem)` | Переопределён на главной: `clamp(2.5rem, 4vw, 3.5rem)` |
| `--fs-h2` | `clamp(1.625rem, 1.3rem + 1vw, 2.125rem)` | Переопределён: `clamp(2rem, 3.2vw, 3rem)` |
| `--fs-h3` | `clamp(1.25rem, 1.15rem + 0.3vw, 1.375rem)` | Переопределён: `clamp(1.25rem, 1.6vw, 1.5rem)` |
| `--fs-body` | `clamp(1rem, 0.97rem + 0.12vw, 1.0625rem)` | Основной текст |
| `--fs-small` | `0.875rem` | Подписи, навигация, footer |

**Переопределения в компонентах** (не через токены):
- Hero title: `clamp(3rem, 4vw, 3.5rem)` desktop, `clamp(2.375rem, 9.75vw, 2.625rem)` mobile (`LandingHero.vue:133,321`)
- Cinematic book name: `clamp(4.5rem, 8vw, 8rem)` desktop, `clamp(2.75rem, 11vw, 4.5rem)` mobile (`LandingStyles.vue:288,408`)
- Offer price: `clamp(4rem, 7vw, 6.5rem)` desktop, `clamp(3.75rem, 18vw, 5rem)` mobile (`LandingPrices.vue:138,169`)
- Offer h3: `clamp(1.5rem, 2.2vw, 2rem)` (`LandingPrices.vue:135`)

### Параметры текста

| Элемент | Line-height | Letter-spacing |
|---------|------------|----------------|
| H1 | 1.08 | `-0.035em` (главная), `-0.01em` (base) |
| H2 | 1.15 | `-0.035em` |
| H3 | 1.25 | `-0.02em` |
| Body | 1.55 | normal |
| Lead | 1.65–1.7 | normal |
| Cinematic book name | 0.98 | `-0.055em` |
| Logo | 1 | `0.035em` |
| Button | 1 | normal |

**text-wrap: balance** — применяется ко всем заголовкам (`base.css:30`).

---

## 3. Сетка и отступы

### Токены расстояний

| Токен | Значение |
|-------|----------|
| `--s1` | 4px |
| `--s2` | 8px |
| `--s3` | 12px |
| `--s4` | 16px |
| `--s5` | 24px |
| `--s6` | 32px |
| `--s7` | 48px |
| `--s8` | 72px |
| `--s9` | 112px |

### Контейнер и секции

- **Контейнер:** `max-width: calc(1200px + 2 * var(--pad-x))`, `padding-inline: var(--pad-x)` (`base.css:127–131`)
- **`--pad-x`:** `clamp(16px, 4vw, 24px)` — адаптивный горизонтальный отступ
- **`--section-gap`:** `clamp(72px, 9vw, 112px)` — вертикальный отступ между секциями (`padding-block: var(--section-gap) 0`)
- **`--gutter`:** 12px (определён, не используется на главной)

### Адаптивная сетка секций

| Секция | Desktop (≥1024px) | Tablet (768–1023px) | Mobile (<768px) |
|--------|-------------------|---------------------|-----------------|
| Occasions (tickets) | 4 колонки | 4 колонки | 2 колонки |
| Styles (shelf, не-cinematic) | 4 колонки | 2 колонки (≤900px) | 1 колонка |
| How (desktop) | 260px + 1fr (≤1199px: 220px + 1fr) | — | список (скрыт) |
| Examples | 4fr + 8fr | 1fr (≤1100px) | 1fr |
| Prices | 7fr + 5fr | 7fr + 5fr | 1fr |
| Faq | 4fr + 8fr | 1fr (≤900px) | 1fr |
| Section-head | `minmax(0,1fr) + minmax(280px,410px)` | — | 1fr |

---

## 4. UI-компоненты

### Кнопки (UiButton / `.btn`)

| Свойство | Значение |
|----------|----------|
| Min-height | 56px (≤640px: 52px, mobile on-ink: 44px) |
| Padding | `0 28px` |
| Border | `2px solid var(--ink)` (на главной переопределён: `1px solid var(--ink)`) |
| Border-radius | `var(--radius)` = 2px |
| Font | 700 1.1875rem/1 (secondary/on-ink: 600 1.0625rem) |
| Transition | transform 80ms, box-shadow 80ms, background 120ms |

**Варианты:**
- `--primary`: фон `#e85336`, shadow `4px 4px 0 ink`, hover `#f05e41`, hover transform `translate(-2px,-2px)` + shadow `6px 6px 0 ink`
- `--secondary`: прозрачный, hover `var(--paper-deep)`
- `--on-ink`: прозрачный, цвет `var(--paper)`, border-color `var(--paper)`, hover `rgb(243 234 219 / 0.08)`

### UiFrame (карточки)

| Тон | Фон |
|-----|-----|
| `paper` | `var(--paper)` |
| `field` | `var(--field)` |
| `deep` | `var(--paper-deep)` |
| `ink` | `var(--ink)`, текст `var(--paper)` |

- Border: `var(--frame)` (на главной `1px solid var(--ink)`)
- Radius: `var(--radius)` = 2px
- Padding: `var(--s5)` = 24px (`flush`: 0)
- Selected: `outline: 3px solid var(--halftone)`, `outline-offset: -1px`

### Инпуты

На главной странице инпуты (text input, textarea, select) **отсутствуют**. Общие стили инпутов в проекте не определены — только `::placeholder` в `base.css:52–55`.

### Фокус

- `:focus-visible`: `outline: 3px solid var(--halftone)`, `outline-offset: 3px`
- На тёмных фонах (hero, header--ink): `outline-color: #e85336`

---

## 5. Изображения и кадрирование

### Общие правила

- `base.css`: `img { max-width: 100%; display: block; height: auto }` — базовое поведение
- Все ключевые изображения используют `object-fit: cover` с явным `object-position`

### Картинки по секциям

| Секция | Изображение | object-fit | object-position | Контейнер |
|--------|------------|------------|-----------------|-----------|
| Hero (desktop) | `hero-*.avif/webp` | cover | 50% 50% | `min-height: 100svh`, absolute inset |
| Hero (tablet 768–1023px) | `hero-m-*.avif/webp` | **contain** | 50% 100% | `flex: 1 0 min(54svh, 560px)` |
| Hero (mobile) | `hero-m-*.avif/webp` | cover | 50% 100% | `flex: 1 0 260px`, `min-height: 260px` |
| Styles cinematic (desktop) | `style-{id}-640.avif` | **contain** | manga: 50% 50%, superhero: **50% 0%**, fairytale: **50% 65%**, webtoon: 50% 50% | `inset: 0 0 0 42%` (manga/webtoon/fairytale), `inset: 0 42% 0 0` (superhero) |
| Styles cinematic (mobile) |同上 | **contain** | **50% 34%** (все) | `inset: 0` |
| Styles shelf (не-cinematic) |同上 | cover | — | `aspect-ratio: 2/3` (desktop), `4/5` (≤640px), `1/1` (первый на mobile) |
| How reader | `how-step-*.avif` | cover | 50% 50% | `aspect-ratio: 16/9` |
| Examples panels | `style-{id}-640.avif`, `story-*-detail.webp`, `story-*-reaction.webp` | cover | wide: 50% 42%, detail: 50% 50%, reaction: 50% 30% | Фикс. высота: 230px/320px desktop, 240px/280px mobile |
| Prices | `price-print.webp`, `price-digital.avif` | cover | **62% 50%** | `aspect-ratio: 16/9` |
| Final (desktop) | `hero-*.avif` | cover | **75% 50%** | absolute inset |
| Final (mobile) |同上 | cover | 75% 50% | `aspect-ratio: 4/3` |

### AppPicture

Компонент `AppPicture.vue` генерирует `<picture>` с источниками AVIF/WebP и fallback WebP. Принимает `name`, `widths[]`, `width`, `height`, `sizes`, `alt`, `eager`. Файлы лежат в `/public/img/` по паттерну `{name}-{width}.{ext}`.

---



## 8. Примечания

- **Cinematic scroll:** секция Styles использует GSAP ScrollTrigger + Lenis (только desktop) для scroll-driven анимации. Высота секции: `320vh` desktop, `300vh` mobile. Sticky-контейнер `styles__sticky` занимает `100svh`. Работает корректно на всех проверенных viewport'ах.
- **Nuxt page transitions:** элементы `.route-transition__*` (ink, paper, world, grain) присутствуют в DOM. Исправлено: добавлен `overflow: hidden` на `.route-transition__world`, изменён `inset: -2%` на `inset: 0` на `.route-transition__ink`/`.route-transition__paper`.
- **Lazy loading:** изображения вне viewport (how-step-2/3/4, story-detail/reaction, price-*) имеют `naturalWidth: 0` в момент аудита — это нормально для `loading="lazy"`.
- **Анимации:** все анимации отключаются при `prefers-reduced-motion: reduce` (`base.css:151–158`, `LandingHero.vue:195–201`).
- **Финальная проверка (2026-12-21):** все 5 viewport'а проверены, горизонтальный overflow устранён (scrollWidth ≤ innerWidth), cinematic superhero mobile показывает центральную часть изображения. Сборка `npm run build` прошла успешно (36.3s, без ошибок).
- **Cinematic contain (2026-12-21):** `.is-cinematic .book__cover :deep(img)` изменён с `object-fit: cover` на `object-fit: contain`, убран `transform: scale(1.045)` с transition. Все 4 слайда (manga, superhero, fairytale, webtoon) показываются целиком без обрезки на desktop 1910×930, 1440×900, tablet 1024×768, 768×1024, phone 390×844, 360×800. Пустые области заполняются scene-bg.
