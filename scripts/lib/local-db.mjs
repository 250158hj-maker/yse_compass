// ローカルの Postgres の中に、用途ごとの DB（テスト用など）を作るための部品。
// 使う側：vitest.config.mts（接続先の差し替え）・src/test/global-setup.ts（DB の用意）・src/test/local-db.test.ts・
// scripts/seed-fake.mjs・scripts/dev-fake.mjs（架空のデータの DB）。
//
// 依存は pg だけにする。生成済みの Prisma Client（TypeScript）は .mjs から読めず、設定ファイルの段階では使えないため。
// scripts/seed-dev.mjs の「pg の直接使用は、アプリのデータ操作層に入らない開発用スクリプトでは対象外」の読み方と同じ。
// seed-dev.mjs 自体は、既定の seed の動きを変えないために、ここを使わない。

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

// prisma を流す作業ディレクトリ（リポジトリの根）。呼び出し元の cwd に左右されないよう、このファイルの位置から決める。
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

// 接続はしない。URL の文字列を自分で割らず pg に解釈させるのは、?host= で接続先が上書きされる場合も、pg が実際に使う値で判定するため
// （seed-dev.mjs と同じ理由）。
/** @param {string} url */
function parse(url) {
  return new pg.Client({ connectionString: url });
}

/** @param {string} url */
export function hostOf(url) {
  return parse(url).host;
}

/** @param {string} url */
export function databaseNameOf(url) {
  return parse(url).database;
}

/**
 * 接続先が localhost でなければ投げる。テスト用の DB の作成・削除を、ローカル以外に向けないため。
 * @param {string} url
 * @param {string} purpose 何のための接続か（エラー文に出す）
 */
export function assertLocal(url, purpose) {
  const host = hostOf(url);
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`${purpose}の接続先が localhost ではない（${host}）。ローカルの DB にだけ繋ぐ`);
  }
}

// パスワードを含む URL は、エラー文や表示にそのまま出さない。
/** @param {string} url */
export function maskPassword(url) {
  try {
    const u = new URL(url);
    if (u.password) u.password = "***";
    return u.toString();
  } catch {
    return "(URL として読めない値)";
  }
}

/**
 * URL の DB 名だけを替える。資格情報とクエリ（?schema= など）はそのまま残す。
 * @param {string} url
 * @param {string} name
 */
export function withDatabaseName(url, name) {
  const u = new URL(url);
  u.pathname = "/" + name;
  return u.toString();
}

// DB 名は CREATE DATABASE・DROP DATABASE に識別子として埋め込む（パラメータにできない）ので、必ずここを通す。
/**
 * @param {string} name
 * @param {string} suffix 名前の末尾に要る文字列（例："_test"）
 */
export function assertSafeName(name, suffix) {
  if (typeof name !== "string" || !/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error(`DB 名が使えない形（${JSON.stringify(name)}）。小文字・数字・_ だけで、数字では始めない`);
  }
  if (!name.endsWith(suffix)) {
    throw new Error(`DB 名「${name}」は ${suffix} で終わっていない。開発用の DB に流さないため、この名前は使わない`);
  }
}

/**
 * pnpm test が使う接続先を決める。この規則が、開発用の DB にテストを流さないための要。
 *   TEST_DATABASE_URL が空でない → それを使う
 *   DATABASE_URL が無い・空      → undefined（DB のテストを飛ばす。従来の挙動）
 *   CI がある                    → DATABASE_URL のまま（CI の DB は使い捨てで、ci.yml が移行を当てる）
 *   それ以外                     → DATABASE_URL の DB 名に _test を付けた URL
 * CI でないときの結果は、DB 名が _test で終わり、DATABASE_URL の DB 名と違うこと（違えば投げる）。
 * @param {Record<string, string | undefined>} env
 * @returns {string | undefined}
 */
export function resolveTestDatabaseUrl(env) {
  const explicit = env.TEST_DATABASE_URL;
  const dev = env.DATABASE_URL;
  let result;
  if (explicit) {
    result = explicit;
  } else if (!dev) {
    return undefined;
  } else if (env.CI) {
    return dev;
  } else {
    result = withDatabaseName(dev, databaseNameOf(dev) + "_test");
  }
  // 明示の TEST_DATABASE_URL は、CI でも名前を検査する（CI を export したままの端末で、開発用の DB を書いてしまう誤りを止める）。
  // CI で TEST_DATABASE_URL が無いときの DATABASE_URL のままの返しは、上で済んでいる。
  const name = databaseNameOf(result);
  assertSafeName(name, "_test");
  if (dev && name === databaseNameOf(dev)) {
    throw new Error(`テスト用の DB「${name}」が、開発用の DB（DATABASE_URL）と同じ名前`);
  }
  return result;
}

