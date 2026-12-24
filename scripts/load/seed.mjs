// Issue #513 の測定用の架空データを、専用の DB（名前が _load で終わる）に入れる。流すたびに DB を作り直す。
// 実行: LOAD_DATABASE_URL=postgresql://…/yse_compass_load node scripts/load/seed.mjs
// DB を作る権限が無い所（AWS）では、空の DB を先に作って --existing を付ける。
// DB は localhost に限る。本番の DB には画面から消せない行が残るので、別の DB にする。

import pg from "pg";
import sharp from "sharp";
import { assertLocal, assertSafeName, databaseNameOf, migrateDeploy, recreateDatabase } from "../lib/local-db.mjs";

const url = process.env.LOAD_DATABASE_URL;
if (!url) {
  console.error("LOAD_DATABASE_URL が無い");
  process.exit(1);
}

const TEAMS = 20;
const MEMBERS = 6; // 20 × 6 ＝ 同時 120 名（requirements.md §4）
const zen = (n) => "測定用の架空の文章です。".repeat(Math.ceil(n / 12)).slice(0, n);

// 写真に近い大きさにするため、ノイズの画像にする。同じ画像は PDF で 1 枚にまとまるので、毎回作る。
const photo = () =>
  sharp({ create: { width: 1200, height: 900, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 30 } } })
    .jpeg({ quality: 85 })
    .toBuffer();

assertSafeName(databaseNameOf(url), "_load");
assertLocal(url, "測定用の DB");
if (!process.argv.includes("--existing")) await recreateDatabase(url, "_load");
migrateDeploy(url);

const db = new pg.Client({ connectionString: url });
await db.connect();
const one = async (sql, params) => (await db.query(sql + " RETURNING id", params)).rows[0].id;
const user = (email, name, role) => one("INSERT INTO users (email, name, role) VALUES ($1, $2, $3)", [email, name, role]);

let imageBytes = 0;
try {
  await db.query("BEGIN");
  await user("teacher@example.invalid", "測定用の先生", "teacher");
  const year = await one("INSERT INTO fiscal_years (year) VALUES ($1)", [2026]);
  const cls = await one("INSERT INTO classes (fiscal_year_id, name) VALUES ($1, $2)", [year, "LOAD"]);
  const occasion = await one("INSERT INTO event_occasions (fiscal_year_id, kind, is_published) VALUES ($1, '最終', true)", [year]);
  const day = await one("INSERT INTO event_days (event_occasion_id, event_date, start_time, team_duration_min) VALUES ($1, '2027-02-09', '09:15', 15)", [occasion]);
  const slot = (type) => one("INSERT INTO material_slots (event_occasion_id, slot_type, deadline, is_required) VALUES ($1, $2, now() + interval '30 days', true)", [occasion, type]);
  await slot("概要");
  const slides = await slot("プレゼン資料");

  for (let t = 1; t <= TEAMS; t++) {
    const team = await one("INSERT INTO teams (class_id, name) VALUES ($1, $2)", [cls, `測定チーム${t}`]);
    let leader;
    for (let m = 1; m <= MEMBERS; m++) {
      const id = await user(`s${t}-${m}@example.invalid`, `生徒 ${t}-${m}`, "student");
      const member = await one("INSERT INTO team_members (team_id, name, user_id) VALUES ($1, $2, $3)", [team, `生徒 ${t}-${m}`, id]);
      leader ??= member;
    }
    await db.query("UPDATE teams SET leader_member_id = $1 WHERE id = $2", [leader, team]);
    await db.query("INSERT INTO works (team_id, title) VALUES ($1, $2)", [team, `測定用の作品 ${t}`]);
    await db.query("INSERT INTO presentations (team_id, event_occasion_id, display_order, day_id) VALUES ($1, $2, $3, $4)", [team, occasion, t, day]);
    await db.query("INSERT INTO submissions (team_id, material_slot_id, url, first_submitted_at, last_submitted_at) VALUES ($1, $2, 'https://example.invalid/slides', now(), now())", [team, slides]);
    const summary = await one(
      `INSERT INTO summaries (team_id, event_occasion_id, introduction, work_overview, tech_stack, closing, extra_sections, first_submitted_at, last_submitted_at)
       VALUES ($1, $2, $3, $3, $3, $3, $4, now(), now())`,
      [team, occasion, zen(150), JSON.stringify([{ heading: "機能一覧", body: zen(150) }, { heading: "画面の構成", body: zen(150) }])],
    );
    for (const [i, x] of [[1, 40], [2, 305]]) {
      const data = await photo();
      imageBytes += data.length;
      await db.query("INSERT INTO summary_images (summary_id, display_order, image_data, x, y, width, height) VALUES ($1, $2, $3, $4, 560, 250, 188)", [summary, i, data, x]);
    }
  }
  await db.query("COMMIT");
} catch (e) {
  await db.query("ROLLBACK");
  throw e;
} finally {
  await db.end();
}

console.log(`入れた: ${TEAMS} チーム・生徒 ${TEAMS * MEMBERS} 人・画像 ${TEAMS * 2} 枚（平均 ${Math.round(imageBytes / TEAMS / 2 / 1024)}KB）`);
