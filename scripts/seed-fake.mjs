// 開発用とは別の DB（既定：<DATABASE_URL の DB 名>_fake）に、本物に形を似せた架空のデータを入れる。
// 実行: pnpm db:fake            … DB が無ければ作って入れる。すでにあれば、何も消さずに止まる（終了コード 1）
//       pnpm db:fake --recreate … DB を作り直して入れる（画面で試した内容も消える）
// 開発用の DB（手で入れたデータ・pnpm db:seed）には、接続も書き込みもしない。作る・消す対象は _fake で終わる DB だけで、
// 名前・localhost・開発用の DB と違うことを、接続の前に確かめる（scripts/lib/local-db.mjs の resolveFakeDatabaseUrl）。
// 画面で見るときは pnpm dev:fake。DB を切り替えたら、必ずサインアウトしてからサインインし直す（ロールとユーザー ID は、サインインの時にだけ決まる）。
//
// 何を入れるかは scripts/fake-data/plan.mjs（DB に触らない純粋な計画。同じ設定なら毎回同じ中身になる）が決める。ここは書き込むだけ。
// 毎回まっさらな DB に同じ順で入れるので、採番も毎回同じになる（/teams/5 のような URL が、作り直しても変わらない）。
//
// 環境変数（すべて任意。空なら既定値）:
//   FAKE_DATABASE_URL        架空のデータの DB の接続先。_fake で終わる名前で、localhost。既定は DATABASE_URL の DB 名に _fake を付けたもの
//   FAKE_TEAMS_PER_CLASS     1 クラスのチーム数（1〜20）。既定 4。5 クラスで 20 チーム（「学年全体の 20 チーム」）に合わせた仮の値
//   FAKE_MEMBERS_MIN / MAX   1 チームのメンバー数の下限・上限（1 ≦ 下限 ≦ 上限 ≦ 10）。既定 3・6。人数の記述が文書に無いための仮の値
//   FAKE_SIGNED_IN_RATE      サインイン済みにするメンバーの割合（0〜1）。既定 0.8。サインインしていないメンバーを残すための仮の値
//   FAKE_SEED                乱数の種（整数）。既定 20261218。同じ値なら毎回同じデータ
//   FAKE_PAST_OCCASIONS      1 なら、済んだ設計書発表会のコメント・提出・発表順も入れる（既定）。0 なら入れない（本番どおり：本番には、
//                            システムを使い始める前の設計書発表会のデータが無い）
//   DEV_TEACHER_EMAIL / NAME 先生としてサインインするアドレス・名前（pnpm db:seed と同じ変数）。無ければ警告して続ける
//   DEV_STUDENT_EMAIL / NAME 生徒として見るためのアドレス・名前。あるときだけ、その利用者を IG21 の 1 チーム目の、空けておいたメンバーに結ぶ
//                            （本番ではサインインで作られる行を、開発のために先に作る）
// 量の値が範囲の外なら、何も作らずに終了コード 1 で止まる。
//
// pg を直接使うのは、生成済みの Prisma Client（TypeScript）を .mjs から読めないため。入れる値がデータ操作層の検証を通ることは、
// src/test/fake-data.test.ts が、計画を同じ関数に通して確かめる（scripts/seed-dev.mjs の「アプリのデータ操作層に入らない開発用スクリプトは対象外」の読み方と同じ）。

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { buildPlan, planCounts, readFakeOptions } from "./fake-data/plan.mjs";
import {
  createDatabaseIfMissing,
  databaseExists,
  databaseNameOf,
  isConnectionRefused,
  maskPassword,
  migrateDeploy,
  recreateDatabase,
  resolveFakeDatabaseUrl,
} from "./lib/local-db.mjs";

/**
 * 1 つの JPEG を作る。概要の画像と同じく、品質 85 の JPEG（取り込みの規則：src/lib/summary-image-rules.ts）。
 * sharp を読めない環境では null を返し、呼び出し側が画像を飛ばす。
 * @returns {Promise<((image: { widthPx: number, heightPx: number, color: [number, number, number] }) => Promise<Buffer>) | null>}
 */
export async function loadImageMaker() {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    return null;
  }
  /** @type {Map<string, Buffer>} */
  const cache = new Map();
  return async ({ widthPx, heightPx, color: [r, g, b] }) => {
    const key = `${widthPx}x${heightPx}/${r},${g},${b}`;
    let buf = cache.get(key);
    if (!buf) {
      buf = await sharp({ create: { width: widthPx, height: heightPx, channels: 3, background: { r, g, b } } }).jpeg({ quality: 85 }).toBuffer();
      cache.set(key, buf);
    }
    return buf;
  };
}

/**
 * 計画を、1 つのトランザクションの中に書き込む。呼び出し側が BEGIN・COMMIT（または ROLLBACK）する。
 * 書き込む順番は、本番で人が踏む順番と同じ（plan.mjs の冒頭を参照）。
 * @param {pg.Client} client
 * @param {import("./fake-data/plan.mjs").FakePlan} plan
 * @param {Awaited<ReturnType<typeof loadImageMaker>>} makeImage null なら画像は入れない
 */
