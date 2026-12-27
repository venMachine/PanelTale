<script setup lang="ts">
definePageMeta({ layout: false });
useHead({ title: "Админка | PanelTale" });
useSeoMeta({ robots: "noindex, nofollow" });

type Revision = {
  revision: number;
  status: string;
  lastSuccessPage: number;
  errorReason: string | null;
  errorRequestId?: string | null;
  lockedUntil?: string | null;
  modelId?: string;
  createdAt?: string;
  updatedAt?: string;
};
type Payment = {
  id?: string;
  provider: string;
  externalId?: string;
  status: string;
  amountMinor: number;
  currency: string;
  email?: string | null;
  paidAt: string | null;
  createdAt?: string;
};
type OrderRow = {
  id: string;
  title: string | null;
  status: string;
  locale: string;
  occasion: string;
  styleId: string;
  productKind: string;
  pageCount: number;
  priceMinor: number | null;
  currency: string | null;
  customerEmail: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
  generationCostRub: string;
  revision: Revision | null;
  payment: Payment | null;
};
type Generation = {
  id: string;
  kind: string;
  targetId: string | null;
  model: string;
  status: string;
  attempts: number;
  costRub: string;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
};
type AdminEvent = {
  id: string;
  revision: number | null;
  eventType: string;
  modelId: string | null;
  reason: string | null;
  pageNumber: number | null;
  safeText: string;
  deliveryStatus: string;
  createdAt: string;
};
type StatusLog = { id: string; status: string; note: string | null; actor: string; createdAt: string };
type OrderDetail = Omit<OrderRow, "payment"> & {
  dialogLocale: string;
  canResume: boolean;
  reviewCostRub: string;
  totalCostRub: string;
  payments: Payment[];
  generations: Generation[];
  revisions: Revision[];
  events: AdminEvent[];
  statusLog: StatusLog[];
};

const { apiFetch, logout } = useAuth();
const orders = ref<OrderRow[]>([]);
const selectedOrder = ref<OrderDetail | null>(null);
const selectedId = ref<string | null>(null);
const loading = ref(true);
const detailLoading = ref(false);
const accessDenied = ref(false);
const loadError = ref("");
const detailError = ref("");
const status = ref("");
const query = ref("");
const page = ref(1);
const pageSize = ref(50);
const total = ref(0);
const resuming = ref(false);
const resumeMessage = ref("");
const resumeError = ref("");
let listRequest = 0;
let detailRequest = 0;

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const statuses = ["DRAFT", "PREVIEW_READY", "PAYMENT_PENDING", "PAID", "GENERATING", "READY", "CANCELLED", "REFUNDED"];

