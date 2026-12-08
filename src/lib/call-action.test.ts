import { describe, expect, it } from "vitest";
import { callAction } from "@/lib/call-action";

describe("callAction", () => {
  it("Action の結果を、そのまま返す（失敗の結果も含む）", async () => {
    const result = { ok: false as const, code: "forbidden" };
    expect(await callAction(async () => result)).toBe(result);
  });

  it("通信やサーバーの側の失敗は、例外にせず null を返す", async () => {
    expect(await callAction(() => Promise.reject(new TypeError("Failed to fetch")))).toBeNull();
  });
});
