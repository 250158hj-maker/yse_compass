import { describe, expect, it, vi } from "vitest";
import {
  assertLocal,
  assertSafeName,
  createDatabaseIfMissing,
  databaseNameOf,
  maskPassword,
  prepareTestDatabase,
  recreateDatabase,
  resolveFakeDatabaseUrl,
  resolveTestDatabaseUrl,
  withDatabaseName,
} from "../../scripts/lib/local-db.mjs";

// DB を使わない。pnpm test の接続先を決める規則（開発用の DB にテストを流さない）を確かめる。
const DEV = "postgresql://u:p@localhost:5432/yse_compass";
const TEST = "postgresql://u:p@localhost:5432/yse_compass_test";

describe("resolveTestDatabaseUrl", () => {
  it("TEST_DATABASE_URL があればそれを使う", () => {
    const own = "postgresql://u:p@localhost:5432/other_test";
    expect(resolveTestDatabaseUrl({ DATABASE_URL: DEV, TEST_DATABASE_URL: own })).toBe(own);
  });

  it("TEST_DATABASE_URL が空文字なら、無いのと同じ（.env.example をコピーした直後）", () => {
    expect(resolveTestDatabaseUrl({ DATABASE_URL: DEV, TEST_DATABASE_URL: "" })).toBe(TEST);
  });

  it("DATABASE_URL が無い・空なら undefined（DB のテストを飛ばす）", () => {
    expect(resolveTestDatabaseUrl({})).toBeUndefined();
    expect(resolveTestDatabaseUrl({ DATABASE_URL: "" })).toBeUndefined();
  });

  it("CI では DATABASE_URL のまま（CI の DB は使い捨て）", () => {
    expect(resolveTestDatabaseUrl({ DATABASE_URL: DEV, CI: "true" })).toBe(DEV);
  });

  it("既定は、DATABASE_URL の DB 名に _test を付けたもの", () => {
    expect(resolveTestDatabaseUrl({ DATABASE_URL: DEV })).toBe(TEST);
  });

  it("CI があっても、明示の TEST_DATABASE_URL は名前を検査する（CI なしで DATABASE_URL のままの道は変わらない）", () => {
    expect(() => resolveTestDatabaseUrl({ DATABASE_URL: DEV, TEST_DATABASE_URL: DEV, CI: "true" })).toThrow("_test で終わっていない");
    const own = "postgresql://u:p@localhost:5432/other_test";
    expect(resolveTestDatabaseUrl({ DATABASE_URL: DEV, TEST_DATABASE_URL: own, CI: "true" })).toBe(own);
  });

  it("_test で終わらない名前・開発用と同じ名前は投げる", () => {
    expect(() => resolveTestDatabaseUrl({ DATABASE_URL: DEV, TEST_DATABASE_URL: DEV })).toThrow("_test で終わっていない");
    expect(() =>
      resolveTestDatabaseUrl({ DATABASE_URL: DEV, TEST_DATABASE_URL: "postgresql://u:p@localhost:5432/yse_compass_fake" }),
    ).toThrow("_test で終わっていない");
    const sameName = "postgresql://u:p@localhost:5432/yse_compass_test";
    expect(() => resolveTestDatabaseUrl({ DATABASE_URL: sameName, TEST_DATABASE_URL: sameName })).toThrow("同じ名前");
  });
});

// 架空のデータの DB の接続先を決める規則。DB を作り直す前に、開発用・テスト用の DB を指していないことを止める。
describe("resolveFakeDatabaseUrl", () => {
  const FAKE = "postgresql://u:p@localhost:5432/yse_compass_fake";

  it("既定は、DATABASE_URL の DB 名に _fake を付けたもの", () => {
    expect(resolveFakeDatabaseUrl({ DATABASE_URL: DEV })).toBe(FAKE);
  });

  it("FAKE_DATABASE_URL があればそれを使う。空文字は無いのと同じ（.env.example をコピーした直後）", () => {
    const own = "postgresql://u:p@127.0.0.1:5432/other_fake";
    expect(resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: own })).toBe(own);
    expect(resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: "" })).toBe(FAKE);
  });

  it("DATABASE_URL が無い・空なら投げる", () => {
    expect(() => resolveFakeDatabaseUrl({})).toThrow("DATABASE_URL が無い");
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: "" })).toThrow("DATABASE_URL が無い");
  });

  it("_fake で終わらない名前は投げる（開発用・テスト用の DB を指せない）", () => {
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: DEV })).toThrow("_fake で終わっていない");
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: TEST })).toThrow("_fake で終わっていない");
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: "postgresql://u:p@localhost:5432/postgres" })).toThrow(
      "_fake で終わっていない",
    );
  });

  it("開発用の DB と同じ名前は投げる", () => {
    const sameName = "postgresql://u:p@localhost:5432/yse_compass_fake";
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: sameName, FAKE_DATABASE_URL: sameName })).toThrow("同じ名前");
  });

  it("識別子として使えない名前は投げる", () => {
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: 'postgresql://u:p@localhost:5432/a"; DROP DATABASE x; --_fake' })).toThrow(
      "使えない形",
    );
  });

  it("localhost でない接続先は、DATABASE_URL でも FAKE_DATABASE_URL でも投げる", () => {
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: "postgresql://u:p@db.example.invalid:5432/yse_compass" })).toThrow("localhost ではない");
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: "postgresql://u:p@db.example.invalid:5432/x_fake" })).toThrow(
      "localhost ではない",
    );
    expect(() => resolveFakeDatabaseUrl({ DATABASE_URL: DEV, FAKE_DATABASE_URL: "postgresql://u:p@localhost:5432/x_fake?host=db.example.invalid" })).toThrow(
      "localhost ではない",
    );
  });
});

