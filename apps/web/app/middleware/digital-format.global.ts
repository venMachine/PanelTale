export default defineNuxtRouteMiddleware((to) => {
  if (!/^\/(en|zh)(\/|$)/.test(to.path) || to.query.f !== "print") return;
  return navigateTo(
    {
      path: to.path,
      query: { ...to.query, f: "digital" },
      hash: to.hash,
    },
    { replace: true },
  );
});
