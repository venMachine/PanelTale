<script setup lang="ts">
import type { TransitionProps } from "vue";

const route = useRoute();
let motion: (typeof import("gsap"))["gsap"] | null = null;
let routeTimeline: gsap.core.Timeline | null = null;
let routeActive = false;
let routeHookDone: (() => void) | null = null;
let forward = true;

function stepIndex(path: string) {
  const match = path.match(/\/(occasion|style|heroes|story|preview)\/?$/);
  const step = match?.[1];
  return step ? ["occasion", "style", "heroes", "story", "preview"].indexOf(step) : -1;
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function transitionElements() {
  return {
    overlay: document.querySelector<HTMLElement>(".route-transition"),
    ink: document.querySelector<HTMLElement>(".route-transition__ink"),
    paper: document.querySelector<HTMLElement>(".route-transition__paper"),
    book: document.querySelector<HTMLElement>(".route-transition__book"),
  };
}

function finishRouteHook() {
  const done = routeHookDone;
  routeHookDone = null;
  done?.();
}

function resetTransition() {
  routeTimeline?.kill();
  routeTimeline = null;
  routeActive = false;
  const { overlay, ink, paper, book } = transitionElements();
  if (motion) {
    const main = document.querySelector<HTMLElement>(".wizard__main");
    if (main) motion.set(main, { clearProps: "all" });
  }
  if (motion && overlay && ink && paper) {
    motion.set(overlay, { visibility: "hidden", pointerEvents: "none" });
    motion.set([ink, paper], { clearProps: "transform,opacity" });
    motion.set([ink, paper], { xPercent: 110, scaleX: 1 });
    if (book) motion.set(book, { clearProps: "transform,opacity" });
  }
  finishRouteHook();
}

const pageTransition: TransitionProps = {
  css: false,
  mode: "out-in",
  onBeforeEnter(el) {
    if (!routeActive || !motion) return;
    const main = (el as HTMLElement).querySelector<HTMLElement>(".wizard__main");
    if (main) motion.set(main, { opacity: 0, y: forward ? 18 : -18 });
  },
  async onLeave(el, done) {
    const fromStep = Number((el as HTMLElement).dataset.step ?? -1);
    const toStep = stepIndex(route.path);
    if (fromStep < 0 || toStep < 0 || reducedMotion()) {
      done();
      return;
    }

    motion ||= (await import("gsap")).gsap;
    const { overlay, ink, paper, book } = transitionElements();
    if (!overlay || !ink || !paper) {
      done();
      return;
    }

    routeTimeline?.kill();
    routeActive = true;
    forward = toStep >= fromStep;
    const mobile = window.matchMedia("(max-width: 760px)").matches;
    const main = (el as HTMLElement).querySelector<HTMLElement>(".wizard__main");
    const direction = forward ? 1 : -1;
    const duration = mobile ? 0.2 : 0.36;

    motion.set(overlay, { visibility: "visible", pointerEvents: "auto" });
    motion.set(ink, { xPercent: direction * 112, scaleX: direction });
    motion.set(paper, { xPercent: direction * 108, scaleX: direction });
    if (book) motion.set(book, { opacity: 0, scale: 0.72, rotation: -4 });
    routeHookDone = done;
    routeTimeline = motion.timeline({ onComplete: finishRouteHook });
    routeTimeline
      .to(main, { opacity: 0.25, scale: 0.988, duration, ease: "power2.in" }, 0)
      .to(ink, { xPercent: 0, duration, ease: "power2.inOut" }, 0)
      .to(paper, { xPercent: 0, duration: duration + 0.07, ease: "power3.inOut" }, mobile ? 0.01 : 0.04);
    if (book) routeTimeline.to(book, { opacity: 1, scale: 1, rotation: 0, duration: mobile ? 0.2 : 0.34, ease: "power3.out" }, 0.08);
  },
  async onEnter(el, done) {
    if (!routeActive || !motion || reducedMotion()) {
      resetTransition();
      done();
      return;
    }

    const { overlay, ink, paper, book } = transitionElements();
    const main = (el as HTMLElement).querySelector<HTMLElement>(".wizard__main");
    if (!overlay || !ink || !paper || !book || !main) {
      resetTransition();
      done();
      return;
    }

    routeHookDone = done;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const mobile = window.matchMedia("(max-width: 760px)").matches;
    const direction = forward ? 1 : -1;
    const duration = mobile ? 0.28 : 0.56;
    routeTimeline = motion.timeline({
      onComplete: resetTransition,
    });
    routeTimeline
      .to(book, { scale: 1.38, opacity: 0, duration: mobile ? 0.24 : 0.44, ease: "power2.in" }, 0)
      .to(main, { opacity: 1, y: 0, duration: mobile ? 0.2 : 0.42, ease: "power2.out" }, 0.05)
      .to(paper, { xPercent: direction * -110, duration, ease: "power3.inOut" }, 0)
      .to(ink, { xPercent: direction * -114, duration: duration + 0.06, ease: "power3.inOut" }, mobile ? 0 : 0.06);
  },
};

onMounted(() => {
  document.addEventListener("visibilitychange", resetTransition);
  window.addEventListener("focus", resetTransition);
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", resetTransition);
  window.removeEventListener("focus", resetTransition);
  routeTimeline?.kill();
});
</script>

<template>
  <NuxtLayout>
    <NuxtPage :transition="pageTransition" />
    <WizardRouteTransition />
  </NuxtLayout>
</template>
