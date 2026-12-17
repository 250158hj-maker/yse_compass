import { afterEach, describe, expect, it, vi } from "vitest";
import { callAction, refreshIfReachable } from "@/lib/call-action";

describe("callAction", () => {
  it("Action の結果を、そのまま返す（失敗の結果も含む）", async () => {
    const result = { ok: false as const, code: "forbidden" };
    expect(await callAction(async () => result)).toBe(result);
  });

  it("通信やサーバーの側の失敗は、例外にせず null を返す", async () => {
    expect(await callAction(() => Promise.reject(new TypeError("Failed to fetch")))).toBeNull();
  });
});

describe("refreshIfReachable", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function refreshCount(fetchImpl: () => Promise<{ ok: boolean }>) {
    vi.stubGlobal("fetch", fetchImpl);
    const refresh = vi.fn();
    await refreshIfReachable(refresh);
    return refresh.mock.calls.length;
  }

  it("サーバーに届けば、読み込み直す", async () => {
    expect(await refreshCount(async () => ({ ok: true }))).toBe(1);
  });

  it("通信が切れたままなら、読み込み直さない", async () => {
    expect(await refreshCount(() => Promise.reject(new TypeError("Failed to fetch")))).toBe(0);
  });

  it("エラーの応答が返るときは、読み込み直さない", async () => {
    expect(await refreshCount(async () => ({ ok: false }))).toBe(0);
  });
});
