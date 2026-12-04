import { createServer, type AddressInfo, type Socket } from "node:net";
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

it("使っていない接続が切れても（DB の再起動など）、プロセスを落とさず、文面と符号だけをログに残す", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const query = vi.spyOn(Pool.prototype, "query").mockImplementation(async () => ({ rows: [] }));
  const { GET } = await import("./route");
  await GET();
  const pool = query.mock.contexts[0] as Pool;
  // 実物の error は、接続の内部の状態（接続先・ユーザー名など）を持ったオブジェクトになる。
  const error = Object.assign(new Error("terminating connection"), { code: "57P01", client: { host: "db.internal", user: "someone" } });

  expect(() => pool.emit("error", error)).not.toThrow();

  expect(log).toHaveBeenCalledTimes(1);
  expect(log.mock.calls[0].slice(1)).toStrictEqual(["terminating connection", "57P01"]);
});

it("DB が応答しないときは、数秒で失敗の応答を返す", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  // 接続は受けるが、何も返さないサーバー（固まった DB の代わり）。
  const sockets: Socket[] = [];
  const silent = createServer((socket) => sockets.push(socket));
  await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
  process.env.DATABASE_URL = `postgresql://dummy:dummy@127.0.0.1:${(silent.address() as AddressInfo).port}/nodb`;
  try {
    const { GET } = await import("./route");

    const response = await GET();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ status: "error" });
  } finally {
    sockets.forEach((socket) => socket.destroy());
    silent.close();
  }
}, 10_000);

it("接続はできても問い合わせに応答が無いときは、数秒で失敗の応答を返す", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  // 接続の手続きだけ返し、問い合わせには何も返さないサーバー。
  const sockets: Socket[] = [];
  const stalled = createServer((socket) => {
    sockets.push(socket);
    socket.once("data", () => {
      const authenticationOk = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]);
      const readyForQuery = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);
      socket.write(Buffer.concat([authenticationOk, readyForQuery]));
    });
  });
  await new Promise<void>((resolve) => stalled.listen(0, "127.0.0.1", resolve));
  process.env.DATABASE_URL = `postgresql://dummy:dummy@127.0.0.1:${(stalled.address() as AddressInfo).port}/nodb`;
  try {
    const { GET } = await import("./route");

    const response = await GET();

    expect(response.status).toBe(500);
    // 接続の待ち時間の上限ではなく、問い合わせの上限で打ち切られたことを確かめる。
    expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: "Query read timeout" }));
  } finally {
    sockets.forEach((socket) => socket.destroy());
    stalled.close();
  }
}, 10_000);
