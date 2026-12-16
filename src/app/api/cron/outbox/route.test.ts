import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const runOutbox = vi.fn(async () => ({ mode: "dry-run", taken: 0, sent: 0, wouldSend: 0, cancelled: 0, retried: 0, failed: 0 }));
vi.mock("@/server/email/outbox", () => ({ runOutbox }));

const { POST } = await import("./route");
const call = (auth?: string) => POST(new Request("http://localhost/api/cron/outbox", { method: "POST", headers: auth ? { authorization: auth } : {} }));

describe("outbox sender route", () => {
  beforeEach(() => runOutbox.mockClear());
  afterEach(() => vi.unstubAllEnvs());

  it("refuses every call without a configured secret", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer anything-at-all-123")).status).toBe(503);
    expect(runOutbox).not.toHaveBeenCalled();
  });

  it("refuses a short secret as not configured", async () => {
    vi.stubEnv("CRON_SECRET", "short");
    expect((await call("Bearer short")).status).toBe(503);
  });

  it("refuses a missing or wrong secret", async () => {
    vi.stubEnv("CRON_SECRET", "a-long-enough-secret-value");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-value-here")).status).toBe(401);
    expect((await call("a-long-enough-secret-value")).status).toBe(401);
    expect(runOutbox).not.toHaveBeenCalled();
  });

  it("runs the sender with the right secret", async () => {
    vi.stubEnv("CRON_SECRET", "a-long-enough-secret-value");
    const res = await call("Bearer a-long-enough-secret-value");
    expect(res.status).toBe(200);
    expect(runOutbox).toHaveBeenCalledOnce();
  });
});
