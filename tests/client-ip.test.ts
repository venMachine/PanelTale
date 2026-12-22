import { describe, expect, it } from "vitest";
import { extractClientIp } from "../src/lib/client-ip";

function request(headers: Record<string, string> = {}): Request {
  return new Request("http://test.local", { headers });
}

describe("trusted client IP", () => {
  it("ignores client-controlled forwarding headers by default", () => {
    expect(extractClientIp(request({
      "x-forwarded-for": "203.0.113.1",
      "x-real-ip": "203.0.113.2",
    }), {})).toBe("unknown");
  });

  it("uses only a valid single value from the configured nginx header", () => {
    const env = { TRUSTED_CLIENT_IP_HEADER: "X-Nginx-Client-IP" };
    expect(extractClientIp(request({
      "x-nginx-client-ip": "198.51.100.10",
      "x-forwarded-for": "203.0.113.1",
    }), env)).toBe("198.51.100.10");
    expect(extractClientIp(request({ "x-nginx-client-ip": "198.51.100.10, 203.0.113.1" }), env)).toBe("unknown");
    expect(extractClientIp(request({ "x-nginx-client-ip": "not-an-ip" }), env)).toBe("unknown");
    expect(extractClientIp(request(), env)).toBe("unknown");
  });
});
