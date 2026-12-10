// 架空のデータの「計画」。DB に触らない純粋な関数だけを置く（書き込むのは scripts/seed-fake.mjs）。
// 目的：12/18 の試作版発表会の前に、実際に近い人数・氏名の形・提出やコメントの状態で、画面を確かめられるようにする。
// 同じ options（種を含む）なら、毎回まったく同じ計画になる。種を固定した乱数だけを使い、実行時刻・Math.random は使わない。
//
// 入れるものは、いまある表と列のうち、画面の操作で作れる値だけ。書き込む順番は、本番で人が踏む順番（先生 → 年度の開始 →
// 先生が発表会を整える → チーム → 生徒のサインイン → 結びつけ → 提出 → 発表順 → コメント）に合わせる。
// 実在の人の情報は一切入れない：氏名は、よくある姓と名の組み合わせ（リポジトリに出てくる実在の人の姓は除く）、
// アドレスはすべて届かないドメイン（@example.invalid）、資料の URL は FAKE を含む実在しない形。
//
// 本番との差（わざと残すもの）：今年度の本番には、システムを使い始める前の設計書発表会のデータが無い。
// 既定では、コメント・いいね・公開後・タイムテーブルの済んだ状態を確かめるために入れる。外すときは FAKE_PAST_OCCASIONS=0。

/**
 * @typedef {object} FakeOptions
 * @property {number} year 年度（西暦 4 桁）
 * @property {string[]} classNames クラス名の並び
 * @property {number} teamsPerClass 1 クラスのチーム数
 * @property {number} membersMin 1 チームのメンバー数の下限
 * @property {number} membersMax 1 チームのメンバー数の上限
 * @property {number} signedInRate サインイン済みにするメンバーの割合（0〜1）
 * @property {number} seed 乱数の種
 * @property {number} pastOccasions 1 なら設計書発表会（済んだ発表会）のデータを入れる。0 なら入れない
 * @property {string} [teacherEmail] 先生としてサインインするアドレス（DEV_TEACHER_EMAIL）
 * @property {string} [teacherName]
 * @property {string} [studentEmail] 生徒として見るためのアドレス（DEV_STUDENT_EMAIL）
 * @property {string} [studentName]
 */

/**
 * @typedef {object} PlanMember
 * @property {string} key
 * @property {string} name 先生が打った氏名（team_members.name）
 * @property {string | null} userKey サインイン済みなら、その利用者のキー
 * @property {boolean} linked team_members.user_id を埋めるか（userKey があるときだけ true にできる）
 */

/**
 * @typedef {object} PlanImage
 * @property {number} widthPx
 * @property {number} heightPx
 * @property {[number, number, number]} color
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {object} PlanSummary
 * @property {string} teamKey
 * @property {string} occasionKey
 * @property {string | null} introduction
 * @property {string | null} workOverview
 * @property {string | null} techStack
 * @property {string | null} closing
 * @property {{ heading: string, body: string }[]} extraSections
 * @property {string} firstSubmittedAt
 * @property {string} lastSubmittedAt
 * @property {PlanImage[]} images
 */

/**
 * @typedef {object} PlanComment
 * @property {string} key
 * @property {string} teamKey
 * @property {string} occasionKey
 * @property {string} userKey
 * @property {string | null} parentKey
 * @property {string} body
 * @property {string} createdAt
 * @property {string | null} editedAt
 * @property {boolean} isDeleted
 */

// 発表会の種別の並び。@/lib/data/years の EVENT_KINDS と同じでなければならない（テストで一致を確かめる）。
export const EVENT_KINDS = /** @type {const} */ (["企画", "設計", "試作", "最終"]);

// 年度の開始で、各発表会に作られる定番の資料枠。@/lib/data/years の STANDARD_SLOTS は export されていないので、ここに持ち、
// 本物の setupFiscalYear が作る枠と同じことを、DB を使うテストで確かめる。
export const STANDARD_SLOTS = [
  { slotType: "概要", isRequired: true },
  { slotType: "プレゼン資料", isRequired: true },
];

// 作成の日時は、すべてこの時点より前に置く。これより後に来る実際の時計の進み（12/08・12/15 の締切を過ぎる）は、
// 本番で誰もそれ以上入力しなかったときと同じ見え方になる。日時は +09:00 付きの文字列で持つ（サーバーのタイムゾーンに左右されない）。
export const SNAPSHOT_AT = "2026-12-06T21:00:00+09:00";

export const DEFAULT_OPTIONS = {
  year: 2026,
  classNames: ["AI21", "BD21", "GS21", "IG21", "IG22"],
  teamsPerClass: 4,
  membersMin: 3,
  membersMax: 6,
  signedInRate: 0.8,
  seed: 20261218,
  pastOccasions: 1,
};

/** 氏名の形のゆれ。決まった表で必ず入れる。値の意味は氏名の一覧のコメントを参照。 */
export const NAME_FORMS = [
  "space-full",
  "space-none",
  "space-double",
  "latin-upper",
  "katakana-foreign",
  "middle-dot",
  "long-latin",
  "long-japanese",
  "variant-taka",
  "variant-yamazaki",
  "variant-saiki",
  "variant-hen",
  "variant-yoshida",
  "hiragana-given",
  "same-name",
];

// ---------------------------------------------------------------------------------------------------------------------
// 検査つきの options

