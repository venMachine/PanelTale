import type { Ref } from "vue";

type Gsap = typeof import("gsap")["gsap"];
type RevealSetup = (gsap: Gsap, root: HTMLElement) => void | (() => void);

export const useGsapReveal = (root: Ref<HTMLElement | null>, setup: RevealSetup) => {
  let cleanup: (() => void) | undefined;
  let cancelled = false;

  onMounted(async () => {
    if (!root.value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [{ gsap }, { ScrollTrigger }] = await Promise.all([
      import("gsap"),
      import("gsap/ScrollTrigger"),
    ]);
    if (cancelled || !root.value) return;
    gsap.registerPlugin(ScrollTrigger);
    const rootElement = root.value;
    const setupCleanup = gsap.context(() => setup(gsap, rootElement), rootElement);
    ScrollTrigger.refresh();
    document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => {});
    const onLoad = () => ScrollTrigger.refresh();
    window.addEventListener("load", onLoad);
    cleanup = () => {
      window.removeEventListener("load", onLoad);
      setupCleanup.revert();
    };
  });

  onBeforeUnmount(() => {
    cancelled = true;
    cleanup?.();
  });
};
