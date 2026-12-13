// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import closing, { config } from "../../netlify/edge-functions/closing";

const at = (instant: string, path = "/") => {
  vi.setSystemTime(new Date(instant));
  return closing(new Request(`https://example.test${path}`));
};

describe("closing the site", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("leaves every page alone until 25 December begins in US Eastern", () => {
    for (const path of ["/", "/reveal", "/s/a-token", "/admin"]) {
      expect(at("2026-12-25T04:59:59Z", path)).toBeUndefined();
    }
  });

  it("serves nothing but a closed notice from then on", async () => {
    for (const path of ["/", "/reveal", "/s/a-token", "/admin", "/__forms.html"]) {
      const response = at("2026-12-25T05:00:00Z", path);
      expect(response?.status).toBe(410);
      expect(await response?.text()).toBe("This site has closed.\n");
    }
  });

  it("is not kept by any cache", () => {
    expect(at("2027-03-01T00:00:00Z")?.headers.get("cache-control")).toBe("no-store");
  });

  // Nothing else shows that the function is deployed and routed before the day.
  it("states its closing time beforehand, to prove it is running", async () => {
    const response = at("2026-12-20T00:00:00Z", "/closing-date");

    expect(await response?.text()).toBe("2026-12-25T05:00:00Z\n");
  });

  // Fails open: a fault in this file must not take the site down early.
  it("covers the whole site and steps aside if it errors", () => {
    expect(config).toEqual({ path: "/*", onError: "bypass" });
  });
});