/** @param {unknown} v @param {string} label @param {number} min @param {number} max */
function assertInt(v, label, min, max) {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${label} は ${min}〜${max} の整数（受け取った値：${String(v)}）`);
  }
}

/**
 * options に既定値を足し、範囲を検査する。外れたら Error を投げる（スクリプトは終了コード 1 で止める）。
 * @param {Partial<FakeOptions>} [input]
 * @returns {FakeOptions}
 */
export function resolveOptions(input = {}) {
  /** @type {FakeOptions} */
  const o = { ...DEFAULT_OPTIONS, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
  assertInt(o.year, "year", 1000, 9999);
  if (!Array.isArray(o.classNames) || o.classNames.length === 0 || o.classNames.some((n) => typeof n !== "string" || n.trim() === "")) {
    throw new Error("classNames は空でない文字列の並び");
  }
  if (new Set(o.classNames).size !== o.classNames.length) throw new Error("classNames に同じ名前がある");
  assertInt(o.teamsPerClass, "FAKE_TEAMS_PER_CLASS", 1, 20);
  assertInt(o.membersMin, "FAKE_MEMBERS_MIN", 1, 10);
  assertInt(o.membersMax, "FAKE_MEMBERS_MAX", 1, 10);
  if (o.membersMin > o.membersMax) throw new Error(`FAKE_MEMBERS_MIN（${o.membersMin}）が FAKE_MEMBERS_MAX（${o.membersMax}）より大きい`);
  if (typeof o.signedInRate !== "number" || !Number.isFinite(o.signedInRate) || o.signedInRate < 0 || o.signedInRate > 1) {
    throw new Error(`FAKE_SIGNED_IN_RATE は 0〜1 の数（受け取った値：${String(o.signedInRate)}）`);
  }
  assertInt(o.seed, "FAKE_SEED", 0, 4294967295);
  assertInt(o.pastOccasions, "FAKE_PAST_OCCASIONS", 0, 1);
  if (o.studentEmail && o.teacherEmail && o.studentEmail.toLowerCase() === o.teacherEmail.toLowerCase()) {
    throw new Error("DEV_STUDENT_EMAIL が DEV_TEACHER_EMAIL と同じ（同じ人を先生と生徒の両方にはできない）");
  }
  return o;
}

/** @param {string | undefined} s @param {string} label @returns {number | undefined} */
function envNumber(s, label) {
  if (s === undefined || s.trim() === "") return undefined;
  const n = Number(s);
  if (Number.isNaN(n)) throw new Error(`${label} が数として読めない（${s}）`);
  return n;
}

/**
 * 環境変数から options を作る。空の値は「未指定」として既定値に任せる。
 * @param {Record<string, string | undefined>} env
 * @returns {FakeOptions}
 */
export function readFakeOptions(env) {
  const nonEmpty = (/** @type {string | undefined} */ s) => (s && s.trim() !== "" ? s.trim() : undefined);
  return resolveOptions({
    teamsPerClass: envNumber(env.FAKE_TEAMS_PER_CLASS, "FAKE_TEAMS_PER_CLASS"),
    membersMin: envNumber(env.FAKE_MEMBERS_MIN, "FAKE_MEMBERS_MIN"),
    membersMax: envNumber(env.FAKE_MEMBERS_MAX, "FAKE_MEMBERS_MAX"),
    signedInRate: envNumber(env.FAKE_SIGNED_IN_RATE, "FAKE_SIGNED_IN_RATE"),
    seed: envNumber(env.FAKE_SEED, "FAKE_SEED"),
    pastOccasions: envNumber(env.FAKE_PAST_OCCASIONS, "FAKE_PAST_OCCASIONS"),
    teacherEmail: nonEmpty(env.DEV_TEACHER_EMAIL),
    teacherName: nonEmpty(env.DEV_TEACHER_NAME),
    studentEmail: nonEmpty(env.DEV_STUDENT_EMAIL),
    studentName: nonEmpty(env.DEV_STUDENT_NAME),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// 乱数（種を固定する）

/** @param {number} seed */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {number} seed */
function makeRandom(seed) {
  const next = mulberry32(seed);
  const int = (/** @type {number} */ min, /** @type {number} */ max) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    chance: (/** @type {number} */ p) => next() < p,
    /** @template T @param {readonly T[]} arr @returns {T} */
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    /** @template T @param {readonly T[]} arr @returns {T[]} */
    shuffle: (arr) => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// 時刻（日本時間）

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 日本時間の日時（+09:00 付きの文字列）から、ミリ秒へ。 @param {string} s */
const ms = (s) => Date.parse(s);

/** ミリ秒から、+09:00 付きの文字列へ。 @param {number} t */
const fmt = (t) => new Date(t + 9 * HOUR).toISOString().slice(0, 19) + "+09:00";

const SNAPSHOT_MS = ms(SNAPSHOT_AT);

// ---------------------------------------------------------------------------------------------------------------------
// 氏名・名前・文の一覧
//
// 姓の一覧には、リポジトリに出てくる氏名（AGENTS.md のチームの 3 人、docs/ と pm/ に出る先生方・関係者、src/lib/mock/ の見本の氏名を含む）の姓を入れない。
// 読みが同じで字が違う姓（異体字・旧字体・別の表記）も避ける。極端に珍しい姓も使わない。足すときも同じ。
// 字の重なりは src/test/fake-data.test.ts が毎回確かめるが、読みの重なりは機械では拾えないので、足すときに自分の目で見る。

const SURNAMES = [
  "宮崎", "谷口", "平野", "加藤", "吉田", "山本", "河野", "小川", "前田", "藤田", "岡田", "後藤", "長谷川", "村上", "近藤", "菊地",
  "坂本", "遠藤", "青木", "藤井", "西村", "福田", "太田", "三浦", "岡本", "松田", "中島", "原田", "竹内", "金子", "和田", "中野",
  "石川", "森", "橋本", "林", "久保", "山崎", "池田", "阿部", "山口", "木村", "井上", "上田", "大野", "宮本", "内田", "杉山",
];

const GIVEN_NAMES = [
  "蓮", "湊", "陽翔", "悠真", "大和", "颯太", "陸", "樹", "海斗", "拓海", "翔太", "健太", "直樹", "和也", "結衣", "陽菜", "凛", "美咲",
  "彩花", "莉子", "優奈", "葵", "咲良", "七海", "花音", "愛", "真央", "あかり", "紗良", "遥", "瑞希", "理央", "千尋", "玲奈", "恵",
  "悠", "駿", "蒼", "慎吾", "大輝", "梨央", "光", "涼", "諒", "歩", "沙織", "友香", "亮介",
];

// 決まった表で必ず入れる、氏名の形のゆれ（乱数では入れない）。どれも架空の氏名で、同姓同名の 2 組は別のチームに置く（H-56 が認めている）。
// 全角スペース・区切りなし・スペース 2 つ・大文字の英字・カタカナの外国の氏名・中黒・長い氏名・旧字体と異体字・サロゲートペア・ひらがなの名。
/** @type {readonly (readonly [string, string])[]} */
const SPECIAL_NAMES = [
  ["space-full", "宮崎　蓮"],
  ["space-full", "吉田　陽菜"],
  ["space-full", "菊地　大輝"],
  ["space-none", "加藤悠真"],
  ["space-none", "前田咲良"],
  ["space-none", "岡田直樹"],
  ["space-double", "中島  拓海"],
  ["latin-upper", "NGUYEN VAN AN"],
  ["latin-upper", "TRAN MINH KHOA"],
  ["latin-upper", "PHAM THI LAN"],
  ["katakana-foreign", "チャン　ミン　クオン"],
  ["katakana-foreign", "ファム　ティ　ホア"],
  ["middle-dot", "マリア・ガルシア"],
  ["long-latin", "NGUYEN THI THANH THUY LINH ANH"],
  ["long-japanese", "ジョナサン　ウィリアムズ"],
  ["variant-taka", "髙田 一輝"],
  ["variant-yamazaki", "山﨑 大地"],
  ["variant-saiki", "齋木 美優"],
  ["variant-hen", "邊見 健"],
  ["variant-yoshida", "\u{20BB7}田 梨花"],
  ["hiragana-given", "村上 ひなた"],
  ["hiragana-given", "池田 さくら"],
  ["same-name", "河野 蒼"],
  ["same-name", "河野 蒼"],
  ["same-name", "小川 結衣"],
  ["same-name", "小川 結衣"],
];

// 先生の氏名（架空）。
const FAKE_TEACHER_NAMES = ["岩崎 恵子", "大塚 浩二"];

// チーム名。カタカナ・英字（大文字で始まる名前と、全部小文字の名前）・記号入り・長い名前を含める。
// 別のクラスに同じ名前を 1 組置く（一意なのはクラスの中だけ：schema.prisma の @@unique([classId, name])）ので、その名前は別に持つ。
const SHARED_TEAM_NAME = "ソラマメ";
const LONG_TEAM_NAME = "みんなで作るやさしい学習支援アプリ開発チーム＠デザインとコードの交差点【二〇二六年度版】";
const TEAM_NAMES = [
  "コトノハ", "Quiet Orchard", "ミライノート", "tiny hedgehog", "R&D★ラボ", "つなぐ屋", "Tidal Notes", "ほしのかけら", "Code×Quilt",
  "ドット絵クラブ", "Pocket Meadow", "ひなたぼっこ", LONG_TEAM_NAME, "Maple Lantern", "夜更かしクラブ", "リンクル", "Green Pebble",
  "みちくさ", "Kotori Lab", "テトラ工房", "たねまき", "Small Steps", "コンパス隊", "ぽかぽか", "Amber Harbor", "うたたね会",
];

// 作品名。大半に入れ、2 チームは未入力（NULL）、60 字以上を 1 つ、英字を 1 つ。
const WORK_TITLES = [
  "学内の落とし物を見つけやすくするWebアプリ", "クラス行事の出欠をまとめる連絡ツール", "ポートフォリオ作成を手伝うテンプレート集",
  "街歩きスタンプラリーのモバイルアプリ", "手書きノートを検索できるようにする学習支援アプリ", "季節の野菜から献立を提案するレシピ共有サイト",
  "自習室の空き状況をリアルタイムで知らせるボード", "ゲーム制作の進捗を見える化するタスク管理", "写真から植物の名前を調べる図鑑アプリ",
  "オンライン読書会の予定調整とメモ共有", "地域の防災マップを作るワークショップ用ツール", "プログラミング入門者向けの練習問題サイト",
  "音楽の練習記録をグラフにするアプリ", "学園祭の模擬店を巡るナビゲーション", "動画の字幕づくりを分担して進めるエディタ",
  "時間割と課題を一画面にまとめるダッシュボード", "ペットの健康記録を家族で共有する日記", "研究室の備品を貸し出し管理するシステム",
  "旅行の持ち物リストを自動で作るサービス", "方言を音声で集めて地図に載せる試み",
];
const LONG_WORK_TITLE =
  "高齢の方も子どもも一緒に楽しめるように、文字の大きさ・色の組み合わせ・操作の手順を細かく調整できる、地域のお祭りの案内と出店情報をまとめたスマートフォン向けのウェブアプリケーション";
const ENGLISH_WORK_TITLE = "A small tool that helps classmates share study notes";

const INTRODUCTIONS = [
  "学校のイベントでは、資料の提出や連絡が人によってばらばらで、担当者が確認に追われる課題があります。",
  "毎年の制作発表では、成果物の保管場所が分散し、後から探し直す手間が大きくなっていました。",
  "新入生が最初につまずく手続きを、画面上の案内だけで終えられるようにしたいと考えました。",
  "身近な困りごとを聞き取り、小さくても毎日使われる道具を作ることを目標にしました。",
  "紙とメッセージアプリで回していた管理を一か所にまとめ、誰がいつ何をしたかを見えるようにします。",
  "作る側だけが分かる便利さではなく、初めて触る人が迷わない画面を目指しました。",
];
const OVERVIEWS = [
  "利用者はスマートフォンからログインし、必要な情報を三回以内の操作で見つけられます。",
  "管理者は一覧画面で状況を確認し、足りない項目だけをまとめて催促できます。",
  "入力した内容は自動で保存され、途中でやめても続きから再開できます。",
  "検索では、ことばの揺れを吸収して近い結果を並べて表示します。",
  "通知は必要なときだけ届くよう、種類ごとにオンとオフを選べます。",
  "画面の色と文字の大きさは、見やすさを優先して三段階から選べます。",
];
const TECH_STACKS = [
  "Next.js / TypeScript / PostgreSQL / Docker",
  "React / Vite / Firebase",
  "Python / FastAPI / SQLite",
  "Unity / C# / GitHub Actions",
  "Flutter / Dart / Supabase",
  "Vue / Nuxt / MySQL",
  "Ruby on Rails / PostgreSQL",
];
const CLOSINGS = [
  "今後は利用者の声をもとに、通知まわりをさらに使いやすくしていきます。",
  "発表会で頂いた意見を取り入れ、残りの期間で操作の流れを見直します。",
  "チームの全員が得意な分野を持ち寄れたことが、いちばんの成果でした。",
  "運用に耐える形まで仕上げることが、次の目標です。",
];
const EXTRA_SECTIONS = [
  ["機能一覧", "ログイン・一覧表示・検索・通知の四つが中心です。管理者向けの集計画面は、最後に追加しました。"],
  ["画面の構成", "トップ画面から、一覧・詳細・設定の三つへ移動できます。どの画面からも二回の操作で戻れます。"],
  ["工夫した点", "入力の途中で戻っても内容が消えないこと、エラー文が次の行動を示していることを、特に確認しました。"],
  ["役割分担", "設計と画面を二人、データの設計と実装を二人で担当し、毎週のふりかえりで分担を見直しました。"],
  ["今後の予定", "利用者を増やす前に、権限の確認と、障害が起きたときの連絡手順を整えます。"],
];

const COMMENT_BODIES = [
  "発表の流れが分かりやすく、課題の説明に納得できました。",
  "デモの操作がスムーズで、実際に使ってみたくなりました。",
  "画面の色づかいが落ち着いていて見やすかったです。",
  "ユーザーの声をどのように集めたのか、もう少し詳しく聞きたいです。",
  "スマートフォンでの表示も確認していますか？",
  "役割分担が明確で、チームの雰囲気が伝わりました。",
  "今後の展開が楽しみです。",
  "検索の精度をどのように評価したのか教えてください。",
  "最初の課題設定がとても身近で、共感しました。",
  "エラーが出たときの案内が親切で、細かい配慮を感じました。",
  "もう少しだけ、技術的に苦労した点を聞いてみたいです。",
  "スライドの文字が少し小さく感じました。",
  "実際に使った人の感想があると、さらに説得力が増すと思います。",
  "デザインの統一感があり、完成度が高いと感じました。",
  "データの保存先や、個人情報の扱いはどう考えていますか。",
  "質疑の受け答えが丁寧で、よく準備されていると思いました。",
];
const REPLY_BODIES = [
  "ありがとうございます。次の改善で取り入れます。",
  "スマートフォンでも確認済みです。細かい崩れは引き続き直します。",
  "聞き取りは授業の合間に、十人ほどへ行いました。",
  "ご指摘のとおりです。スライドの文字を大きくします。",
  "個人情報は最小限に絞り、保存先は学内に限る方針です。",
  "質問ありがとうございます。詳しくは概要集にも書いたので、あわせてご覧ください。",
];
const NEWLINE_COMMENT = "良かった点：\n・課題の切り出し方\n・デモの見せ方\n気になった点：\n・提出後の通知のしかた";
const EMOJI_COMMENTS = ["とても良かったです\u{1F44D}", "発表お疲れさまでした\u{1F389} 次も楽しみにしています"];

// 2000 字に近い本文（上限は 2000 字。UTF-16 の単位）。文の区切りで切る。
function nearLimitBody() {
  let s = "";
  let i = 0;
  while (true) {
    const sentence = `${COMMENT_BODIES[i % COMMENT_BODIES.length]}`;
    if (s.length + sentence.length > 1990) break;
    s += sentence;
    i++;
  }
  return s;
}

// A4 からはみ出す長さの文。
function overflowBody() {
  let s = "";
  for (let i = 0; i < 60; i++) s += OVERVIEWS[i % OVERVIEWS.length];
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// URL

const URL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

// 長い URL の折り返しを見るため、本物と同じくらいの長さ（44 字）にする。FAKE で始め、実在の資料と偶然重ならないようにする。
/** @param {ReturnType<typeof makeRandom>} r @param {"presentation" | "document"} kind */
function fakeUrl(r, kind) {
  let id = "FAKE";
  for (let i = 0; i < 40; i++) id += URL_CHARS[r.int(0, URL_CHARS.length - 1)];
  return `https://docs.google.com/${kind}/d/${id}/edit`;
}

