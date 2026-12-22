import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/lib/env";

const validProduction: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  APP_URL: "https://api.paneltale.test",
  WEB_URL: "https://paneltale.test",
  DATABASE_URL: "postgresql://paneltale:test@db.internal:5432/paneltale",
  AUTH_SECRET: "test-only-production-secret-with-32-chars",
  GENERATION_PROVIDER: "aitunnel",
  AITUNNEL_API_KEY: "test-only-key",
  AITUNNEL_LIVE: "1",
  PAYMENT_PROVIDER: "yookassa",
  YOOKASSA_SHOP_ID: "test-shop",
  YOOKASSA_SECRET_KEY: "test-only-payment-secret",
  SMTP_HOST: "smtp.test",
  SMTP_USER: "smtp-user",
  SMTP_PASSWORD: "test-only-smtp-password",
  MAIL_FROM: "PanelTale <mail@paneltale.test>",
  STORAGE_DRIVER: "s3",
  S3_ENDPOINT: "https://s3.test",
  S3_BUCKET: "paneltale-private",
  S3_ACCESS_KEY_ID: "test-only-access-key",
  S3_SECRET_ACCESS_KEY: "test-only-s3-secret",
};

describe("production environment contract", () => {
  it("parses a minimal development configuration", () => {
    const config = parseEnv({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://paneltale:test@localhost:54329/paneltale",
    });

    expect(config.NODE_ENV).toBe("development");
    expect(config.STORAGE_DRIVER).toBe("local");
  });

  it("accepts a complete production configuration", () => {
    expect(parseEnv(validProduction)).toMatchObject({
      NODE_ENV: "production",
      GENERATION_PROVIDER: "aitunnel",
      PAYMENT_PROVIDER: "yookassa",
      STORAGE_DRIVER: "s3",
    });
  });

  it("rejects missing secrets, fake providers, local storage and public HTTP URLs in production", () => {
    expect(() => parseEnv({
      ...validProduction,
      APP_URL: "http://api.paneltale.test",
      WEB_URL: "http://paneltale.test",
      AUTH_SECRET: "short",
      GENERATION_PROVIDER: "fake",
      AITUNNEL_API_KEY: "",
      AITUNNEL_LIVE: "0",
      PAYMENT_PROVIDER: "fake",
      YOOKASSA_SHOP_ID: "",
      YOOKASSA_SECRET_KEY: "",
      SMTP_HOST: "",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
      MAIL_FROM: "",
      STORAGE_DRIVER: "local",
      S3_ENDPOINT: "",
      S3_BUCKET: "",
      S3_ACCESS_KEY_ID: "",
      S3_SECRET_ACCESS_KEY: "",
    })).toThrowError(expect.objectContaining({
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["APP_URL"] }),
        expect.objectContaining({ path: ["WEB_URL"] }),
        expect.objectContaining({ path: ["AUTH_SECRET"] }),
        expect.objectContaining({ path: ["GENERATION_PROVIDER"] }),
        expect.objectContaining({ path: ["AITUNNEL_API_KEY"] }),
        expect.objectContaining({ path: ["AITUNNEL_LIVE"] }),
        expect.objectContaining({ path: ["PAYMENT_PROVIDER"] }),
        expect.objectContaining({ path: ["SMTP_HOST"] }),
        expect.objectContaining({ path: ["STORAGE_DRIVER"] }),
        expect.objectContaining({ path: ["S3_BUCKET"] }),
      ]),
    }));
  });
});