export async function writePlan(client, plan, makeImage) {
  /** @type {(sql: string, params?: unknown[]) => Promise<number>} */
  const insert = async (sql, params = []) => (await client.query(`${sql} RETURNING id`, params)).rows[0].id;

  // 1. 先生（本番は運用の開始時に SQL で入れる行）。
  /** @type {Map<string, number>} */
  const userId = new Map();
  const addUser = async (/** @type {{ key: string, email: string, name: string, role: string }} */ u) =>
    userId.set(u.key, await insert("INSERT INTO users (email, name, role) VALUES ($1, $2, $3)", [u.email, u.name, u.role]));
  for (const u of plan.teachers) await addUser(u);

  // 2. 年度の開始（SC-19）：年度・クラス・4 発表会・定番の枠。そのあとで先生が日程・締切・任意の枠を整える（plan.slots の並び）。
  const fiscalYearId = await insert("INSERT INTO fiscal_years (year, is_archived) VALUES ($1, false)", [plan.year.year]);
  /** @type {Map<string, number>} */
  const classId = new Map();
  for (const c of plan.classes) classId.set(c.key, await insert("INSERT INTO classes (fiscal_year_id, name) VALUES ($1, $2)", [fiscalYearId, c.name]));
  /** @type {Map<string, number>} */
  const occasionId = new Map();
  for (const o of plan.occasions) {
    occasionId.set(o.key, await insert("INSERT INTO event_occasions (fiscal_year_id, kind, event_date, is_published) VALUES ($1, $2, $3::date, $4)", [fiscalYearId, o.kind, o.eventDate, o.isPublished]));
  }
  /** @type {Map<string, number>} */
  const slotId = new Map();
  for (const s of plan.slots) {
    slotId.set(
      s.key,
      await insert("INSERT INTO material_slots (event_occasion_id, slot_type, deadline, is_required, template_url) VALUES ($1, $2, $3::timestamptz, $4, $5)", [
        occasionId.get(s.occasionKey),
        s.slotType,
        s.deadline,
        s.isRequired,
        s.templateUrl,
      ]),
    );
  }

  // 4. チームとメンバー（SC-13。createTeam と同じ：チーム → 作品 → メンバー → 発表。リーダーはあとから指定する）。
  /** @type {Map<string, number>} */
  const teamId = new Map();
  /** @type {Map<string, number>} */
  const memberId = new Map();
  /** @type {Map<string, number>} */
  const presentationId = new Map();
  for (const t of plan.teams) {
    const id = await insert("INSERT INTO teams (class_id, name) VALUES ($1, $2)", [classId.get(t.classKey), t.name]);
    teamId.set(t.key, id);
    await client.query("INSERT INTO works (team_id, title) VALUES ($1, $2)", [id, t.workTitle]);
    for (const m of t.members) memberId.set(m.key, await insert("INSERT INTO team_members (team_id, name) VALUES ($1, $2)", [id, m.name]));
    for (const p of plan.presentations.filter((x) => x.teamKey === t.key)) {
      presentationId.set(
        `${p.teamKey}/${p.occasionKey}`,
        await insert("INSERT INTO presentations (team_id, event_occasion_id, display_order) VALUES ($1, $2, $3)", [id, occasionId.get(p.occasionKey), p.displayOrder]),
      );
    }
    await client.query("UPDATE teams SET leader_member_id = $1 WHERE id = $2", [memberId.get(t.leaderKey), id]);
  }
  // 全チームを作ったあとに、1 チームだけメンバーを足す（SC-14）。
  memberId.set(plan.addedMember.key, await insert("INSERT INTO team_members (team_id, name) VALUES ($1, $2)", [teamId.get(plan.addedMember.teamKey), plan.addedMember.name]));

  // 5. 生徒のサインイン（サインインした生徒の users の行）と、6. 結びつけ（デモ環境では SQL）。
  for (const u of plan.users.filter((x) => x.role === "student")) await addUser(u);
  for (const t of plan.teams) {
    for (const m of t.members) {
      if (m.linked) await client.query("UPDATE team_members SET user_id = $1 WHERE id = $2", [userId.get(m.userKey), memberId.get(m.key)]);
    }
  }

  // 7. 提出と概要。
  for (const s of plan.submissions) {
    await client.query(
      "INSERT INTO submissions (team_id, material_slot_id, url, first_submitted_at, last_submitted_at) VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz)",
      [teamId.get(s.teamKey), slotId.get(s.slotKey), s.url, s.firstSubmittedAt, s.lastSubmittedAt],
    );
  }
  for (const s of plan.summaries) {
    const summaryId = await insert(
      `INSERT INTO summaries (team_id, event_occasion_id, introduction, work_overview, tech_stack, closing, extra_sections, first_submitted_at, last_submitted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz, $9::timestamptz)`,
      [teamId.get(s.teamKey), occasionId.get(s.occasionKey), s.introduction, s.workOverview, s.techStack, s.closing, JSON.stringify(s.extraSections), s.firstSubmittedAt, s.lastSubmittedAt],
    );
    if (!makeImage) continue;
    for (const [i, img] of s.images.entries()) {
      await client.query("INSERT INTO summary_images (summary_id, display_order, image_data, x, y, width, height) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
        summaryId,
        i + 1,
        await makeImage(img),
        img.x,
        img.y,
        img.width,
        img.height,
      ]);
    }
  }

  // 9. コメント（作成の日時の順に入れる。返信の親は、必ず先に入っている）といいね。
  /** @type {Map<string, number>} */
  const commentId = new Map();
  for (const c of plan.comments) {
    commentId.set(
      c.key,
      await insert(
        `INSERT INTO comments (presentation_id, user_id, parent_comment_id, body, created_at, edited_at, is_deleted)
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7)`,
        [presentationId.get(`${c.teamKey}/${c.occasionKey}`), userId.get(c.userKey), c.parentKey === null ? null : commentId.get(c.parentKey), c.body, c.createdAt, c.editedAt, c.isDeleted],
      ),
    );
  }
  for (const l of plan.presentationLikes) {
    await client.query("INSERT INTO presentation_likes (presentation_id, user_id) VALUES ($1, $2)", [presentationId.get(`${l.teamKey}/${l.occasionKey}`), userId.get(l.userKey)]);
  }
  for (const l of plan.commentLikes) {
    await client.query("INSERT INTO comment_likes (comment_id, user_id) VALUES ($1, $2)", [commentId.get(l.commentKey), userId.get(l.userKey)]);
  }
}