// ---------------------------------------------------------------------------------------------------------------------
// 計画の本体

/**
 * 入れるもの全部を、キーでつないだ JS のオブジェクトとして返す。配列の並びが、書き込む順番（採番の順）になる。
 * @param {Partial<FakeOptions>} [input]
 */
export function buildPlan(input = {}) {
  const o = resolveOptions(input);
  const r = makeRandom(o.seed);
  const past = o.pastOccasions === 1;

  // 1. 先生（本番は運用の開始時に SQL で入れる行）。DEV_TEACHER_EMAIL の 1 人（あれば）と、架空の先生 2 人。
  /** @type {{ key: string, email: string, name: string, role: "teacher", isDev: boolean }[]} */
  const teachers = [];
  if (o.teacherEmail) teachers.push({ key: "teacher-dev", email: o.teacherEmail, name: o.teacherName || "開発用の先生", role: "teacher", isDev: true });
  FAKE_TEACHER_NAMES.forEach((name, i) => teachers.push({ key: `teacher-${i + 1}`, email: `fake.teacher.${i + 1}@example.invalid`, name, role: "teacher", isDev: false }));

  // 2. 年度の開始（SC-19 と同じ形）。年度 1 つ・クラス・4 発表会・各発表会の定番の枠。2025 年度などの過年度は入れない（本番には無い）。
  const classes = o.classNames.map((name) => ({ key: `class-${name}`, name }));
  const occasionKey = (/** @type {string} */ kind) => `occ-${kind}`;
  const slotKey = (/** @type {string} */ kind, /** @type {string} */ slotType) => `slot-${kind}-${slotType}`;

  // 3. 先生が発表会を整える（SC-04・SC-05 の操作で作れる値）。
  const D = {
    designDate: "2026-10-15",
    designSummaryDeadline: "2026-10-09T23:59:00+09:00",
    designPresentationDeadline: "2026-10-14T23:59:00+09:00",
    prototypeDate: "2026-12-18",
    prototypeSummaryDeadline: "2026-12-08T17:00:00+09:00",
    prototypePresentationDeadline: "2026-12-15T17:00:00+09:00",
  };
  const occasions = EVENT_KINDS.map((kind) => {
    let eventDate = null;
    let isPublished = false;
    if (kind === "設計" && past) {
      eventDate = D.designDate;
      isPublished = true;
    }
    if (kind === "試作") eventDate = D.prototypeDate;
    return { key: occasionKey(kind), kind, eventDate, isPublished };
  });
  /** @param {string} kind @param {string} slotType @returns {string | null} */
  const standardDeadline = (kind, slotType) => {
    if (kind === "設計" && past) return slotType === "概要" ? D.designSummaryDeadline : D.designPresentationDeadline;
    if (kind === "試作") return slotType === "概要" ? D.prototypeSummaryDeadline : D.prototypePresentationDeadline;
    return null;
  };
  /** @type {{ key: string, occasionKey: string, slotType: string, isRequired: boolean, deadline: string | null, templateUrl: string | null }[]} */
  const slots = [];
  // 年度の開始が、4 発表会ぶんの定番の枠を先に作る。そのあとで先生が枠を足す（採番の順を本番に合わせる）。
  for (const kind of EVENT_KINDS) {
    for (const s of STANDARD_SLOTS) {
      slots.push({ key: slotKey(kind, s.slotType), occasionKey: occasionKey(kind), slotType: s.slotType, isRequired: s.isRequired, deadline: standardDeadline(kind, s.slotType), templateUrl: null });
    }
  }
  if (past) {
    slots.push({
      key: slotKey("設計", "設計書"),
      occasionKey: occasionKey("設計"),
      slotType: "設計書",
      isRequired: false,
      deadline: D.designSummaryDeadline,
      templateUrl: fakeUrl(r, "document"),
    });
  }

  // 4. チームとメンバー（SC-13。クラスごとに、作成の順に）。
  const used = new Set(SPECIAL_NAMES.map(([, name]) => name));
  const freshName = () => {
    for (let i = 0; i < 100_000; i++) {
      const name = `${r.pick(SURNAMES)} ${r.pick(GIVEN_NAMES)}`;
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
    throw new Error("氏名の組み合わせが足りない");
  };

  // 一覧から取る名前を、通し番号の順に割り当てる（共有の名前の 2 チームは飛ばす）。
  let poolIndex = 0;
  let fallbackIndex = 0;
  const nextTeamName = () => (poolIndex < TEAM_NAMES.length ? TEAM_NAMES[poolIndex++] : `サンプルチーム ${String(++fallbackIndex).padStart(2, "0")}`);

  /** @type {{ key: string, classKey: string, className: string, name: string, workTitle: string | null, members: PlanMember[], leaderKey: string }[]} */
  const teams = [];
  let teamIndex = 0;
  classes.forEach((klass, classIndex) => {
    for (let t = 0; t < o.teamsPerClass; t++) {
      const key = `team-${klass.name}-${t + 1}`;
      const shared = classes.length >= 2 && t === 0 && classIndex < 2;
      const name = shared ? SHARED_TEAM_NAME : nextTeamName();
      let workTitle = WORK_TITLES[teamIndex % WORK_TITLES.length];
      if (teamIndex === 5) workTitle = LONG_WORK_TITLE;
      if (teamIndex === 7) workTitle = ENGLISH_WORK_TITLE;
      /** @type {string | null} */
      let work = workTitle;
      if (teamIndex === 3 || teamIndex === 11) work = null;
      const size = r.int(o.membersMin, o.membersMax);
      teams.push({ key, classKey: klass.key, className: klass.name, name, workTitle: work, members: Array.from({ length: size }, (_, m) => ({ key: `${key}-m${m + 1}`, name: freshName(), userKey: null, linked: false })), leaderKey: "" });
      teamIndex++;
    }
  });

  // 開発者が生徒として見るために、IG21（無ければ最初のクラス）の 1 チーム目の最後のメンバーを、サインインも結びつけもしないまま空けておく。
  const reservedTeam = teams.find((t) => t.className === "IG21") ?? teams[0];
  if (reservedTeam.members.length < 2 && o.membersMax >= 2) {
    reservedTeam.members.push({ key: `${reservedTeam.key}-m${reservedTeam.members.length + 1}`, name: freshName(), userKey: null, linked: false });
  }
  const reservedMember = reservedTeam.members.length >= 2 ? reservedTeam.members[reservedTeam.members.length - 1] : null;

  // 氏名の形のゆれを、決まった人数だけ入れる。入れる位置は、種で決まる並べ替えの順。同姓同名の 2 組は別のチームにする。
  const slotsForNames = r.shuffle(teams.flatMap((t, ti) => t.members.map((m, mi) => ({ ti, mi }))).filter(({ ti, mi }) => !(teams[ti] === reservedTeam && teams[ti].members[mi] === reservedMember)));
  /** @type {{ memberKey: string, form: string }[]} */
  const nameForms = [];
  /** @type {Map<string, number>} */
  const firstTeamOfName = new Map();
  for (const [form, name] of SPECIAL_NAMES) {
    if (slotsForNames.length === 0) break;
    let pickAt = 0;
    if (form === "same-name" && firstTeamOfName.has(name)) {
      pickAt = slotsForNames.findIndex(({ ti }) => ti !== firstTeamOfName.get(name));
      if (pickAt === -1) continue;
    }
    const [{ ti, mi }] = slotsForNames.splice(pickAt, 1);
    teams[ti].members[mi].name = name;
    nameForms.push({ memberKey: teams[ti].members[mi].key, form });
    if (form === "same-name" && !firstTeamOfName.has(name)) firstTeamOfName.set(name, ti);
  }

  // リーダーは全チームに指定する（画面が必須：CreateTeamForm）。
  for (const t of teams) t.leaderKey = r.pick(t.members).key;

  // 1 チームだけ、全チームを作ったあとにメンバーを 1 人足す（SC-14 の追加）。そのメンバーの ID だけ飛ぶので、ID 順の並びを確かめられる。
  const addedTeam = teams[Math.min(1, teams.length - 1)];
  const addedMember = { key: `${addedTeam.key}-added`, teamKey: addedTeam.key, name: freshName() };

  // 5. 生徒のサインイン。サインイン済みの生徒だけ users の行を作る（本番は、前もって入れない）。
  // 6. 結びつけ（デモ環境では SQL）。メンバーが 1 人も結びついていないチームを 1 つ作る（最後のチーム。空けておいたチームは避ける）。
  const unlinkedTeam = teams.length >= 2 ? (teams[teams.length - 1] !== reservedTeam ? teams[teams.length - 1] : teams[teams.length - 2]) : null;
  /** @type {{ key: string, email: string, name: string, role: "student", isDev: boolean }[]} */
  const students = [];
  let studentNumber = 0;
  const newStudent = (/** @type {string} */ name) => {
    studentNumber++;
    const user = { key: `user-student-${String(studentNumber).padStart(3, "0")}`, email: `fake.student.${String(studentNumber).padStart(3, "0")}@example.invalid`, name, role: /** @type {const} */ ("student"), isDev: false };
    students.push(user);
    return user;
  };
  for (const t of teams) {
    t.members.forEach((m, i) => {
      if (m === reservedMember) return;
      const forced = t !== unlinkedTeam && i === 0;
      const signedIn = forced || r.chance(o.signedInRate);
      if (!signedIn) return;
      const user = newStudent(m.name);
      m.userKey = user.key;
      m.linked = t !== unlinkedTeam && (forced || r.chance(0.9));
    });
  }
  // どのチームにも属さない生徒（ほかの学年など）。
  for (let i = 0; i < 3; i++) newStudent(freshName());

  // users.name は Google のフルネーム、team_members.name は先生が打った文字。本番で必ず食い違うので、結びついた 5 人はわざと変える。
  const googleName = (/** @type {string} */ name) => {
    const swapped = name.replaceAll("髙", "高").replaceAll("﨑", "崎").replaceAll("齋", "斎").replaceAll("邊", "辺").replaceAll("\u{20BB7}", "吉");
    if (swapped !== name) return swapped;
    if (/^[A-Z]+( [A-Z]+)+$/.test(name)) return name.split(" ").map((w) => w[0] + w.slice(1).toLowerCase()).join(" ");
    if (name.includes(" ") && !name.includes("  ")) return name.replace(" ", "");
    return null;
  };
  const formOrder = new Map(nameForms.map((f, i) => [f.memberKey, i]));
  const linkedMembers = teams.flatMap((t) => t.members).filter((m) => m.linked);
  linkedMembers.sort((a, b) => (formOrder.get(a.key) ?? 1e9) - (formOrder.get(b.key) ?? 1e9));
  let renamed = 0;
  /** @type {string[]} */
  const mismatchedMemberKeys = [];
  for (const m of linkedMembers) {
    if (renamed >= 5) break;
    const g = googleName(m.name);
    if (g === null || g === m.name) continue;
    const user = students.find((u) => u.key === m.userKey);
    if (!user) continue;
    user.name = g;
    mismatchedMemberKeys.push(m.key);
    renamed++;
  }

  // サインイン済みで、結びついていない生徒のうち 1 人は、アドレスの大文字小文字だけ違う形にする（結びつけの SQL の「表記違い」の練習用）。
  const unlinkedSignedIn = teams.flatMap((t) => t.members).filter((m) => m.userKey && !m.linked);
  if (unlinkedSignedIn.length > 0) {
    const user = students.find((u) => u.key === unlinkedSignedIn[0].userKey);
    if (user) user.email = user.email.replace(/^fake\.student\./, "Fake.Student.");
  }

  // 自分のアカウントで生徒として見る（DEV_STUDENT_EMAIL があるときだけ）。本番ではサインインで作られる行を、開発のために先に作る。
  /** @type {{ key: string, email: string, name: string, role: "student", isDev: boolean } | null} */
  let devStudent = null;
  if (o.studentEmail) {
    if (!reservedMember) throw new Error("DEV_STUDENT_EMAIL を使うには、IG21 の 1 チーム目にメンバーが 2 人以上要る（FAKE_MEMBERS_MAX を 2 以上にする）");
    devStudent = { key: "user-student-dev", email: o.studentEmail, name: o.studentName || "開発用の生徒", role: "student", isDev: true };
    reservedMember.userKey = devStudent.key;
    reservedMember.linked = true;
  }
  const users = [...teachers, ...students, ...(devStudent ? [devStudent] : [])];

  // 各チームの発表を、4 発表会ぶん作る（createTeam と同じ）。発表順は、設計だけ 1〜n。
  const teamOrder = r.shuffle(teams.map((t) => t.key));
  /** @type {{ key: string, teamKey: string, occasionKey: string, displayOrder: number | null }[]} */
  const presentations = [];
  for (const t of teams) {
    for (const occ of occasions) {
      const designOrder = occ.kind === "設計" && past ? teamOrder.indexOf(t.key) + 1 : null;
      presentations.push({ key: `pres-${t.key}-${occ.kind}`, teamKey: t.key, occasionKey: occ.key, displayOrder: designOrder });
    }
  }

  // 7. 提出と概要。結びついた生徒がいるチームだけが出せる（submissions.ts・summaries.ts の決まり）。概要枠には submissions の行を作らない。
  const linkedTeams = teams.filter((t) => t.members.some((m) => m.linked));
  /** @type {{ teamKey: string, slotKey: string, url: string, firstSubmittedAt: string, lastSubmittedAt: string }[]} */
  const submissions = [];
  /** @type {PlanSummary[]} */
  const summaries = [];
  const share = (/** @type {number} */ p) => Math.round(teams.length * p);
  const between = (/** @type {number} */ a, /** @type {number} */ b) => Math.round((a + r.next() * (b - a)) / MINUTE) * MINUTE;

  // 資料を出した種類ごとの時刻の作り方。
  /**
   * @param {"normal" | "late" | "beforeReplace" | "afterReplace"} kind
   * @param {{ start: number, deadline: number, lateEnd: number }} w
   */
  const submissionTimes = (kind, w) => {
    if (kind === "late") {
      const first = between(w.deadline + 10 * MINUTE, w.lateEnd);
      return [first, first];
    }
    if (kind === "afterReplace") {
      const first = between(w.start, w.deadline - DAY);
      return [first, between(w.deadline + HOUR, w.lateEnd)];
    }
    if (kind === "beforeReplace") {
      const first = between(w.start, w.deadline - 4 * DAY);
      return [first, between(first + 2 * HOUR, w.deadline - HOUR)];
    }
    const first = between(w.start, w.deadline - 6 * HOUR);
    return [first, first];
  };

  /** @param {typeof linkedTeams} pool @param {number} count @param {string} slot @param {("normal" | "late" | "beforeReplace" | "afterReplace")[]} kinds @param {"presentation" | "document"} urlKind @param {{ start: number, deadline: number, lateEnd: number }} w */
  const addSubmissions = (pool, count, slot, kinds, urlKind, w) => {
    const chosen = r.shuffle(pool).slice(0, Math.min(count, pool.length));
    chosen.forEach((t, i) => {
      const [first, last] = submissionTimes(kinds[i] ?? "normal", w);
      submissions.push({ teamKey: t.key, slotKey: slot, url: fakeUrl(r, urlKind), firstSubmittedAt: fmt(first), lastSubmittedAt: fmt(last) });
    });
  };

  // 概要の本文を組む。
  /** @param {number} extraCount @param {boolean} long */
  const summaryBody = (extraCount, long) => {
    const field = (/** @type {readonly string[]} */ pool) => (r.chance(0.12) ? null : r.pick(pool));
    const extras = r.shuffle(EXTRA_SECTIONS).slice(0, extraCount).map(([heading, body]) => ({ heading, body }));
    return {
      introduction: r.pick(INTRODUCTIONS),
      workOverview: long ? overflowBody() : field(OVERVIEWS) ?? r.pick(OVERVIEWS),
      techStack: field(TECH_STACKS),
      closing: field(CLOSINGS),
      extraSections: extras,
    };
  };

  /** @param {number} count @returns {PlanImage[]} */
  const makeImages = (count) => {
    /** @type {PlanImage[]} */
    const images = [];
    const color = () => /** @type {[number, number, number]} */ ([r.int(60, 220), r.int(60, 220), r.int(60, 220)]);
    // 位置と大きさは A4（595×842pt）の中。
    images.push({ widthPx: 1200, heightPx: 675, color: color(), x: 36, y: 420, width: 240, height: 135 });
    if (count >= 2) images.push({ widthPx: 900, heightPx: 1200, color: color(), x: 300, y: 420, width: 180, height: 240 });
    return images;
  };

  /** @param {string} occKey @param {typeof linkedTeams} pool @param {number} count @param {string} kindOfLate @param {{ start: number, deadline: number, lateEnd: number }} w @param {boolean} withExtrasAndImages */
  const addSummaries = (occKey, pool, count, kindOfLate, w, withExtrasAndImages) => {
    const chosen = r.shuffle(pool).slice(0, Math.min(count, pool.length));
    const imageTeams = new Set(withExtrasAndImages ? chosen.slice(0, Math.min(6, chosen.length)).map((t) => t.key) : []);
    chosen.forEach((t, i) => {
      const kind = kindOfLate === "design" && i === 1 ? "late" : i % 5 === 3 ? "beforeReplace" : "normal";
      const [first, last] = submissionTimes(kind === "late" ? "late" : kind === "beforeReplace" ? "beforeReplace" : "normal", w);
      const imageIndex = [...imageTeams].indexOf(t.key);
      summaries.push({
        teamKey: t.key,
        occasionKey: occKey,
        ...summaryBody(withExtrasAndImages ? i % 3 : (i % 2), withExtrasAndImages && i === 0),
        firstSubmittedAt: fmt(first),
        lastSubmittedAt: fmt(last),
        images: imageIndex >= 0 ? makeImages(imageIndex % 2 === 1 ? 2 : 1) : [],
      });
    });
  };

  if (past) {
    const ds = ms(D.designSummaryDeadline);
    const dp = ms(D.designPresentationDeadline);
    const event = ms("2026-10-15T10:00:00+09:00");
    // プレゼン資料：20 チーム中 18。締切後の初回提出 2・締切後の差し替え 1・締切前の差し替え 3。
    addSubmissions(linkedTeams, share(0.9), slotKey("設計", "プレゼン資料"), ["late", "late", "afterReplace", "beforeReplace", "beforeReplace", "beforeReplace"], "presentation", { start: ms("2026-10-01T09:00:00+09:00"), deadline: dp, lateEnd: event });
    // 設計書（任意の枠）：半分ほど。
    addSubmissions(linkedTeams, share(0.5), slotKey("設計", "設計書"), ["late", "afterReplace"], "document", { start: ms("2026-10-01T09:00:00+09:00"), deadline: ds, lateEnd: ms("2026-10-14T18:00:00+09:00") });
    // 概要：19 チーム。締切後 1。
    addSummaries(occasionKey("設計"), linkedTeams, share(0.95), "design", { start: ms("2026-10-01T09:00:00+09:00"), deadline: ds, lateEnd: ms("2026-10-14T18:00:00+09:00") }, true);
  }
  // 試作：固定の時点より前（12/01〜12/06）に置く。締切（12/08・12/15）はまだ先。
  // 時刻の作り方の上では、固定の時点を「締切」として扱い、それより前に収める。
  const prototypeWindow = { start: ms("2026-12-01T09:00:00+09:00"), deadline: SNAPSHOT_MS, lateEnd: SNAPSHOT_MS };
  addSummaries(occasionKey("試作"), linkedTeams, share(0.5), "prototype", prototypeWindow, false);
  addSubmissions(linkedTeams, share(0.2), slotKey("試作", "プレゼン資料"), [], "presentation", prototypeWindow);

  // 9. 公開とコメント（設計だけ）。公開前の試作には作らない（先生と自チームだけが書け、見え方の確かめにならない）。
  /** @type {PlanComment[]} */
  const comments = [];
  /** @type {{ commentKey: string, userKey: string }[]} */
  const commentLikes = [];
  /** @type {{ teamKey: string, occasionKey: string, userKey: string }[]} */
  const presentationLikes = [];

  if (past && teams.length > 0) {
    const designStart = ms("2026-10-15T13:00:00+09:00");
    const designEnd = ms("2026-10-17T20:00:00+09:00");
    const replyCap = ms("2026-10-17T23:30:00+09:00");
    const total = teams.length * 5;
    const replyCount = Math.round(total * 0.3);
    const topCount = total - replyCount;
    // 開発者本人のアカウント（DEV_TEACHER_EMAIL・DEV_STUDENT_EMAIL）は、乱数を使う処理に入れない。入れると、設定の有無でデータ全体が変わる。
    const fakeTeachers = teachers.filter((t) => !t.isDev);
    const teamPool = r.shuffle(teams);
    /** @type {{ index: number, team: (typeof teams)[number], userKey: string, parentIndex: number | null, at: number, body: string, edited: boolean, deleted: boolean }[]} */
    const draft = [];
    for (let i = 0; i < topCount; i++) {
      // 数の偏りを作る：一部の発表にコメントが集まり、0 件の発表もある。
      const team = teamPool[Math.floor(Math.pow(r.next(), 1.6) * teamPool.length)];
      const isTeacher = r.chance(0.25);
      const userKey = isTeacher ? r.pick(fakeTeachers).key : r.pick(students).key;
      draft.push({ index: draft.length, team, userKey, parentIndex: null, at: between(designStart, designEnd), body: r.pick(COMMENT_BODIES), edited: false, deleted: false });
    }
    for (let i = 0; i < replyCount; i++) {
      const parent = draft[r.int(0, topCount - 1)];
      // 返信は、先生か自チームの生徒（結びついた人）だけが書ける。親は最上位のコメント。
      const ownLinked = parent.team.members.filter((m) => m.linked && m.userKey && m.userKey !== devStudent?.key).map((m) => /** @type {string} */ (m.userKey));
      const candidates = [...fakeTeachers.map((t) => t.key), ...ownLinked];
      draft.push({ index: draft.length, team: parent.team, userKey: r.pick(candidates), parentIndex: parent.index, at: Math.min(replyCap, parent.at + between(5 * MINUTE, 6 * HOUR)), body: r.pick(REPLY_BODIES), edited: false, deleted: false });
      const last = draft[draft.length - 1];
      if (last.at <= parent.at) last.at = parent.at + 5 * MINUTE;
    }
    const hasReply = (/** @type {number} */ i) => draft.some((d) => d.parentIndex === i);
    // 削除：返信が残る親を 1 件、返信の無い最上位を 1 件、返信を 1 件。
    const deletedParent = draft.slice(0, topCount).find((d) => hasReply(d.index));
    if (deletedParent) deletedParent.deleted = true;
    const deletedTop = draft.slice(0, topCount).find((d) => !d.deleted && !hasReply(d.index));
    if (deletedTop) deletedTop.deleted = true;
    const deletedReply = draft.slice(topCount).find((d) => d.parentIndex !== deletedParent?.index);
    if (deletedReply) deletedReply.deleted = true;
    // 特別な本文（最上位で、削除されていないもの）：2000 字近い 1 件・改行を含む 1 件・絵文字 2 件。
    const plainTops = draft.slice(0, topCount).filter((d) => !d.deleted);
    const specialBodies = [nearLimitBody(), NEWLINE_COMMENT, ...EMOJI_COMMENTS];
    specialBodies.forEach((body, i) => {
      if (plainTops[i]) plainTops[i].body = body;
    });
    // 編集済み 5%（削除済みは除く）。
    const editable = r.shuffle(draft.filter((d) => !d.deleted));
    editable.slice(0, Math.max(1, Math.round(total * 0.05))).forEach((d) => (d.edited = true));

    const sorted = [...draft].sort((a, b) => a.at - b.at || a.index - b.index);
    const keyOf = (/** @type {number} */ i) => `comment-${String(i + 1).padStart(3, "0")}`;
    for (const d of sorted) {
      comments.push({
        key: keyOf(d.index),
        teamKey: d.team.key,
        occasionKey: occasionKey("設計"),
        userKey: d.userKey,
        parentKey: d.parentIndex === null ? null : keyOf(d.parentIndex),
        body: d.body,
        createdAt: fmt(d.at),
        editedAt: d.edited ? fmt(Math.min(SNAPSHOT_MS, d.at + between(10 * MINUTE, 3 * HOUR))) : null,
        isDeleted: d.deleted,
      });
    }
    // 編集の日時は、作成より後（丸めで同じにならないように）。
    for (const c of comments) {
      if (c.editedAt !== null && ms(c.editedAt) <= ms(c.createdAt)) c.editedAt = fmt(ms(c.createdAt) + 10 * MINUTE);
    }

    // いいね。コメントへのいいねは、削除されていないコメントにだけ付ける。発表へのいいねは、1 件あたり約 15% の人。
    const likers = [...fakeTeachers, ...students].map((u) => u.key);
    for (const c of comments) {
      if (c.isDeleted || !r.chance(0.35)) continue;
      for (const userKey of r.shuffle(likers).slice(0, r.int(1, 6))) commentLikes.push({ commentKey: c.key, userKey });
    }
    for (const t of teams) {
      for (const userKey of likers) if (r.chance(0.15)) presentationLikes.push({ teamKey: t.key, occasionKey: occasionKey("設計"), userKey });
    }
  }

  const images = summaries.reduce((n, s) => n + s.images.length, 0);

  return {
    options: o,
    snapshotAt: SNAPSHOT_AT,
    teachers,
    users,
    year: { year: o.year },
    classes,
    occasions,
    slots,
    teams,
    addedMember,
    reservedMemberKey: reservedMember?.key ?? null,
    unlinkedTeamKey: unlinkedTeam?.key ?? null,
    nameForms,
    mismatchedMemberKeys,
    presentations,
    submissions,
    summaries,
    comments,
    commentLikes,
    presentationLikes,
    imageCount: images,
  };
}

/** @typedef {ReturnType<typeof buildPlan>} FakePlan */

/**
 * 計画が入れる行数を、表ごとに数える。書き込んだあとの件数と突き合わせるためと、表示のために使う。
 * @param {FakePlan} plan
 */
export function planCounts(plan) {
  return {
    users: plan.users.length,
    fiscal_years: 1,
    classes: plan.classes.length,
    teams: plan.teams.length,
    team_members: plan.teams.reduce((n, t) => n + t.members.length, 0) + 1,
    works: plan.teams.length,
    event_occasions: plan.occasions.length,
    material_slots: plan.slots.length,
    submissions: plan.submissions.length,
    summaries: plan.summaries.length,
    summary_images: plan.imageCount,
    presentations: plan.presentations.length,
    comments: plan.comments.length,
    presentation_likes: plan.presentationLikes.length,
    comment_likes: plan.commentLikes.length,
  };
}
