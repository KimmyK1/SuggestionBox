import { describe, expect, it, vi } from "vitest";
import { shareLink, shareUrl } from "./share";

const target = { url: "https://example.test/i/AB12CD", title: "Grillplats i parken" };

function abort() {
  const e = new Error("closed");
  e.name = "AbortError";
  return e;
}

describe("shareUrl", () => {
  it("joins the origin and the path", () => {
    expect(shareUrl("https://example.test", "/i/AB12CD")).toBe("https://example.test/i/AB12CD");
    expect(shareUrl("https://example.test/", "/events/1")).toBe("https://example.test/events/1");
  });
});

describe("shareLink", () => {
  it("uses the share sheet when there is one", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    expect(await shareLink(target, { share, clipboard: { writeText } })).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: target.title, url: target.url });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("does nothing more when the person closes the share sheet", async () => {
    const writeText = vi.fn();
    expect(await shareLink(target, { share: vi.fn().mockRejectedValue(abort()), clipboard: { writeText } })).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies the link when the share sheet refuses", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const refused = Object.assign(new Error("no"), { name: "NotAllowedError" });
    expect(await shareLink(target, { share: vi.fn().mockRejectedValue(refused), clipboard: { writeText } })).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(target.url);
  });

  it("copies the link when the browser has no share sheet", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await shareLink(target, { clipboard: { writeText } })).toBe("copied");
  });

  it("copies when canShare says no", async () => {
    const share = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await shareLink(target, { share, canShare: () => false, clipboard: { writeText } })).toBe("copied");
    expect(share).not.toHaveBeenCalled();
  });

  it("uses the older copy when the clipboard is blocked", async () => {
    const legacy = vi.fn().mockReturnValue(true);
    expect(await shareLink(target, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("blocked")) } }, legacy)).toBe("copied");
    expect(legacy).toHaveBeenCalledWith(target.url);
    expect(await shareLink(target, {}, () => false)).toBe("failed");
  });

  it("reports a failure when nothing works", async () => {
    expect(await shareLink(target, {})).toBe("failed");
    expect(await shareLink(target, undefined)).toBe("failed");
    expect(await shareLink(target, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("blocked")) } })).toBe("failed");
  });
});