/** 表ごとの行数。planCounts と同じ名前で返す。 @param {pg.Client} client @param {string[]} tables */
export async function countRows(client, tables) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const table of tables) {
    counts[table] = Number((await client.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
  }
  return counts;
}

// この実行で DB を作った（作り直した）か。途中で失敗したときの案内を変えるため。
let created = false;

async function main() {
  // pnpm db:fake -- --recreate のように、区切りの -- を挟んだ打ち方も受ける。
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const unknown = args.filter((a) => a !== "--recreate");
  if (unknown.length > 0) throw new Error(`使えない引数：${unknown.join(" ")}（使えるのは --recreate だけ。打ち方：pnpm db:fake --recreate）`);
  const recreate = args.includes("--recreate");

  // 接続の前に、量の値と接続先を検査する。外れていれば、何も作らずに止まる。
  const options = readFakeOptions(process.env);
  const url = resolveFakeDatabaseUrl(process.env);
  const dbName = databaseNameOf(url);
  console.log(`接続先：${maskPassword(url)}（DB 名 ${dbName}）`);
  const plan = buildPlan(options);

  if (await databaseExists(url)) {
    if (!recreate) {
      throw new Error(`DB「${dbName}」はすでにある。何も消していない。作り直すなら pnpm db:fake --recreate（画面で試した内容も消える）`);
    }
    await recreateDatabase(url, "_fake");
    created = true;
    console.log(`DB「${dbName}」を作り直した`);
  } else {
    await createDatabaseIfMissing(url, "_fake");
    created = true;
    console.log(`DB「${dbName}」を作った`);
  }

  console.log("移行を当てている…");
  migrateDeploy(url);

  const makeImage = await loadImageMaker();
  if (!makeImage) console.warn("警告：sharp を読めないので、概要の画像は入れない");

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    await writePlan(client, plan, makeImage);
    // 書いた行数が計画と同じことを、確定の前に確かめる（途中で食い違えば、何も残さない）。
    const expected = planCounts(plan);
    if (!makeImage) expected.summary_images = 0;
    const actual = await countRows(client, Object.keys(expected));
    const wrong = Object.keys(expected).filter((k) => expected[/** @type {keyof typeof expected} */ (k)] !== actual[k]);
    if (wrong.length > 0) throw new Error(`書いた行数が計画と違う：${wrong.join("・")}`);
    await client.query("COMMIT");
    console.log("\n入れた件数：");
    for (const [table, n] of Object.entries(actual)) console.log(`  ${table.padEnd(20)}${String(n).padStart(5)}`);
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    await client.end();
  }

  console.log("\n画面で見るときは pnpm dev:fake。DB を切り替えたら、必ずサインアウトしてからサインインし直す。");
  if (!options.teacherEmail) {
    console.warn("警告：DEV_TEACHER_EMAIL が無いので、先生としてサインインできる利用者がいない（.env に書いて、もう一度 --recreate で流す）");
  }
  if (options.studentEmail) {
    console.log("DEV_STUDENT_EMAIL の利用者を、IG21 の 1 チーム目の、空けておいたメンバーに結んだ（本番ではサインインで作られる行を、開発のために先に作った）。");
  }
}

// import されたとき（テスト）は動かさない。シンボリックリンク経由の起動でも動くよう、実体のパスにそろえて比べる。
const isEntry = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntry) {
  main().catch((e) => {
    if (isConnectionRefused(e)) console.error("DB に繋がらない。docker compose up -d db で起こしてから、もう一度流す");
    else console.error(e instanceof Error ? e.message : e);
    if (created) console.error("途中で失敗した。DB は移行まで済んだ状態（または空）で残っている。pnpm db:fake --recreate で作り直せる");
    process.exit(1);
  });
}
