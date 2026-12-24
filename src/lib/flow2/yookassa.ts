import { env, fakePaymentsAllowed } from "../env";

export function isValidYooKassaPaymentId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
}

export interface YooKassaPaymentProvider {
  createPayment(params: {
    idempotencyKey: string;
    amountMinor: number;
    currency: "RUB";
    returnUrl: string;
    orderId: string;
    paymentAttemptId: string;
  }): Promise<{ externalId: string; confirmationUrl: string }>;

  getPayment(externalId: string): Promise<{
    id: string;
    status: "pending" | "succeeded" | "canceled";
    amountMinor: number;
    currency: string;
    metadata: { orderId: string; paymentAttemptId: string };
  }>;
}

export class YooKassaApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.name = "YooKassaApiError";
  }
}

export class ProductionYooKassaProvider implements YooKassaPaymentProvider {
  private readonly shopId: string;
  private readonly secretKey: string;
  private readonly baseUrl = "https://api.yookassa.ru/v3";

  constructor(shopId: string, secretKey: string) {
    this.shopId = shopId;
    this.secretKey = secretKey;
  }

  private get authHeader(): string {
    return "Basic " + Buffer.from(`${this.shopId}:${this.secretKey}`).toString("base64");
  }

  async createPayment(params: {
    idempotencyKey: string;
    amountMinor: number;
    currency: "RUB";
    returnUrl: string;
    orderId: string;
    paymentAttemptId: string;
  }): Promise<{ externalId: string; confirmationUrl: string }> {
    const response = await fetch(`${this.baseUrl}/payments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotence-Key": params.idempotencyKey,
        Authorization: this.authHeader,
      },
      body: JSON.stringify({
        amount: { value: (params.amountMinor / 100).toFixed(2), currency: params.currency },
        capture: true,
        confirmation: { type: "redirect", return_url: params.returnUrl },
        metadata: { orderId: params.orderId, paymentAttemptId: params.paymentAttemptId },
      }),
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new YooKassaApiError(`YooKassa create payment failed: ${response.status}`, response.status);
    }

    const data = (await response.json()) as {
      id: string;
      confirmation?: { url?: string };
    };
    return {
      externalId: data.id,
      confirmationUrl: data.confirmation?.url ?? "",
    };
  }

  async getPayment(externalId: string): Promise<{
    id: string;
    status: "pending" | "succeeded" | "canceled";
    amountMinor: number;
    currency: string;
    metadata: { orderId: string; paymentAttemptId: string };
  }> {
    const response = await fetch(`${this.baseUrl}/payments/${encodeURIComponent(externalId)}`, {
      headers: { Authorization: this.authHeader },
    });

    if (!response.ok) {
      throw new YooKassaApiError(`YooKassa get payment failed: ${response.status}`, response.status);
    }

    const data = (await response.json()) as {
      id: string;
      status: string;
      amount: { value: string; currency: string };
      metadata?: { orderId?: string; paymentAttemptId?: string };
    };
    return {
      id: data.id,
      status: data.status as "pending" | "succeeded" | "canceled",
      amountMinor: Math.round(parseFloat(data.amount.value) * 100),
      currency: data.amount.currency,
      metadata: {
        orderId: data.metadata?.orderId ?? "",
        paymentAttemptId: data.metadata?.paymentAttemptId ?? "",
      },
    };
  }
}

export function createProductionYooKassaProvider(): ProductionYooKassaProvider {
  const e = env();
  return new ProductionYooKassaProvider(e.YOOKASSA_SHOP_ID, e.YOOKASSA_SECRET_KEY);
}


export class FakeYooKassaProvider implements YooKassaPaymentProvider {
  payments = new Map<
    string,
    {
      status: "pending" | "succeeded" | "canceled";
      amountMinor: number;
      currency: string;
      metadata: { orderId: string; paymentAttemptId: string };
    }
  >();

  createFail: Error | null = null;
  createCalls = 0;

  async createPayment(params: {
    idempotencyKey: string;
    amountMinor: number;
    currency: "RUB";
    returnUrl: string;
    orderId: string;
    paymentAttemptId: string;
  }): Promise<{ externalId: string; confirmationUrl: string }> {
    this.createCalls++;
    if (this.createFail) throw this.createFail;

    const externalId = `fake-ext-${params.paymentAttemptId}`;
    this.payments.set(externalId, {
      status: "pending",
      amountMinor: params.amountMinor,
      currency: params.currency,
      metadata: { orderId: params.orderId, paymentAttemptId: params.paymentAttemptId },
    });

    const appUrl = process.env.APP_URL || "http://localhost:3000";
    return {
      externalId,
      confirmationUrl: `${appUrl}/api/payments/yookassa/fake-complete?externalId=${externalId}`,
    };
  }

  async getPayment(externalId: string): Promise<{
    id: string;
    status: "pending" | "succeeded" | "canceled";
    amountMinor: number;
    currency: string;
    metadata: { orderId: string; paymentAttemptId: string };
  }> {
    const payment = this.payments.get(externalId);
    if (!payment) throw new Error(`Payment ${externalId} not found`);
    return { id: externalId, ...payment };
  }

  simulateSuccess(externalId: string): void {
    const payment = this.payments.get(externalId);
    if (payment) payment.status = "succeeded";
  }

  simulateAmount(externalId: string, amountMinor: number): void {
    const payment = this.payments.get(externalId);
    if (payment) payment.amountMinor = amountMinor;
  }

  simulateCurrency(externalId: string, currency: string): void {
    const payment = this.payments.get(externalId);
    if (payment) payment.currency = currency;
  }

  simulateMetadata(externalId: string, metadata: { orderId: string; paymentAttemptId: string }): void {
    const payment = this.payments.get(externalId);
    if (payment) payment.metadata = metadata;
  }
}

const fakeProvider = (globalThis as { __panelTaleFakeYooKassa?: FakeYooKassaProvider }).__panelTaleFakeYooKassa ??= new FakeYooKassaProvider();

export function getFlow2PaymentProvider(): YooKassaPaymentProvider {
  if (process.env.PAYMENT_PROVIDER === "fake") {
    if (!fakePaymentsAllowed()) throw new Error("Fake payments are forbidden in production");
    return fakeProvider;
  }
  return createProductionYooKassaProvider();
}

export function getFakeYooKassaProvider(): FakeYooKassaProvider {
  return fakeProvider;
}
