import { Pool } from "pg";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// 疎通確認は、サインインしていなくても呼べる。応答に出してよいのは、通った・通らなかったの区別まで。
// 接続先は、どこにもつながらないアドレスにする（実際の DB は使わない）。
const UNREACHABLE = "postgresql://dummy:dummy@127.0.0.1:1/nodb";
const original = process.env.DATABASE_URL;

beforeEach(() => {
  vi.resetModules();
  process.env.DATABASE_URL = UNREACHABLE;
});

afterEach(() => {
  process.env.DATABASE_URL = original;
  vi.restoreAllMocks();
});

it("DB に届かないとき、エラーの文面は応答に出さず、サーバーのログに残す", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { GET } = await import("./route");

  const response = await GET();

  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ status: "error" });
  expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: expect.stringContaining("ECONNREFUSED") }));
});

it("呼ぶたびに接続プールを作って閉じることをしない", async () => {
  const query = vi.spyOn(Pool.prototype, "query").mockImplementation(async () => ({ rows: [] }));
  const end = vi.spyOn(Pool.prototype, "end");
  const { GET } = await import("./route");

  expect(await (await GET()).json()).toEqual({ status: "ok" });
  expect(await (await GET()).json()).toEqual({ status: "ok" });

  expect(new Set(query.mock.contexts).size).toBe(1);
  expect(end).not.toHaveBeenCalled();
});

it("使っていない接続が切れても（DB の再起動など）、プロセスを落とさない", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const query = vi.spyOn(Pool.prototype, "query").mockImplementation(async () => ({ rows: [] }));
  const { GET } = await import("./route");
  await GET();
  const pool = query.mock.contexts[0] as Pool;

  expect(() => pool.emit("error", new Error("terminating connection"))).not.toThrow();
});
