// Issue #513 の測定。seed.mjs の DB につないで起動した本番ビルドに、サインイン済みの Cookie を作って当てる。
// 実行: LOAD_DATABASE_URL=… LOAD_AUTH_SECRET=… node scripts/load/measure.mjs booklet|view [http://127.0.0.1:3100]（当てる先は 127.0.0.1 か localhost だけ）
// LOAD_AUTH_SECRET は測定用のサーバーに渡す AUTH_SECRET と同じ値。本番の AUTH_SECRET は使わない。
// サーバーは本番ビルドを次の形で起こす（ほかの値は .env のまま）。2 コアに絞るときは、前に taskset -c 0,1 を付ける。
//   DATABASE_URL=$LOAD_DATABASE_URL AUTH_SECRET=$LOAD_AUTH_SECRET AUTH_TRUST_HOST=true AUTH_URL=http://127.0.0.1:3100 pnpm exec next start -H 127.0.0.1 -p 3100
// AUTH_URL も AUTH_TRUST_HOST も無いか、AUTH_URL が https のままだと、サインインが通らない。
// booklet の 1 回目を「起動直後」の値にするには、サーバーを起こし直してから、ほかより先に流す。

import { encode } from "next-auth/jwt";
import pg from "pg";
import { assertLocal, assertSafeName, databaseNameOf } from "../lib/local-db.mjs";

const [mode, base = "http://127.0.0.1:3100"] = process.argv.slice(2);
const { LOAD_DATABASE_URL: url, LOAD_AUTH_SECRET: secret } = process.env;
if (!url || !secret || !["booklet", "view"].includes(mode)) {
  console.error("使い方は、このファイルの先頭を見る");
  process.exit(1);
}
assertSafeName(databaseNameOf(url), "_load");
assertLocal(url, "測定");
// 同時 120 件を送るので、当てる先も自分の PC（またはサーバー自身）に限る。
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname)) {
  console.error("当てる先は 127.0.0.1 か localhost にする");
  process.exit(1);
}

const db = new pg.Client({ connectionString: url });
await db.connect();
const users = (await db.query("SELECT id, role FROM users ORDER BY id")).rows;
const occasion = (await db.query("SELECT id FROM event_occasions")).rows[0].id;
const teams = (await db.query("SELECT id, name FROM teams ORDER BY id")).rows;
await db.end();

const NAME = "authjs.session-token";
const cookie = async (u) => `${NAME}=${await encode({ token: { userId: u.id, role: u.role }, secret, salt: NAME })}`;

async function get(path, headers, expect) {
  const started = performance.now();
  const res = await fetch(base + path, { headers, redirect: "manual" });
  const body = await res.text();
  const ms = performance.now() - started;
  // ログイン画面への移動も、サーバー側のエラーも、状態は 200 のことがある。本文に残る印と、出るはずの文字で見分ける。
  const ok = res.status === 200 && (!expect || body.includes(expect)) && !body.includes("NEXT_REDIRECT") && !body.includes("$RX(");
  return { ms, ok, status: res.status, size: body.length };
}

function report(label, rows) {
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  const at = (p) => Math.round(ms[Math.min(ms.length - 1, Math.ceil(ms.length * p) - 1)]);
  const bad = rows.filter((r) => !r.ok);
  const status = bad.length ? `（status ${[...new Set(bad.map((r) => r.status))].join(",")}）` : "";
  console.log(`${label}: ${rows.length} 件・p50 ${at(0.5)}ms・p95 ${at(0.95)}ms・最大 ${at(1)}ms・失敗 ${bad.length}${status}`);
}

if (mode === "booklet") {
  const headers = { cookie: await cookie(users.find((u) => u.role === "teacher")) };
  const path = `/api/summary-booklet/${occasion}`;
  report("概要集 1 回目", [await get(path, headers)]);
  const rest = [];
  for (let i = 0; i < 5; i++) rest.push(await get(path, headers));
  report("概要集 2 回目以降", rest);
} else {
  const students = users.filter((u) => u.role === "student");
  const cookies = await Promise.all(students.map(cookie));
  const pages = [
    ["ホーム", () => "/"],
    ["発表会の詳細", () => `/announcements/${occasion}`],
    ["タイムテーブル", () => `/announcements/${occasion}/timetable`, () => teams[0].name],
    ["発表の詳細", (i) => `/announcements/${occasion}/teams/${teams[i % teams.length].id}`, (i) => teams[i % teams.length].name],
  ];
  // 画面ごとに、全員が同時に開く（発表が次のチームへ進んだときの、いちばん重なる場合）。
  for (const [label, path, expect] of pages) {
    const rows = await Promise.all(cookies.map((c, i) => get(path(i), { cookie: c }, expect?.(i))));
    report(`${label}（同時 ${students.length}）`, rows);
  }
}