function statusLabel(value: string) {
  const labels: Record<string, string> = {
    DRAFT: "Черновик",
    PREVIEW_READY: "Превью готово",
    PAYMENT_PENDING: "Ждёт оплаты",
    PAID: "Оплачен",
    GENERATING: "Генерация",
    READY: "Готов",
    CANCELLED: "Отменён",
    REFUNDED: "Возврат",
  };
  return labels[value] ?? value;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Нет данных";
  return new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

function formatMoney(minor: number | null, currency: string | null) {
  if (minor === null || !currency) return "Нет данных";
  return new Intl.NumberFormat("ru-RU", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);
}

function formatCost(value: string) {
  return `${Number(value).toLocaleString("ru-RU", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ₽`;
}

async function responseError(res: Response, fallback: string) {
  const body = await res.json().catch(() => null) as { error?: string } | null;
  return body?.error || `${fallback} (HTTP ${res.status})`;
}

async function loadOrders() {
  const requestId = ++listRequest;
  loading.value = true;
  loadError.value = "";
  accessDenied.value = false;
  const params = new URLSearchParams({ page: String(page.value) });
  if (status.value) params.set("status", status.value);
  if (query.value.trim()) params.set("q", query.value.trim());
  try {
    const res = await apiFetch(`/api/admin/orders?${params}`);
    if (requestId !== listRequest) return;
    if (res.status === 401) {
      await navigateTo("/login?next=/admin");
      return;
    }
    if (res.status === 403) {
      accessDenied.value = true;
      return;
    }
    if (!res.ok) throw new Error(await responseError(res, "Не удалось загрузить заказы"));
    const data = await res.json() as { orders: OrderRow[]; total: number; page: number; pageSize: number };
    if (requestId !== listRequest) return;
    orders.value = data.orders;
    total.value = data.total;
    page.value = data.page;
    pageSize.value = data.pageSize;
  } catch (error) {
    if (requestId === listRequest) loadError.value = error instanceof Error ? error.message : "Не удалось загрузить заказы";
  } finally {
    if (requestId === listRequest) loading.value = false;
  }
}

async function loadOrder(orderId: string) {
  const requestId = ++detailRequest;
  detailLoading.value = true;
  detailError.value = "";
  try {
    const res = await apiFetch(`/api/admin/orders/${orderId}`);
    if (!res.ok) throw new Error(await responseError(res, "Не удалось загрузить заказ"));
    const data = await res.json() as { order: OrderDetail };
    if (requestId === detailRequest) selectedOrder.value = data.order;
  } catch (error) {
    if (requestId === detailRequest) detailError.value = error instanceof Error ? error.message : "Не удалось загрузить заказ";
  } finally {
    if (requestId === detailRequest) detailLoading.value = false;
  }
}

function selectOrder(orderId: string) {
  selectedId.value = orderId;
  selectedOrder.value = null;
  resumeMessage.value = "";
  resumeError.value = "";
  void loadOrder(orderId);
}

function applyFilters() {
  page.value = 1;
  void loadOrders();
}

function changePage(next: number) {
  if (next < 1 || next > totalPages.value || next === page.value) return;
  page.value = next;
  void loadOrders();
}

async function resumeSelected() {
  const order = selectedOrder.value;
  const orderId = selectedId.value;
  if (!order?.canResume || !orderId || resuming.value) return;
  if (!window.confirm(`Возобновить генерацию заказа ${order.id}? Незавершённые страницы могут потребовать новых платных запросов.`)) return;
  resuming.value = true;
  resumeMessage.value = "";
  resumeError.value = "";
  try {
    const res = await apiFetch(`/api/admin/orders/${orderId}/resume`, { method: "POST", body: "{}" });
    const data = await res.json().catch(() => ({})) as { error?: string; status?: string; jobId?: string; auditRecorded?: boolean };
    if (selectedId.value !== orderId) {
      if (res.ok) await loadOrders();
      return;
    }
    if (!res.ok) throw new Error(data.error || `Не удалось возобновить генерацию (HTTP ${res.status})`);
    const queuedMessage = data.status === "already_queued"
      ? "Задание уже находится в очереди."
      : `Генерация поставлена в очередь${data.jobId ? `: ${data.jobId}` : ""}.`;
    resumeMessage.value = data.auditRecorded === false
      ? `${queuedMessage} Запись аудита не сохранена; перед повторным запуском проверьте состояние заказа.`
      : queuedMessage;
    await Promise.all([loadOrder(orderId), loadOrders()]);
  } catch (error) {
    if (selectedId.value === orderId) {
      resumeError.value = error instanceof Error ? error.message : "Не удалось возобновить генерацию";
    }
  } finally {
    resuming.value = false;
  }
}

async function signOut() {
  await logout();
  await navigateTo("/login");
}

onMounted(() => {
  void loadOrders();
});
</script>

<template>
  <div class="admin-page">
    <header class="admin-header">
      <NuxtLink to="/admin" class="admin-brand">
        <span class="admin-brand__mark">PT</span>
        <span><strong>PanelTale</strong><small>Операционный контур</small></span>
      </NuxtLink>
      <nav class="admin-nav" aria-label="Навигация администратора">
        <NuxtLink to="/account">Кабинет</NuxtLink>
        <button type="button" @click="signOut">Выйти</button>
      </nav>
    </header>

    <main class="admin-main">
      <section v-if="accessDenied" class="admin-denied" role="alert">
        <p class="admin-eyebrow">HTTP 403</p>
        <h1>Нет доступа</h1>
        <p>Эта учётная запись не входит в список администраторов. Обратитесь к владельцу конфигурации.</p>
      </section>

      <template v-else>
        <div class="admin-title">
          <div>
            <p class="admin-eyebrow">Заказы и генерация</p>
            <h1>Админка</h1>
            <p>Статусы, фактические расходы, ошибки и ручное восстановление.</p>
          </div>
          <div class="admin-total"><strong>{{ total }}</strong><span>заказов по фильтру</span></div>
        </div>

        <form class="admin-filters" @submit.prevent="applyFilters">
          <label class="admin-search">
            <span>ID заказа или email</span>
            <input v-model="query" type="search" maxlength="100" placeholder="Найти заказ">
          </label>
          <label>
            <span>Статус</span>
            <select v-model="status" @change="applyFilters">
              <option value="">Все статусы</option>
              <option v-for="item in statuses" :key="item" :value="item">{{ statusLabel(item) }}</option>
            </select>
          </label>
          <button class="admin-button admin-button--primary" type="submit" :disabled="loading">Найти</button>
        </form>

        <p v-if="loadError" class="admin-alert" role="alert">{{ loadError }}</p>
        <p v-if="resumeMessage" class="admin-alert admin-alert--success" role="status">{{ resumeMessage }}</p>
        <p v-if="resumeError" class="admin-alert" role="alert">{{ resumeError }}</p>

        <div class="admin-workspace">
          <section class="admin-panel admin-orders" aria-labelledby="orders-title">
            <div class="admin-panel__head">
              <h2 id="orders-title">Заказы</h2>
              <button type="button" class="admin-icon-button" aria-label="Обновить список" :disabled="loading" @click="loadOrders">↻</button>
            </div>
            <p v-if="loading && orders.length === 0" class="admin-empty">Загрузка…</p>
            <p v-else-if="orders.length === 0" class="admin-empty">Заказы не найдены.</p>
            <div v-else class="admin-order-list">
              <button
                v-for="order in orders"
                :key="order.id"
                type="button"
                class="admin-order"
                :class="{ 'admin-order--selected': selectedId === order.id }"
                @click="selectOrder(order.id)"
              >
                <span class="admin-order__top">
                  <strong>{{ order.title || "Без названия" }}</strong>
                  <span class="admin-status" :data-status="order.status">{{ statusLabel(order.status) }}</span>
                </span>
                <span class="admin-order__email">{{ order.customerEmail || "Гостевой заказ" }}</span>
                <span class="admin-order__meta">{{ order.pageCount }} стр. · {{ order.styleId }} · {{ formatMoney(order.priceMinor, order.currency) }}</span>
                <span class="admin-order__bottom"><code>{{ order.id }}</code><span>ИИ: {{ formatCost(order.generationCostRub) }}</span></span>
                <span v-if="order.revision?.errorReason" class="admin-order__error">{{ order.revision.errorReason }}</span>
              </button>
            </div>
            <div v-if="total > pageSize" class="admin-pagination">
              <button type="button" :disabled="page <= 1 || loading" @click="changePage(page - 1)">Назад</button>
              <span>{{ page }} / {{ totalPages }}</span>
              <button type="button" :disabled="page >= totalPages || loading" @click="changePage(page + 1)">Вперёд</button>
            </div>
          </section>

          <section class="admin-panel admin-detail" aria-labelledby="detail-title">
            <p v-if="detailLoading" class="admin-empty">Загрузка заказа…</p>
            <p v-else-if="detailError" class="admin-alert" role="alert">{{ detailError }}</p>
            <p v-else-if="!selectedOrder" class="admin-empty">Выберите заказ, чтобы увидеть детали.</p>
            <template v-else>
              <div class="admin-detail__head">
                <div>
                  <p class="admin-eyebrow">Заказ</p>
                  <h2 id="detail-title">{{ selectedOrder.title || "Без названия" }}</h2>
                  <code>{{ selectedOrder.id }}</code>
                </div>
                <span class="admin-status" :data-status="selectedOrder.status">{{ statusLabel(selectedOrder.status) }}</span>
              </div>

              <div v-if="selectedOrder.canResume" class="admin-resume">
                <div><strong>Генерация прервана</strong><p>Продолжить с первой неготовой страницы. Готовые страницы повторно не создаются.</p></div>
                <button type="button" class="admin-button admin-button--danger" :disabled="resuming" @click="resumeSelected">
                  {{ resuming ? "Запуск…" : "Возобновить" }}
                </button>
              </div>

              <dl class="admin-facts">
                <div><dt>Клиент</dt><dd>{{ selectedOrder.customerEmail || "Гостевой заказ" }}</dd></div>
                <div><dt>Продукт</dt><dd>{{ selectedOrder.productKind }} · {{ selectedOrder.pageCount }} стр.</dd></div>
                <div><dt>Стиль / повод</dt><dd>{{ selectedOrder.styleId }} / {{ selectedOrder.occasion }}</dd></div>
                <div><dt>Оплата</dt><dd>{{ formatMoney(selectedOrder.priceMinor, selectedOrder.currency) }}</dd></div>
                <div><dt>Создан</dt><dd>{{ formatDate(selectedOrder.createdAt) }}</dd></div>
                <div><dt>Обновлён</dt><dd>{{ formatDate(selectedOrder.updatedAt) }}</dd></div>
              </dl>

              <div class="admin-costs">
                <div><span>Генерация</span><strong>{{ formatCost(selectedOrder.generationCostRub) }}</strong></div>
                <div><span>Проверки</span><strong>{{ formatCost(selectedOrder.reviewCostRub) }}</strong></div>
                <div><span>Итого ИИ</span><strong>{{ formatCost(selectedOrder.totalCostRub) }}</strong></div>
              </div>

              <section v-if="selectedOrder.revision" class="admin-section">
                <h3>Текущая ревизия</h3>
                <p>r{{ selectedOrder.revision.revision }} · {{ selectedOrder.revision.status }} · готово страниц: {{ selectedOrder.revision.lastSuccessPage }}</p>
                <p v-if="selectedOrder.revision.errorReason" class="admin-inline-error">{{ selectedOrder.revision.errorReason }}</p>
              </section>

              <section class="admin-section">
                <h3>Платежи</h3>
                <p v-if="selectedOrder.payments.length === 0" class="admin-muted">Платежей нет.</p>
                <div v-for="payment in selectedOrder.payments" :key="payment.id || payment.externalId" class="admin-log-row">
                  <div><strong>{{ payment.provider }} · {{ payment.status }}</strong><small>{{ payment.externalId || "Без внешнего ID" }}</small></div>
                  <span>{{ formatMoney(payment.amountMinor, payment.currency) }}</span>
                </div>
              </section>

              <section class="admin-section">
                <h3>Генерации <span>{{ selectedOrder.generations.length }}</span></h3>
                <p v-if="selectedOrder.generations.length === 0" class="admin-muted">Записей нет.</p>
                <div v-for="generation in selectedOrder.generations" :key="generation.id" class="admin-log-row">
                  <div><strong>{{ generation.kind }} · {{ generation.status }}</strong><small>{{ generation.model }} · попыток: {{ generation.attempts }} · {{ formatDate(generation.createdAt) }}</small><small v-if="generation.error" class="admin-inline-error">{{ generation.error }}</small></div>
                  <span>{{ formatCost(generation.costRub) }}</span>
                </div>
              </section>

              <section class="admin-section">
                <h3>События <span>{{ selectedOrder.events.length }}</span></h3>
                <p v-if="selectedOrder.events.length === 0" class="admin-muted">Событий нет.</p>
                <div v-for="event in selectedOrder.events" :key="event.id" class="admin-event">
                  <div><strong>{{ event.eventType }}</strong><span class="admin-delivery">{{ event.deliveryStatus }}</span></div>
                  <p>{{ event.safeText }}</p>
                  <small>{{ formatDate(event.createdAt) }}<template v-if="event.pageNumber"> · страница {{ event.pageNumber }}</template></small>
                </div>
              </section>

              <section class="admin-section">
                <h3>История статусов</h3>
                <p v-if="selectedOrder.statusLog.length === 0" class="admin-muted">Записей нет.</p>
                <div v-for="entry in selectedOrder.statusLog" :key="entry.id" class="admin-event">
                  <div><strong>{{ statusLabel(entry.status) }}</strong><small>{{ entry.actor }}</small></div>
                  <p v-if="entry.note">{{ entry.note }}</p>
                  <small>{{ formatDate(entry.createdAt) }}</small>
                </div>
              </section>
            </template>
          </section>
        </div>
      </template>
    </main>
  </div>
</template>

<style scoped>
.admin-page { min-height: 100vh; color: #1d2433; background: #f3f5f8; font-family: Inter, Arial, sans-serif; }
.admin-header { min-height: 72px; padding: 12px clamp(18px, 4vw, 56px); display: flex; align-items: center; justify-content: space-between; gap: 20px; color: white; background: #172033; }
.admin-brand { display: flex; align-items: center; gap: 12px; color: inherit; text-decoration: none; }
.admin-brand__mark { width: 40px; height: 40px; display: grid; place-items: center; border-radius: 12px; color: #172033; background: #f5b942; font-weight: 900; }
.admin-brand strong, .admin-brand small { display: block; }
.admin-brand small { margin-top: 2px; color: #aeb9cc; font-size: 12px; }
.admin-nav { display: flex; align-items: center; gap: 18px; }
.admin-nav a, .admin-nav button { padding: 8px 0; border: 0; color: #dce3ef; background: none; font: inherit; text-decoration: none; cursor: pointer; }
.admin-nav a:hover, .admin-nav button:hover { color: #f5b942; }
.admin-main { width: min(1540px, 100%); margin: 0 auto; padding: 38px clamp(16px, 4vw, 56px) 64px; }
.admin-title { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 26px; }
.admin-eyebrow { margin: 0 0 8px; color: #6c7688; font-size: 11px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
.admin-title h1, .admin-denied h1 { margin: 0; color: #172033; font-size: clamp(32px, 4vw, 48px); line-height: 1.05; }
.admin-title p:last-child { margin: 10px 0 0; color: #667085; }
.admin-total { min-width: 140px; padding-left: 24px; border-left: 1px solid #d6dce5; }
.admin-total strong, .admin-total span { display: block; }
.admin-total strong { font-size: 32px; }
.admin-total span { color: #667085; font-size: 12px; }
.admin-filters { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(180px, 260px) auto; align-items: end; gap: 14px; margin-bottom: 18px; padding: 18px; border: 1px solid #e0e5ec; border-radius: 16px; background: white; }
.admin-filters label span { display: block; margin-bottom: 7px; color: #596477; font-size: 12px; font-weight: 700; }
.admin-filters input, .admin-filters select { width: 100%; height: 44px; padding: 0 13px; border: 1px solid #cfd6e1; border-radius: 9px; color: #172033; background: white; font: inherit; box-sizing: border-box; }
.admin-filters input:focus, .admin-filters select:focus { outline: 3px solid #f5b94255; border-color: #b57a00; }
.admin-button { min-height: 44px; padding: 0 20px; border: 0; border-radius: 9px; font: inherit; font-weight: 800; cursor: pointer; }
.admin-button:disabled, .admin-pagination button:disabled, .admin-icon-button:disabled { opacity: .55; cursor: not-allowed; }
.admin-button--primary { color: #172033; background: #f5b942; }
.admin-button--danger { color: white; background: #b42318; }
.admin-alert { margin: 0 0 18px; padding: 13px 16px; border: 1px solid #fda29b; border-radius: 10px; color: #912018; background: #fff1f0; }
.admin-alert--success { border-color: #75c9a5; color: #166447; background: #edf9f3; }
.admin-workspace { display: grid; grid-template-columns: minmax(340px, .85fr) minmax(480px, 1.4fr); align-items: start; gap: 18px; }
.admin-panel { border: 1px solid #e0e5ec; border-radius: 16px; background: white; overflow: hidden; }
.admin-panel__head { min-height: 62px; padding: 0 20px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e8ecf1; }
.admin-panel h2 { margin: 0; font-size: 19px; }
.admin-icon-button { width: 36px; height: 36px; border: 1px solid #d6dce5; border-radius: 8px; background: white; font-size: 21px; cursor: pointer; }
.admin-empty { margin: 0; padding: 40px 22px; color: #7b8494; text-align: center; }
.admin-order-list { max-height: calc(100vh - 310px); min-height: 320px; overflow-y: auto; }
.admin-order { width: 100%; padding: 17px 20px; display: block; border: 0; border-bottom: 1px solid #edf0f4; color: inherit; background: white; text-align: left; cursor: pointer; }
.admin-order:hover { background: #f8f9fb; }
.admin-order--selected { background: #fff8e8; box-shadow: inset 3px 0 #e5a928; }
.admin-order__top, .admin-order__bottom { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.admin-order__top strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.admin-status { flex: none; display: inline-flex; padding: 4px 8px; border-radius: 99px; color: #42506a; background: #edf0f5; font-size: 10px; font-weight: 800; white-space: nowrap; }
.admin-status[data-status="READY"] { color: #166447; background: #e4f6ed; }
.admin-status[data-status="GENERATING"], .admin-status[data-status="PAID"] { color: #175cd3; background: #eaf2ff; }
.admin-status[data-status="CANCELLED"], .admin-status[data-status="REFUNDED"] { color: #912018; background: #fff1f0; }
.admin-order__email, .admin-order__meta, .admin-order__bottom { display: block; margin-top: 8px; }
.admin-order__email { overflow: hidden; color: #505b6d; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.admin-order__meta { color: #697386; font-size: 12px; }
.admin-order__bottom { color: #7b8494; font-size: 11px; }
.admin-order__bottom code { max-width: 60%; overflow: hidden; text-overflow: ellipsis; }
.admin-order__error { display: block; margin-top: 10px; color: #b42318; font-size: 12px; }
.admin-pagination { padding: 14px 18px; display: flex; align-items: center; justify-content: space-between; border-top: 1px solid #e8ecf1; }
.admin-pagination button { padding: 7px 12px; border: 1px solid #d6dce5; border-radius: 7px; background: white; cursor: pointer; }
.admin-pagination span { color: #697386; font-size: 12px; }
.admin-detail { padding: 22px; }
.admin-detail__head { display: flex; justify-content: space-between; gap: 16px; padding-bottom: 20px; border-bottom: 1px solid #e8ecf1; }
.admin-detail__head h2 { margin-bottom: 8px; font-size: 25px; }
.admin-detail__head code { color: #697386; font-size: 11px; word-break: break-all; }
.admin-resume { margin-top: 18px; padding: 16px; display: flex; align-items: center; justify-content: space-between; gap: 16px; border: 1px solid #f0c36b; border-radius: 12px; background: #fff8e8; }
.admin-resume p { margin: 5px 0 0; color: #765410; font-size: 12px; }
.admin-resume .admin-button { flex: none; }
.admin-facts { margin: 20px 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 15px 24px; }
.admin-facts div { min-width: 0; }
.admin-facts dt { margin-bottom: 4px; color: #7b8494; font-size: 11px; }
.admin-facts dd { margin: 0; overflow-wrap: anywhere; font-size: 13px; font-weight: 650; }
.admin-costs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; border: 1px solid #e2e7ee; border-radius: 11px; background: #e2e7ee; overflow: hidden; }
.admin-costs div { padding: 14px; background: #f8f9fb; }
.admin-costs span, .admin-costs strong { display: block; }
.admin-costs span { margin-bottom: 5px; color: #7b8494; font-size: 10px; }
.admin-costs strong { font-size: 13px; }
.admin-section { padding-top: 22px; }
.admin-section h3 { margin: 0 0 12px; font-size: 14px; }
.admin-section h3 span { margin-left: 5px; color: #7b8494; font-weight: 500; }
.admin-section > p { margin: 0; font-size: 13px; }
.admin-muted { color: #7b8494; }
.admin-inline-error { color: #b42318 !important; overflow-wrap: anywhere; }
.admin-log-row { padding: 11px 0; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; border-top: 1px solid #edf0f4; font-size: 12px; }
.admin-log-row strong, .admin-log-row small { display: block; }
.admin-log-row small { margin-top: 4px; color: #7b8494; overflow-wrap: anywhere; }
.admin-log-row > span { flex: none; font-weight: 700; }
.admin-event { padding: 11px 0; border-top: 1px solid #edf0f4; }
.admin-event > div { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; }
.admin-event p { margin: 6px 0; color: #505b6d; font-size: 12px; overflow-wrap: anywhere; }
.admin-event small { color: #7b8494; font-size: 10px; }
.admin-delivery { padding: 2px 6px; border-radius: 5px; color: #596477; background: #f0f2f5; font-size: 9px; }
.admin-denied { max-width: 580px; margin: 12vh auto; padding: 36px; border: 1px solid #e0e5ec; border-radius: 16px; background: white; }
.admin-denied p:last-child { color: #667085; line-height: 1.6; }
@media (max-width: 980px) {
  .admin-workspace { grid-template-columns: 1fr; }
  .admin-order-list { max-height: 480px; min-height: 0; }
}
@media (max-width: 640px) {
  .admin-header { padding: 12px 16px; }
  .admin-brand small { display: none; }
  .admin-nav { gap: 12px; font-size: 13px; }
  .admin-main { padding-top: 26px; }
  .admin-title { align-items: flex-start; }
  .admin-total { min-width: auto; padding-left: 16px; }
  .admin-total span { max-width: 72px; }
  .admin-filters { grid-template-columns: 1fr; }
  .admin-facts { grid-template-columns: 1fr; }
  .admin-costs { grid-template-columns: 1fr; }
  .admin-detail { padding: 17px; }
  .admin-detail__head, .admin-resume { align-items: flex-start; flex-direction: column; }
  .admin-resume .admin-button { width: 100%; }
}
</style>

<style scoped>
.admin-page { min-height: 100vh; background: #eceae3; color: var(--ink); font-family: var(--font-text); font-size: 0.8125rem; }
.admin-header { min-height: 76px; padding: var(--s3) var(--pad-x); border-bottom: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
.admin-brand { gap: var(--s3); min-height: 44px; }
.admin-brand__mark { width: 36px; height: 42px; border: 2px solid var(--ink); border-radius: 0; background: var(--paper); color: var(--ink); font: 600 0.875rem/1 var(--font-display); transform: skewY(-6deg); }
.admin-brand strong { font: 600 1.5rem/1 var(--font-display); text-transform: uppercase; }
.admin-brand small { color: var(--ink-soft); font-size: 0.6875rem; }
.admin-nav a, .admin-nav button { min-height: 44px; display: inline-flex; align-items: center; padding: 0 var(--s2); color: var(--ink); }
.admin-nav a:hover, .admin-nav button:hover { color: var(--vermilion); }
.admin-main { width: min(1600px, 100%); padding: var(--s5) var(--pad-x) var(--s7); }
.admin-title { align-items: center; margin-bottom: var(--s4); padding-bottom: var(--s4); border-bottom: 2px solid var(--ink); }
.admin-eyebrow { color: var(--vermilion); font-size: 0.6875rem; font-weight: 600; }
.admin-title h1, .admin-denied h1 { color: var(--ink); font-family: var(--font-display); font-size: 2.5rem; font-weight: 500; text-transform: uppercase; }
.admin-title p:last-child { margin-top: var(--s2); color: var(--ink-soft); }
.admin-total { border-left-color: var(--line); }
.admin-total strong { font: 500 2rem/1 var(--font-display); }
.admin-total span { color: var(--ink-soft); }
.admin-filters { gap: var(--s2); margin-bottom: var(--s4); padding: 0; border: 0; border-radius: 0; background: transparent; }
.admin-filters label span { color: var(--ink-soft); font-size: 0.6875rem; font-weight: 500; letter-spacing: 0.06em; text-transform: uppercase; }
.admin-filters input, .admin-filters select { height: 44px; border: 1px solid #9d998e; border-radius: 0; background: var(--paper); color: var(--ink); }
.admin-filters input:focus, .admin-filters select:focus { outline: 3px solid var(--halftone); outline-offset: 2px; border-color: var(--halftone); }
.admin-button { min-height: 44px; border: 1px solid var(--ink); border-radius: 0; background: var(--ink); color: var(--paper); font-weight: 600; clip-path: var(--cut-corner); }
.admin-button--primary { background: var(--vermilion); border-color: var(--vermilion); color: var(--ink); }
.admin-button--danger { background: var(--vermilion); border-color: var(--vermilion); color: var(--ink); }
.admin-button:disabled, .admin-pagination button:disabled, .admin-icon-button:disabled { opacity: 1; background: #d2cec4; color: #615e56; }
.admin-alert { padding: var(--s3) var(--s4); border: 1px solid var(--vermilion); border-left-width: 5px; border-radius: 0; background: var(--paper); color: #912018; }
.admin-alert--success { border-color: var(--success); background: var(--paper); color: #36563e; }
.admin-workspace { grid-template-columns: 355px minmax(0, 1fr); gap: var(--s5); }
.admin-panel { border: 0; border-radius: 0; background: transparent; overflow: visible; }
.admin-orders { padding-right: var(--s4); border-right: 1px solid var(--ink); }
.admin-panel__head { min-height: 52px; padding: 0; border-bottom: 2px solid var(--ink); }
.admin-panel h2 { font-family: var(--font-display); font-size: 1.5rem; text-transform: uppercase; }
.admin-icon-button { width: 44px; height: 44px; border: 1px solid var(--line); border-radius: 0; background: var(--paper); }
.admin-order-list { max-height: calc(100vh - 290px); min-height: 320px; }
.admin-order { padding: var(--s4) var(--s3); border-bottom: 1px solid var(--line); background: transparent; }
.admin-order:hover { background: var(--paper-deep); }
.admin-order--selected { border-left: 4px solid var(--vermilion); background: var(--ink); color: var(--paper); box-shadow: none; }
.admin-order--selected .admin-order__email, .admin-order--selected .admin-order__meta, .admin-order--selected .admin-order__bottom { color: var(--paper-on-ink); }
.admin-status { padding: 0; border-radius: 0; background: transparent; color: var(--ink-soft); font-size: 0.625rem; font-weight: 600; text-transform: uppercase; }
.admin-status::before { content: ""; width: 7px; height: 7px; margin-right: 6px; background: var(--ink-soft); }
.admin-status[data-status="READY"] { background: transparent; color: var(--success); }
.admin-status[data-status="READY"]::before { background: var(--success); }
.admin-status[data-status="GENERATING"], .admin-status[data-status="PAID"] { background: transparent; color: var(--halftone); }
.admin-status[data-status="GENERATING"]::before, .admin-status[data-status="PAID"]::before { background: var(--halftone); }
.admin-status[data-status="CANCELLED"], .admin-status[data-status="REFUNDED"] { background: transparent; color: #912018; }
.admin-order--selected .admin-status { color: var(--acid); }
.admin-order--selected .admin-status::before { background: var(--acid); }
.admin-order__email, .admin-order__meta, .admin-order__bottom { color: var(--ink-soft); }
.admin-order__error { color: #a63b27; }
.admin-order--selected .admin-order__error { color: #ffb49f; }
.admin-pagination button { min-height: 44px; border: 1px solid var(--line); border-radius: 0; background: var(--paper); }
.admin-detail { padding: 0; }
.admin-detail__head { padding-bottom: var(--s4); border-bottom: 2px solid var(--ink); }
.admin-detail__head h2 { font-family: var(--font-display); font-size: 2.25rem; text-transform: uppercase; }
.admin-resume { padding: var(--s4); border: 1px solid var(--vermilion); border-left: 5px solid var(--vermilion); border-radius: 0; background: var(--paper); }
.admin-resume p { color: var(--ink-soft); }
.admin-facts { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; margin: var(--s4) 0; border-bottom: 1px solid var(--ink); }
.admin-facts div { padding: var(--s3); border-right: 1px solid var(--line); }
.admin-facts div:nth-child(3n + 1) { padding-left: 0; }
.admin-facts div:nth-child(3n) { border-right: 0; }
.admin-facts dt { color: var(--ink-soft); letter-spacing: 0.06em; text-transform: uppercase; }
.admin-facts dd { font-weight: 600; }
.admin-costs { gap: 0; border: 0; border-bottom: 1px solid var(--ink); border-radius: 0; background: transparent; }
.admin-costs div { padding: var(--s3) var(--s4); border-right: 1px solid var(--line); background: transparent; }
.admin-costs div:first-child { padding-left: 0; }
.admin-costs div:last-child { border-right: 0; }
.admin-costs strong { font: 500 1.25rem/1 var(--font-display); }
.admin-section { padding-top: var(--s4); }
.admin-section h3 { padding-bottom: var(--s2); border-bottom: 2px solid var(--ink); font-family: var(--font-display); font-size: 1.25rem; font-weight: 500; text-transform: uppercase; }
.admin-log-row, .admin-event { border-top-color: var(--line); }
.admin-delivery { border-radius: 0; background: var(--paper-deep); color: var(--ink-soft); }
.admin-denied { border: 0; border-top: 2px solid var(--ink); border-radius: 0; background: transparent; }
@media (max-width: 980px) {
  .admin-workspace { grid-template-columns: 1fr; }
  .admin-orders { padding-right: 0; border-right: 0; }
  .admin-order-list { max-height: 480px; }
  .admin-detail { padding-top: var(--s4); border-top: 2px solid var(--ink); }
}
@media (max-width: 640px) {
  .admin-header { padding: var(--s2) 16px; }
  .admin-brand small { display: none; }
  .admin-main { padding: var(--s4) 16px var(--s6); }
  .admin-title { align-items: flex-start; }
  .admin-title h1 { font-size: 2rem; }
  .admin-title p:last-child { font-size: 0.75rem; }
  .admin-total { padding-left: var(--s3); }
  .admin-filters { grid-template-columns: 1fr; }
  .admin-order-list { max-height: none; min-height: 0; }
  .admin-facts { grid-template-columns: 1fr 1fr; }
  .admin-facts div:nth-child(n) { padding: var(--s3); border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .admin-facts div:nth-child(odd) { padding-left: 0; }
  .admin-facts div:nth-child(even) { border-right: 0; }
  .admin-costs { grid-template-columns: 1fr; }
  .admin-costs div { display: flex; align-items: center; justify-content: space-between; padding: var(--s3) 0; border-right: 0; border-bottom: 1px solid var(--line); }
  .admin-detail__head, .admin-resume { align-items: flex-start; flex-direction: column; }
  .admin-resume .admin-button { width: 100%; }
  .admin-page .admin-order.admin-order--selected,
  .admin-page .admin-order.admin-order--selected:hover { background: var(--ink); color: var(--paper); }
  .admin-page .admin-order.admin-order--selected .admin-order__email,
  .admin-page .admin-order.admin-order--selected .admin-order__meta,
  .admin-page .admin-order.admin-order--selected .admin-order__bottom { color: var(--paper-on-ink); }
}
</style>
