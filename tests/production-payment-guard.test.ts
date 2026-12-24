import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as fakeSuccess } from "../src/app/api/payments/yookassa/fake-success/route";
import { handleFakeComplete } from "../src/lib/flow2/fake-complete-handler";
import { AuthError } from "../src/lib/auth";
import { getFlow2PaymentProvider } from "../src/lib/flow2/yookassa";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("production fake payment guard", () => {
  it("refuses to construct the fake payment provider in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PAYMENT_PROVIDER", "fake");

    expect(() => getFlow2PaymentProvider()).toThrow("Fake payments are forbidden in production");
  });

  it("hides the fake-success endpoint even when PAYMENT_PROVIDER=fake", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PAYMENT_PROVIDER", "fake");

    const response = await fakeSuccess(new Request("https://paneltale.test/api/payments/yookassa/fake-success", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ externalId: "fake-production-payment" }),
    }));

    expect(response.status).toBe(404);
  });

  it("hides fake-complete before authentication or fulfilment in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PAYMENT_PROVIDER", "fake");

    const response = await handleFakeComplete(
      new Request("https://paneltale.test/api/payments/yookassa/fake-complete?externalId=fake-production-payment"),
      { requireUser: async () => { throw new AuthError(401, "unauthorized"); } },
    );

    expect(response.status).toBe(404);
  });
});
