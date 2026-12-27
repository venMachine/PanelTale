<script setup lang="ts">
const props = defineProps<{ title: string; pages: string[] }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const root = ref<HTMLElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const currentPage = ref(0);
let previousActiveElement: HTMLElement | null = null;
let previousBodyOverflow = "";

function goToPage(index: number) {
  currentPage.value = Math.max(0, Math.min(index, props.pages.length - 1));
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    emit("close");
    return;
  }
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    goToPage(currentPage.value - 1);
    return;
  }
  if (event.key === "ArrowRight") {
    event.preventDefault();
    goToPage(currentPage.value + 1);
    return;
  }
  if (event.key !== "Tab") return;
  const controls = Array.from(root.value?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

onMounted(() => {
  previousActiveElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  document.addEventListener("keydown", onKeydown);
  closeButton.value?.focus();
  const nextPage = props.pages[1];
  if (nextPage) new Image().src = nextPage;
});

onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeydown);
  document.body.style.overflow = previousBodyOverflow;
  previousActiveElement?.focus();
});
</script>

<template>
  <Teleport to="body">
    <div ref="root" class="demo-reader" role="dialog" aria-modal="true" aria-labelledby="demo-reader-title" @click.self="emit('close')">
      <div class="demo-reader__window">
        <header class="demo-reader__header">
          <div>
            <span class="demo-reader__eyebrow">{{ t("examples.title") }}</span>
            <h2 id="demo-reader-title">{{ title }}</h2>
          </div>
          <button ref="closeButton" class="demo-reader__close" type="button" :aria-label="t('examples.reader.close')" @click="emit('close')">
            <AppIcon name="close" :size="24" />
          </button>
        </header>

        <main class="demo-reader__stage" @click.self="emit('close')">
          <img
            :key="pages[currentPage]"
            class="demo-reader__page"
            :src="pages[currentPage]"
            width="1600"
            height="2263"
            loading="eager"
            decoding="async"
            :alt="t('examples.reader.pageAlt', { name: title, current: currentPage + 1 })"
          />
        </main>

        <footer class="demo-reader__footer">
          <button type="button" :disabled="currentPage === 0" :aria-label="t('examples.reader.previous')" @click="goToPage(currentPage - 1)">
            <AppIcon name="arrow-left" :size="22" />
            <span>{{ t("examples.reader.previous") }}</span>
          </button>
          <p aria-live="polite">{{ t("examples.reader.page", { current: currentPage + 1, total: pages.length }) }}</p>
          <button type="button" :disabled="currentPage === pages.length - 1" :aria-label="t('examples.reader.next')" @click="goToPage(currentPage + 1)">
            <span>{{ t("examples.reader.next") }}</span>
            <AppIcon name="arrow-right" :size="22" />
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.demo-reader { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: var(--s4); background: rgb(24 25 22 / 0.96); color: var(--paper); }
.demo-reader__window { width: min(100%, 1040px); height: calc(100dvh - var(--s4) * 2); display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: var(--s3); }
.demo-reader__header { display: flex; align-items: center; justify-content: space-between; gap: var(--s4); }
.demo-reader__eyebrow { color: var(--acid); font-size: 0.75rem; letter-spacing: 0.14em; text-transform: uppercase; }
.demo-reader__header h2 { margin-top: var(--s1); font-size: clamp(1.35rem, 3vw, 2rem); }
.demo-reader__close { flex: none; width: 48px; height: 48px; display: grid; place-items: center; border: 1px solid rgb(243 240 232 / 0.4); background: transparent; color: inherit; cursor: pointer; }
.demo-reader__close:hover { border-color: var(--acid); color: var(--acid); }
.demo-reader__stage { min-height: 0; display: grid; place-items: center; overflow: hidden; }
.demo-reader__page { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.demo-reader__footer { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: var(--s3); }
.demo-reader__footer button { min-height: 48px; display: inline-flex; align-items: center; gap: var(--s2); justify-self: start; border: 0; background: transparent; color: inherit; font-weight: 600; cursor: pointer; }
.demo-reader__footer button:last-child { justify-self: end; }
.demo-reader__footer button:hover:not(:disabled) { color: var(--acid); }
.demo-reader__footer button:disabled { opacity: 0.3; cursor: default; }
.demo-reader__footer p { margin: 0; color: var(--paper-on-ink); font-size: 0.875rem; white-space: nowrap; }
@media (max-width: 600px) {
  .demo-reader { padding: var(--s3); }
  .demo-reader__window { height: calc(100dvh - var(--s3) * 2); }
  .demo-reader__footer button span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .demo-reader__footer button { width: 48px; justify-content: center; border: 1px solid rgb(243 240 232 / 0.3); }
  .demo-reader__footer button:last-child { justify-self: end; }
}
</style>
