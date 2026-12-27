import { readFileSync } from "node:fs";
import { transpileModule } from "typescript";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../apps/web/app/pages/admin.vue", import.meta.url), "utf8");

function loadMoneyFormatter() {
  const declaration = source.match(/function formatMoney\([\s\S]*?\n\}/)?.[0];
  expect(declaration).toBeTruthy();
  const { outputText } = transpileModule(declaration!, {
    compilerOptions: { target: 99 },
  });
  return new Function(`${outputText}\nreturn formatMoney;`)() as (
    minor: number | null,
    currency: string | null,
  ) => string;
}

type TestOrder = { id: string; canResume?: boolean; [key: string]: unknown };
type TestRef<T> = { value: T };

type AdminHarness = {
  orders: TestRef<TestOrder[]>;
  selectedOrder: TestRef<TestOrder | null>;
  selectedId: TestRef<string | null>;
  loading: TestRef<boolean>;
  accessDenied: TestRef<boolean>;
  loadError: TestRef<string>;
  resumeMessage: TestRef<string>;
  resumeError: TestRef<string>;
  resuming: TestRef<boolean>;
  loadOrders: () => Promise<void>;
  selectOrder: (orderId: string) => void;
  resumeSelected: () => Promise<void>;
};

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function listResponse(id: string) {
  return new Response(JSON.stringify({ orders: [{ id }], total: 1, page: 1, pageSize: 50 }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function detailResponse(id: string) {
  return new Response(JSON.stringify({ order: { id, canResume: false } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function flushAsync() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

function createAdminHarness(authOverrides: Record<string, unknown> = {}) {
  const auth = {
    refreshMe: vi.fn(async () => ({ email: "admin@example.com", csrfToken: "csrf" })),
    apiFetch: vi.fn(async () => listResponse("default")),
    logout: vi.fn(async () => {}),
    ...authOverrides,
  };
  const navigate = vi.fn(async () => {});
  const script = source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)?.[1];
  expect(script).toBeTruthy();
  const { outputText } = transpileModule(script!, { compilerOptions: { target: 99 } });
  const evaluate = new Function(
    "useAuth",
    "navigateTo",
    "ref",
    "computed",
    "onMounted",
    "definePageMeta",
    "useHead",
    "useSeoMeta",
    "window",
    `${outputText}\nreturn { orders, selectedOrder, selectedId, loading, accessDenied, loadError, resumeMessage, resumeError, resuming, loadOrders, selectOrder, resumeSelected };`,
  );
  const harness = evaluate(
    () => auth,
    navigate,
    <T,>(value: T) => ({ value }),
    (getter: () => unknown) => ({ get value() { return getter(); } }),
    () => {},
    () => {},
    () => {},
    () => {},
    { confirm: () => true },
  ) as AdminHarness;
  return { ...harness, auth, navigate };
}

describe("admin UI", () => {
  it("renders an unpaid draft without price fields", () => {
    expect(loadMoneyFormatter()(null, null)).toBe("Нет данных");
  });
  it("loads operational data through authenticated admin endpoints", () => {
    expect(source).not.toContain("refreshMe");
    expect(source).toContain('apiFetch(`/api/admin/orders?${params}`)');
    expect(source).toContain('apiFetch(`/api/admin/orders/${orderId}`)');
    expect(source).toContain('navigateTo("/login?next=/admin")');
    expect(source).toContain('useSeoMeta({ robots: "noindex, nofollow" })');
    expect(source).toContain("accessDenied");
    expect(source).toContain("generationCostRub");
    expect(source).toContain("reviewCostRub");
    expect(source).toContain("totalCostRub");
    expect(source).toContain("statusLog");
    expect(source).not.toContain("storyText");
    expect(source).not.toContain("guestToken");
    expect(source).not.toContain(".raw");
  });

  it("requires an explicit confirmed click for resume and blocks duplicate submissions", () => {
    const mounted = source.match(/onMounted\(\(\) => \{([\s\S]*?)\n\}\);/)?.[1] ?? "";
    const resume = source.match(/async function resumeSelected\(\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(mounted).toContain("loadOrders");
    expect(mounted).not.toContain("resumeSelected");
    expect(mounted).not.toContain("/resume");
    expect(source).toContain('@click="resumeSelected"');
    expect(source).toContain(':disabled="resuming"');
    expect(resume).toContain("window.confirm");
    expect(resume).toContain('`/api/admin/orders/${orderId}/resume`');
    expect(resume).toContain('method: "POST"');
    expect(resume).toContain("resuming.value = true");
    expect(resume).toContain("resuming.value = false");
    expect(source).toContain("selectedOrder.canResume");
    expect(source).toContain("selectedOrder.generations");
    expect(source).toContain("selectedOrder.events");
  });

  it("keeps the latest list data when an older success resolves last", async () => {
    const first = deferred<Response>();
    const latest = deferred<Response>();
    const apiFetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(latest.promise);
    const page = createAdminHarness({ apiFetch });
    const firstLoad = page.loadOrders();
    await flushAsync();
    const latestLoad = page.loadOrders();
    await flushAsync();

    latest.resolve(listResponse("latest"));
    await latestLoad;
    first.resolve(listResponse("stale"));
    await firstLoad;

    expect(page.orders.value.map((order) => order.id)).toEqual(["latest"]);
    expect(page.loadError.value).toBe("");
    expect(page.loading.value).toBe(false);
  });

  it("does not navigate for a stale 401 response", async () => {
    const first = deferred<Response>();
    const latest = deferred<Response>();
    const apiFetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(latest.promise);
    const page = createAdminHarness({ apiFetch });
    const firstLoad = page.loadOrders();
    await flushAsync();
    const latestLoad = page.loadOrders();
    await flushAsync();

    latest.resolve(listResponse("latest"));
    await latestLoad;
    first.resolve(new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    await firstLoad;

    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.orders.value.map((order) => order.id)).toEqual(["latest"]);
    expect(page.loading.value).toBe(false);
  });

  it("does not deny access for a stale 403 response", async () => {
    const first = deferred<Response>();
    const latest = deferred<Response>();
    const apiFetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(latest.promise);
    const page = createAdminHarness({ apiFetch });
    const firstLoad = page.loadOrders();
    await flushAsync();
    const latestLoad = page.loadOrders();
    await flushAsync();

    latest.resolve(listResponse("latest"));
    await latestLoad;
    first.resolve(new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }));
    await firstLoad;

    expect(page.accessDenied.value).toBe(false);
    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.orders.value.map((order) => order.id)).toEqual(["latest"]);
  });

  it("does not publish a stale request failure", async () => {
    const first = deferred<Response>();
    const latest = deferred<Response>();
    const apiFetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(latest.promise);
    const page = createAdminHarness({ apiFetch });
    const firstLoad = page.loadOrders();
    await flushAsync();
    const latestLoad = page.loadOrders();
    await flushAsync();

    latest.resolve(listResponse("latest"));
    await latestLoad;
    first.reject(new Error("stale network failure"));
    await firstLoad;

    expect(page.loadError.value).toBe("");
    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.orders.value.map((order) => order.id)).toEqual(["latest"]);
  });

  it("does not finish loading while the latest request is still pending", async () => {
    const first = deferred<Response>();
    const latest = deferred<Response>();
    const apiFetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(latest.promise);
    const page = createAdminHarness({ apiFetch });
    const firstLoad = page.loadOrders();
    await flushAsync();
    const latestLoad = page.loadOrders();
    await flushAsync();

    first.resolve(listResponse("stale"));
    await firstLoad;
    expect(page.loading.value).toBe(true);
    expect(page.orders.value).toEqual([]);

    latest.resolve(listResponse("latest"));
    await latestLoad;
    expect(page.loading.value).toBe(false);
  });

  it("navigates to login only for the latest actual 401", async () => {
    const apiFetch = vi.fn(async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    const page = createAdminHarness({ apiFetch });

    await page.loadOrders();

    expect(page.navigate).toHaveBeenCalledWith("/login?next=/admin");
    expect(page.accessDenied.value).toBe(false);
    expect(page.loading.value).toBe(false);
  });

  it("shows access denied only for the latest actual 403", async () => {
    const apiFetch = vi.fn(async () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }));
    const page = createAdminHarness({ apiFetch });

    await page.loadOrders();

    expect(page.accessDenied.value).toBe(true);
    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.loading.value).toBe(false);
  });

  it("shows a load error without navigation for a network failure", async () => {
    const apiFetch = vi.fn(async () => { throw new Error("network down"); });
    const page = createAdminHarness({ apiFetch });

    await page.loadOrders();

    expect(page.loadError.value).toBe("network down");
    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.accessDenied.value).toBe(false);
    expect(page.loading.value).toBe(false);
  });

  it("uses the orders response when the legacy auth probe would return null", async () => {
    const refreshMe = vi.fn(async () => null);
    const apiFetch = vi.fn(async () => listResponse("authorized-by-orders"));
    const page = createAdminHarness({ refreshMe, apiFetch });

    await page.loadOrders();

    expect(refreshMe).not.toHaveBeenCalled();
    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.orders.value.map((order) => order.id)).toEqual(["authorized-by-orders"]);
    expect(page.loadError.value).toBe("");
  });

  it("shows a load error without navigation for a 500 with an unparseable body", async () => {
    const apiFetch = vi.fn(async () => new Response("not-json", { status: 500 }));
    const page = createAdminHarness({ apiFetch });

    await page.loadOrders();

    expect(page.loadError.value).toContain("HTTP 500");
    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.accessDenied.value).toBe(false);
  });

  it("suppresses a deferred resume success after another order is selected", async () => {
    const post = deferred<Response>();
    const apiFetch = vi.fn((path: string, options?: RequestInit) => {
      if (options?.method === "POST") return post.promise;
      if (path === "/api/admin/orders/new") return Promise.resolve(detailResponse("new"));
      return Promise.resolve(listResponse("new"));
    });
    const page = createAdminHarness({ apiFetch });
    page.selectedId.value = "old";
    page.selectedOrder.value = { id: "old", canResume: true };
    const resume = page.resumeSelected();
    await flushAsync();

    page.selectOrder("new");
    await flushAsync();
    post.resolve(new Response(JSON.stringify({ status: "queued", jobId: "old-job", auditRecorded: false }), { status: 200 }));
    await resume;
    await flushAsync();

    expect(apiFetch.mock.calls[0]?.[0]).toBe("/api/admin/orders/old/resume");
    expect(page.selectedId.value).toBe("new");
    expect(page.selectedOrder.value?.id).toBe("new");
    expect(page.resumeMessage.value).toBe("");
    expect(page.resumeError.value).toBe("");
  });

  it("suppresses a deferred resume error after another order is selected", async () => {
    const post = deferred<Response>();
    const apiFetch = vi.fn((path: string, options?: RequestInit) => {
      if (options?.method === "POST") return post.promise;
      if (path === "/api/admin/orders/new") return Promise.resolve(detailResponse("new"));
      return Promise.resolve(listResponse("new"));
    });
    const page = createAdminHarness({ apiFetch });
    page.selectedId.value = "old";
    page.selectedOrder.value = { id: "old", canResume: true };
    const resume = page.resumeSelected();
    await flushAsync();

    page.selectOrder("new");
    await flushAsync();
    post.resolve(new Response(JSON.stringify({ error: "old resume failed" }), { status: 500 }));
    await resume;
    await flushAsync();

    expect(page.selectedId.value).toBe("new");
    expect(page.selectedOrder.value?.id).toBe("new");
    expect(page.resumeMessage.value).toBe("");
    expect(page.resumeError.value).toBe("");
  });

  it("reports a queued resume whose audit record was not saved", async () => {
    const apiFetch = vi.fn((path: string, options?: RequestInit) => {
      if (options?.method === "POST") {
        return Promise.resolve(new Response(JSON.stringify({ status: "queued", jobId: "partial-job", auditRecorded: false }), { status: 200 }));
      }
      if (path === "/api/admin/orders/current") return Promise.resolve(detailResponse("current"));
      return Promise.resolve(listResponse("current"));
    });
    const page = createAdminHarness({ apiFetch });
    page.selectedId.value = "current";
    page.selectedOrder.value = { id: "current", canResume: true };

    await page.resumeSelected();

    expect(page.resumeMessage.value).toContain("partial-job");
    expect(page.resumeMessage.value).toContain("Запись аудита не сохранена");
    expect(page.resumeMessage.value).toContain("проверьте состояние заказа");
    expect(page.resumeError.value).toBe("");
  });
});