describe("withDatabaseName", () => {
  it("DB 名だけを替え、資格情報とクエリを保つ", () => {
    const url = withDatabaseName("postgresql://user:secret@localhost:5432/yse_compass?schema=public&sslmode=disable", "x_test");
    const u = new URL(url);
    expect(u.username).toBe("user");
    expect(u.password).toBe("secret");
    expect(u.host).toBe("localhost:5432");
    expect(u.pathname).toBe("/x_test");
    expect(u.search).toBe("?schema=public&sslmode=disable");
    expect(databaseNameOf(url)).toBe("x_test");
  });
});

describe("assertSafeName", () => {
  it("識別子として安全で、末尾が合う名前だけ通す", () => {
    expect(() => assertSafeName("yse_compass_test", "_test")).not.toThrow();
    expect(() => assertSafeName('a"; DROP DATABASE x; --_test', "_test")).toThrow("使えない形");
    expect(() => assertSafeName("Yse_test", "_test")).toThrow("使えない形");
    expect(() => assertSafeName("1abc_test", "_test")).toThrow("使えない形");
    expect(() => assertSafeName("yse_compass", "_test")).toThrow("_test で終わっていない");
  });
});

describe("assertLocal・maskPassword", () => {
  it("localhost と 127.0.0.1 だけ通す。?host= による上書きも見る", () => {
    expect(() => assertLocal(DEV, "テスト")).not.toThrow();
    expect(() => assertLocal("postgresql://u:p@127.0.0.1:5432/x_test", "テスト")).not.toThrow();
    expect(() => assertLocal("postgresql://u:p@db.example.invalid:5432/x_test", "テスト")).toThrow("localhost ではない");
    expect(() => assertLocal("postgresql://u:p@localhost:5432/x_test?host=db.example.invalid", "テスト")).toThrow(
      "localhost ではない",
    );
  });

  it("パスワードを伏せる", () => {
    expect(maskPassword(DEV)).not.toContain(":p@");
    expect(maskPassword(DEV)).toContain("***");
  });
});

describe("prepareTestDatabase（接続する前に止まる道）", () => {
  it("_test で終わらない名前は、接続せずに投げる", async () => {
    await expect(prepareTestDatabase("postgresql://u:p@127.0.0.1:1/yse_compass")).rejects.toThrow("_test で終わっていない");
  });

  it("localhost でない接続先は、接続せずに投げる", async () => {
    await expect(prepareTestDatabase("postgresql://u:p@db.example.invalid:5432/x_test")).rejects.toThrow("localhost ではない");
  });

  it("DB が起動していなければ、警告だけ出して false を返す", async () => {
    const warn = vi.fn();
    await expect(prepareTestDatabase("postgresql://u:p@127.0.0.1:1/x_test", { warn })).resolves.toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).not.toContain(":p@");
  });
});

// 作る・作り直す関数は、語尾と localhost を接続の前に確かめる。接続先が 127.0.0.1:1（何も待ち受けない）なので、
// 検査を飛ばして接続まで進むと、投げるエラーが ECONNREFUSED になって、期待する文言と合わなくなる。
describe.each([
  ["createDatabaseIfMissing", createDatabaseIfMissing],
  ["recreateDatabase", recreateDatabase],
])("%s（接続する前に止まる道）", (_name, fn) => {
  it("語尾が違う名前は投げる", async () => {
    await expect(fn("postgresql://u:p@127.0.0.1:1/yse_compass", "_test")).rejects.toThrow("_test で終わっていない");
    await expect(fn("postgresql://u:p@127.0.0.1:1/x_test", "_fake")).rejects.toThrow("_fake で終わっていない");
  });

  it("語尾が空・未指定なら投げる", async () => {
    await expect(fn("postgresql://u:p@127.0.0.1:1/x_test", "")).rejects.toThrow("語尾");
    await expect(fn("postgresql://u:p@127.0.0.1:1/x_test", undefined as never)).rejects.toThrow("語尾");
  });

  it("語尾が _ で始まる形でなければ、開発用の DB の名前に当たる短い語尾でも投げる", async () => {
    await expect(fn("postgresql://u:p@127.0.0.1:1/yse_compass", "s")).rejects.toThrow("語尾");
    await expect(fn("postgresql://u:p@127.0.0.1:1/yse_compass_test", "test")).rejects.toThrow("語尾");
  });

  it("localhost でない接続先は投げる", async () => {
    await expect(fn("postgresql://u:p@db.example.invalid:5432/x_test", "_test")).rejects.toThrow("localhost ではない");
  });
});