/**
 * 架空のデータの DB（pnpm db:fake・pnpm dev:fake）の接続先を決める。接続はしない。
 *   FAKE_DATABASE_URL が空でない → それを使う
 *   それ以外                     → DATABASE_URL の DB 名に _fake を付けた URL
 * どちらでも、DATABASE_URL（開発用の DB）が localhost で、結果が localhost・_fake で終わる名前・開発用の DB と違う名前であることを検査し、
 * 外れたら投げる。DB を作り直す・消す前に、開発用やテスト用の DB を指していないことを確かめるため。
 * 語尾が _fake なので、_test で終わるテスト用の DB とは、名前が重ならない。
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function resolveFakeDatabaseUrl(env) {
  const dev = env.DATABASE_URL;
  if (!dev) throw new Error("DATABASE_URL が無い（.env を確認）");
  assertLocal(dev, "開発用の DB（DATABASE_URL）");
  const explicit = env.FAKE_DATABASE_URL;
  const result = explicit ? explicit : withDatabaseName(dev, databaseNameOf(dev) + "_fake");
  const name = databaseNameOf(result);
  assertSafeName(name, "_fake");
  assertLocal(result, "架空のデータの DB");
  if (name === databaseNameOf(dev)) {
    throw new Error(`架空のデータの DB「${name}」が、開発用の DB（DATABASE_URL）と同じ名前`);
  }
  return result;
}

// 管理用の接続の先。公式の postgres イメージは、この名前の DB を必ず作る。
/** @param {string} url */
function adminClient(url) {
  return new pg.Client({ connectionString: withDatabaseName(url, "postgres") });
}

/** @param {pg.Client} admin @param {string} name */
async function existsWith(admin, name) {
  const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  return rowCount > 0;
}

/** @param {string} url */
export async function databaseExists(url) {
  const admin = adminClient(url);
  await admin.connect();
  try {
    return await existsWith(admin, databaseNameOf(url));
  } finally {
    await admin.end();
  }
}

// 作る・作り直す関数が対象にしてよい DB かを、接続の前に確かめる。語尾（"_test"・"_fake" など）を必ず渡させるのは、
// 呼び間違えても、開発用の DB を DROP・CREATE できないようにするため。
/** @param {string} url @param {string} suffix @param {string} purpose */
function assertDisposable(url, suffix, purpose) {
  // 語尾そのものも、アンダースコアで始まる形に限る。"s" のような短い語尾が、開発用の DB の名前（yse_compass）に当たらないようにするため。
  if (typeof suffix !== "string" || !/^_[a-z0-9_]+$/.test(suffix)) {
    throw new Error(`${purpose}：DB 名の語尾（_test・_fake など、_ で始まる形）が指定されていない`);
  }
  assertSafeName(databaseNameOf(url), suffix);
  assertLocal(url, purpose);
}

// 無ければ作る。同時に 2 回走ったとき（vitest を 2 つ流したなど）の「すでにある」(42P04) は成功として扱う。
/**
 * @param {string} url
 * @param {string} suffix 名前の末尾に要る文字列（例："_test"）
 */
export async function createDatabaseIfMissing(url, suffix) {
  assertDisposable(url, suffix, "DB の作成");
  const name = databaseNameOf(url);
  const admin = adminClient(url);
  await admin.connect();
  try {
    if (await existsWith(admin, name)) return false;
    try {
      await admin.query(`CREATE DATABASE "${name}"`);
    } catch (e) {
      if (e && e.code === "42P04") return false;
      throw e;
    }
    return true;
  } finally {
    await admin.end();
  }
}

// 作り直す。WITH (FORCE) は PostgreSQL 13 以降で、開いたままの接続を切って落とす。
/**
 * @param {string} url
 * @param {string} suffix 名前の末尾に要る文字列（例："_fake"）
 */
export async function recreateDatabase(url, suffix) {
  assertDisposable(url, suffix, "DB の作り直し");
  const name = databaseNameOf(url);
  const admin = adminClient(url);
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
}

// 移行を当てる。prisma7.config.ts の dotenv は、すでにある環境変数を上書きしないので、ここで渡した URL が使われる。
// 成功時の出力は捨て、失敗したときだけ見せる（テストの出力を静かに保つ）。
/** @param {string} url */
export function migrateDeploy(url) {
  try {
    execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy", "--config", "prisma7.config.ts"], {
      cwd: REPO_ROOT,
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe",
    });
  } catch (e) {
    const out = [e.stdout, e.stderr].filter(Boolean).map(String).join("\n");
    throw new Error(`prisma migrate deploy に失敗した（接続先：${maskPassword(url)}）\n${out}`);
  }
}

// DB が起動していない（ECONNREFUSED）。Node は localhost の複数のアドレスを試すと AggregateError になり、code が外側に無いことがある。
/** @param {any} e */
export function isConnectionRefused(e) {
  if (!e) return false;
  if (e.code === "ECONNREFUSED") return true;
  return Array.isArray(e.errors) && e.errors.length > 0 && e.errors.every((x) => x && x.code === "ECONNREFUSED");
}

/**
 * テスト用の DB を使える状態にする：_test の確認 → localhost の確認 → 無ければ作る → 移行を当てる。
 * DB に繋がらないときは、警告だけ出して false を返す（投げない）。DB が止まっていても、DB を使わないテストは通る。
 * 従来の挙動を変えないため。
 * @param {string} url
 * @param {{ warn?: (message: string) => void }} [options]
 * @returns {Promise<boolean>} 使える状態にできたか
 */
export async function prepareTestDatabase(url, { warn = console.warn } = {}) {
  assertSafeName(databaseNameOf(url), "_test");
  assertLocal(url, "テスト用の DB");
  try {
    await createDatabaseIfMissing(url, "_test");
  } catch (e) {
    if (isConnectionRefused(e)) {
      warn(`[テスト用の DB] ${maskPassword(url)} に繋がらない。DB を使うテストは失敗する（docker compose up -d db）`);
      return false;
    }
    if (e && e.code === "42501") {
      throw new Error(
        `テスト用の DB「${databaseNameOf(url)}」を作る権限が無い。` +
          "TEST_DATABASE_URL に、すでにある _test で終わる DB を書く",
        { cause: e },
      );
    }
    throw e;
  }
  migrateDeploy(url);
  return true;
}
