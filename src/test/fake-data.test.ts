import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { deleteComment, editComment, MAX_COMMENT_LENGTH, postComment, setCommentLike, setPresentationLike } from "@/lib/data/comments";
import { addMaterialSlot, setOccasionPublished, updateMaterialSlot, updateOccasionDate } from "@/lib/data/slots";
import { submitMaterial } from "@/lib/data/submissions";
import { MAX_EXTRA_SECTIONS, saveSummary } from "@/lib/data/summaries";
import { addMember, createTeam } from "@/lib/data/teams";
import { setDisplayOrders } from "@/lib/data/timetable";
import { EVENT_KINDS as REAL_EVENT_KINDS, setupFiscalYear, type Actor } from "@/lib/data/years";
import { describeDb } from "@/test/describe-db";
import { MAX_SUMMARY_IMAGES } from "@/lib/summary-image-rules";
import { isValidUrl } from "@/lib/url";
import {
  buildPlan,
  EVENT_KINDS,
  NAME_FORMS,
  planCounts,
  readFakeOptions,
  resolveOptions,
  SNAPSHOT_AT,
  STANDARD_SLOTS,
} from "../../scripts/fake-data/plan.mjs";
import { loadImageMaker, writePlan } from "../../scripts/seed-fake.mjs";

// 架空のデータの計画（scripts/fake-data/plan.mjs）を、DB を使わずに確かめる。
// 計画は、データ操作層（検証・認可）を通さずに pg で直接入れるので、画面の決まりに反しない値であることは、ここで守る。
// 計画をデータ操作層の関数に通して成功することは、後半の DB を使うテストで確かめる。

const plan = buildPlan();
const at = (s: string) => Date.parse(s);
const SNAPSHOT = at(SNAPSHOT_AT);
const teamOf = (key: string) => plan.teams.find((t) => t.key === key)!;
const memberOf = (key: string) => plan.teams.flatMap((t) => t.members).find((m) => m.key === key)!;
const userOf = (key: string) => plan.users.find((u) => u.key === key)!;
const slotOf = (key: string) => plan.slots.find((s) => s.key === key)!;
const isLinkedTeam = (teamKey: string) => teamOf(teamKey).members.some((m) => m.linked);

describe("計画の再現性と量", () => {
  it("同じ options で 2 回作ると、まったく同じになる。種を変えると変わる", () => {
    expect(buildPlan()).toEqual(buildPlan());
    expect(buildPlan({ seed: 1 })).not.toEqual(buildPlan({ seed: 2 }));
  });

  it("件数が options どおり（既定は 5 クラス × 4 チーム）", () => {
    expect(plan.classes.map((c) => c.name)).toEqual(["AI21", "BD21", "GS21", "IG21", "IG22"]);
    expect(plan.teams).toHaveLength(20);
    for (const t of plan.teams) {
      expect(t.members.length).toBeGreaterThanOrEqual(3);
      expect(t.members.length).toBeLessThanOrEqual(6);
    }
    expect(plan.presentations).toHaveLength(plan.teams.length * 4);
    expect(plan.occasions.map((o) => o.kind)).toEqual(["企画", "設計", "試作", "最終"]);
    // 定番の枠 4 × 2 と、設計の「設計書」1 つ。
    expect(plan.slots).toHaveLength(9);

    const small = buildPlan({ year: 9890, classNames: ["IG21", "AI21"], teamsPerClass: 2, membersMin: 2, membersMax: 3 });
    expect(small.teams).toHaveLength(4);
    expect(small.presentations).toHaveLength(16);
    expect(small.classes.map((c) => c.name)).toEqual(["IG21", "AI21"]);
  });

  it("表ごとの行数の見積りが、計画の中身と合う", () => {
    const c = planCounts(plan);
    expect(c.teams).toBe(20);
    expect(c.works).toBe(20);
    expect(c.team_members).toBe(plan.teams.reduce((n, t) => n + t.members.length, 0) + 1);
    expect(c.users).toBe(plan.users.length);
    expect(c.comments).toBe(plan.comments.length);
  });

  it("量の変数の範囲を検査する", () => {
    expect(() => resolveOptions({ teamsPerClass: 0 })).toThrow("FAKE_TEAMS_PER_CLASS");
    expect(() => resolveOptions({ teamsPerClass: 21 })).toThrow("FAKE_TEAMS_PER_CLASS");
    expect(() => resolveOptions({ teamsPerClass: 2.5 })).toThrow("FAKE_TEAMS_PER_CLASS");
    expect(() => resolveOptions({ membersMin: 0 })).toThrow("FAKE_MEMBERS_MIN");
    expect(() => resolveOptions({ membersMax: 11 })).toThrow("FAKE_MEMBERS_MAX");
    expect(() => resolveOptions({ membersMin: 5, membersMax: 4 })).toThrow("より大きい");
    expect(() => resolveOptions({ signedInRate: 1.5 })).toThrow("FAKE_SIGNED_IN_RATE");
    expect(() => resolveOptions({ signedInRate: -0.1 })).toThrow("FAKE_SIGNED_IN_RATE");
    expect(() => resolveOptions({ pastOccasions: 2 })).toThrow("FAKE_PAST_OCCASIONS");
    expect(() => resolveOptions({ seed: 1.5 })).toThrow("FAKE_SEED");
    expect(() => resolveOptions({ studentEmail: "A@example.invalid", teacherEmail: "a@example.invalid" })).toThrow("同じ");
  });

  it("環境変数から options を作る。空は既定値、数でない値は投げる", () => {
    expect(readFakeOptions({})).toMatchObject({ teamsPerClass: 4, membersMin: 3, membersMax: 6, signedInRate: 0.8, seed: 20261218, pastOccasions: 1 });
    expect(readFakeOptions({ FAKE_TEAMS_PER_CLASS: "", FAKE_SEED: " " })).toMatchObject({ teamsPerClass: 4, seed: 20261218 });
    expect(readFakeOptions({ FAKE_TEAMS_PER_CLASS: "2", FAKE_MEMBERS_MIN: "1", FAKE_MEMBERS_MAX: "2" })).toMatchObject({ teamsPerClass: 2, membersMin: 1, membersMax: 2 });
    expect(() => readFakeOptions({ FAKE_TEAMS_PER_CLASS: "abc" })).toThrow("数として読めない");
    expect(() => readFakeOptions({ FAKE_TEAMS_PER_CLASS: "99" })).toThrow("FAKE_TEAMS_PER_CLASS");
    expect(readFakeOptions({ DEV_TEACHER_EMAIL: "t@example.invalid", DEV_TEACHER_NAME: "" })).toMatchObject({ teacherEmail: "t@example.invalid" });
  });

  it("発表会の種別と定番の枠が、本物と同じ並び", () => {
    expect([...EVENT_KINDS]).toEqual([...REAL_EVENT_KINDS]);
    expect(STANDARD_SLOTS).toEqual([
      { slotType: "概要", isRequired: true },
      { slotType: "プレゼン資料", isRequired: true },
    ]);
  });
});

describe("アドレスと生徒", () => {
  it("アドレスはすべて @example.invalid で終わり、大文字小文字を無視しても重複しない", () => {
    for (const u of plan.users) expect(u.email.endsWith("@example.invalid")).toBe(true);
    const lower = plan.users.map((u) => u.email.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
  });

  it("1 人の生徒は 1 つのメンバー行にしか結ばれず、結ばれるのは生徒だけ", () => {
    const linked = plan.teams.flatMap((t) => t.members).filter((m) => m.linked);
    const userKeys = linked.map((m) => m.userKey);
    expect(new Set(userKeys).size).toBe(userKeys.length);
    for (const m of linked) {
      expect(m.userKey).not.toBeNull();
      expect(userOf(m.userKey!).role).toBe("student");
    }
    // サインインしていないメンバーに、結びつけは無い。
    for (const m of plan.teams.flatMap((t) => t.members)) if (m.userKey === null) expect(m.linked).toBe(false);
  });

  it("サインイン済みの生徒だけが users の行を持つ（①）。どのチームにも属さない生徒が 3 人", () => {
    const members = plan.teams.flatMap((t) => t.members);
    const signedKeys = new Set(members.flatMap((m) => (m.userKey ? [m.userKey] : [])));
    const students = plan.users.filter((u) => u.role === "student");
    expect(students.filter((u) => !signedKeys.has(u.key))).toHaveLength(3);
    // サインインしていないメンバー（空けておく 1 人を含む）が、少なくとも 1 人は残る。
    expect(members.some((m) => m.userKey === null)).toBe(true);
    // 先生は結びつかない（⑫）。
    for (const m of members) if (m.userKey) expect(userOf(m.userKey).role).toBe("student");
  });

  it("メンバーが 1 人も結びついていないチームが 1 つあり、サインイン済みで結びついていない生徒がいる", () => {
    const unlinked = plan.teams.filter((t) => !isLinkedTeam(t.key));
    expect(unlinked.map((t) => t.key)).toEqual([plan.unlinkedTeamKey]);
    expect(plan.teams.flatMap((t) => t.members).some((m) => m.userKey && !m.linked)).toBe(true);
  });

  it("アドレスが大文字を含むのは 1 人だけで、その人は結びついていない（結びつけの SQL の表記違いの練習用）", () => {
    const mixed = plan.users.filter((u) => u.role === "student" && u.email !== u.email.toLowerCase());
    expect(mixed).toHaveLength(1);
    const member = plan.teams.flatMap((t) => t.members).find((m) => m.userKey === mixed[0].key);
    expect(member).toBeDefined();
    expect(member!.linked).toBe(false);
  });

  it("結びついた生徒のうち 5 人は、users.name とメンバー行の氏名が食い違う（⑪）", () => {
    expect(plan.mismatchedMemberKeys).toHaveLength(5);
    for (const key of plan.mismatchedMemberKeys) {
      const m = memberOf(key);
      expect(m.linked).toBe(true);
      expect(userOf(m.userKey!).name).not.toBe(m.name);
    }
    // それ以外の結びついた生徒は、同じ表記。
    for (const m of plan.teams.flatMap((t) => t.members)) {
      if (m.userKey && !plan.mismatchedMemberKeys.includes(m.key)) expect(userOf(m.userKey).name).toBe(m.name);
    }
  });

  it("リーダーは全チームに指定され、そのチームのメンバー（②）", () => {
    for (const t of plan.teams) expect(t.members.map((m) => m.key)).toContain(t.leaderKey);
  });

  it("後から足すメンバーが 1 人いる（SC-14 の追加）", () => {
    const team = teamOf(plan.addedMember.teamKey);
    expect(team.members.map((m) => m.key)).not.toContain(plan.addedMember.key);
    expect(plan.addedMember.name.trim()).not.toBe("");
  });
});

describe("氏名・チーム名・作品名", () => {
  const allNames = () => [
    ...plan.teams.flatMap((t) => t.members.map((m) => m.name)),
    plan.addedMember.name,
    ...plan.users.map((u) => u.name),
    ...plan.teams.map((t) => t.name),
    ...plan.teams.flatMap((t) => (t.workTitle ? [t.workTitle] : [])),
    ...plan.classes.map((c) => c.name),
  ];

  it("前後に空白が無く、空でなく、\\0 を含まない（画面から入る値と同じ）", () => {
    for (const name of allNames()) {
      expect(name).toBe(name.trim());
      expect(name.length).toBeGreaterThan(0);
      expect(name.includes("\0")).toBe(false);
    }
    expect(plan.users.every((u) => u.name.trim() !== "")).toBe(true);
  });

  it("氏名の形のゆれが、決まった表のとおり 1 件以上ある", () => {
    const forms = new Set(plan.nameForms.map((f) => f.form));
    for (const form of NAME_FORMS) expect(forms.has(form)).toBe(true);
    const count = (form: string) => plan.nameForms.filter((f) => f.form === form).length;
    expect(count("space-full")).toBe(3);
    expect(count("space-none")).toBe(3);
    expect(count("space-double")).toBe(1);
    expect(count("latin-upper")).toBe(3);
    expect(count("katakana-foreign")).toBe(2);
    expect(count("middle-dot")).toBe(1);
    expect(count("hiragana-given")).toBe(2);
    expect(count("same-name")).toBe(4);
  });

  it("氏名の形が、実際の文字に表れている", () => {
    const names = plan.teams.flatMap((t) => t.members.map((m) => m.name));
    const formName = (form: string) => plan.nameForms.filter((f) => f.form === form).map((f) => memberOf(f.memberKey).name);
    for (const n of formName("space-full")) expect(n).toMatch(/^\S+　\S+$/);
    for (const n of formName("space-none")) expect(n).not.toMatch(/\s/);
    expect(formName("space-double")[0]).toMatch(/\S {2}\S/);
    for (const n of formName("latin-upper")) expect(n).toMatch(/^[A-Z]+( [A-Z]+)+$/);
    for (const n of formName("katakana-foreign")) expect(n).toMatch(/^[゠-ヿ　]+$/);
    expect(formName("middle-dot")[0]).toContain("・");
    expect(formName("long-latin")[0].length).toBeGreaterThanOrEqual(25);
    expect(formName("long-japanese")[0].length).toBeGreaterThanOrEqual(9);
    for (const n of formName("hiragana-given")) expect(n.split(" ")[1]).toMatch(/^[぀-ゟ]+$/);
    // 旧字体・異体字・サロゲートペア。
    const joined = names.join("");
    for (const ch of ["髙", "﨑", "齋", "邊", "\u{20BB7}"]) expect(joined).toContain(ch);
    expect([...("\u{20BB7}" as string)]).toHaveLength(1);
    expect("\u{20BB7}".length).toBe(2);
    // 同姓同名の 2 組は、別のチームにいる。
    for (const name of new Set(formName("same-name"))) {
      const teamsWith = plan.teams.filter((t) => t.members.some((m) => m.name === name));
      expect(teamsWith).toHaveLength(2);
    }
  });

  it("チーム名：種類が揃い、クラスの中では一意で、別のクラスに同じ名前が 1 組ある。Cheers は使わない", () => {
    const names = plan.teams.map((t) => t.name);
    expect(names.some((n) => /^[゠-ヿ]+$/.test(n))).toBe(true);
    expect(names.some((n) => /^[A-Z][a-z]+( [A-Za-z]+)*$/.test(n))).toBe(true);
    expect(names.some((n) => /^[a-z]+( [a-z]+)*$/.test(n))).toBe(true);
    expect(names.some((n) => /[&★×]/.test(n))).toBe(true);
    expect(names.some((n) => n.length >= 35 && n.length <= 45)).toBe(true);
    expect(names.some((n) => n.toLowerCase() === "cheers")).toBe(false);
    for (const klass of plan.classes) {
      const inClass = plan.teams.filter((t) => t.classKey === klass.key).map((t) => t.name);
      expect(new Set(inClass).size).toBe(inClass.length);
    }
    const byName = new Map<string, Set<string>>();
    for (const t of plan.teams) byName.set(t.name, (byName.get(t.name) ?? new Set()).add(t.classKey));
    expect([...byName.values()].filter((classes) => classes.size > 1)).toHaveLength(1);
  });

  it("作品名：未入力が 2 チーム、60 字以上が 1 つ、英字が 1 つ", () => {
    const titles = plan.teams.map((t) => t.workTitle);
    expect(titles.filter((t) => t === null)).toHaveLength(2);
    expect(titles.filter((t) => t !== null && t.length >= 60)).toHaveLength(1);
    expect(titles.filter((t) => t !== null && /^[\x20-\x7E]+$/.test(t))).toHaveLength(1);
  });

  it("リポジトリに出てくる氏名の姓を使わない：文書とモックから読み出した姓と、氏名の頭が重ならない", () => {
    // 除く姓そのものをテストに書かない（公開リポジトリ）。文書とモックから、その場で読み出して突き合わせる。
    // 読み出し元ごとに、1 件も読めなければ落ちる（形が変わって空振りになるのを、黙って通さない）。件数だけを見て、姓は出さない。
    const root = process.cwd();
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry);
        return statSync(full).isDirectory() ? walk(full) : full.endsWith(".md") ? [full] : [];
      });
    const read = (file: string) => readFileSync(file, "utf8");
    // 敬称つき：「○○さん」「○○先生」。
    const honorific = (files: string[]) => files.flatMap((f) => [...read(f).matchAll(/([一-龥々]{2,3})(?:さん|先生)/g)].map((m) => m[1]));
    // チームの 3 人は、AGENTS.md の役割分担の表の行頭にも、敬称なしで出る。
    const roleTable = (file: string) => [...read(file).matchAll(/^\| ([一-龥々]{2,3}) \| (?:リーダー|バックエンド|フロントエンド)/gm)].map((m) => m[1]);
    // モック：name・authorName・leaderName・members の行にある、引用符で囲んだ氏名（敬称なし）。「先生」は外し、3 字以上なら頭 2 字を姓とみなす。
    const mockNames = (file: string) =>
      read(file)
        .split("\n")
        .filter((line) => /\b(?:name|authorName|leaderName|members)\b/.test(line))
        .flatMap((line) => [...line.matchAll(/"([一-龥々]{2,6})"/g)].map((m) => m[1].replace(/先生$/, "")))
        .map((name) => (name.length >= 3 ? name.slice(0, 2) : name));
    const sources: Record<string, string[]> = {
      "docs 配下の敬称つき": honorific(walk(join(root, "docs"))),
      "pm 配下の敬称つき": honorific(walk(join(root, "pm"))),
      "AGENTS.md の役割分担の表": roleTable(join(root, "AGENTS.md")),
      "モック teams.ts": mockNames(join(root, "src/lib/mock/teams.ts")),
      "モック users.ts": mockNames(join(root, "src/lib/mock/users.ts")),
      "モック submissions.ts": mockNames(join(root, "src/lib/mock/submissions.ts")),
    };
    const empty = Object.entries(sources).filter(([, found]) => found.length === 0).map(([label]) => label);
    expect(empty).toEqual([]);
    const surnames = new Set(Object.values(sources).flat());
    const people = [...plan.teams.flatMap((t) => t.members.map((m) => m.name)), plan.addedMember.name, ...plan.users.map((u) => u.name)];
    const hits = people.filter((name) => [...surnames].some((s) => name.startsWith(s)));
    expect(hits.length).toBe(0);
  });
});

describe("発表会・資料枠・提出・概要", () => {
  const designSlot = (type: string) => slotOf(`slot-設計-${type}`);
  const protoSlot = (type: string) => slotOf(`slot-試作-${type}`);

  it("発表会の日程と締切：設計と試作だけ入り、企画と最終は未設定。公開は設計だけ", () => {
    const occ = Object.fromEntries(plan.occasions.map((o) => [o.kind, o]));
    expect(occ["設計"]).toMatchObject({ eventDate: "2026-10-15", isPublished: true });
    expect(occ["試作"]).toMatchObject({ eventDate: "2026-12-18", isPublished: false });
    expect(occ["企画"]).toMatchObject({ eventDate: null, isPublished: false });
    expect(occ["最終"]).toMatchObject({ eventDate: null, isPublished: false });
    expect(at(designSlot("概要").deadline!)).toBe(at("2026-10-09T23:59:00+09:00"));
    expect(at(protoSlot("概要").deadline!)).toBe(at("2026-12-08T17:00:00+09:00"));
    expect(at(protoSlot("プレゼン資料").deadline!)).toBe(at("2026-12-15T17:00:00+09:00"));
    expect(slotOf("slot-企画-概要").deadline).toBeNull();
    expect(slotOf("slot-最終-プレゼン資料").deadline).toBeNull();
    // 任意の枠「設計書」は 1 つで、テンプレートの URL は FAKE を含む https。
    const extra = plan.slots.filter((s) => !STANDARD_SLOTS.some((st) => st.slotType === s.slotType));
    expect(extra).toHaveLength(1);
    expect(extra[0]).toMatchObject({ slotType: "設計書", isRequired: false });
    expect(extra[0].templateUrl).toContain("FAKE");
    expect(isValidUrl(extra[0].templateUrl!)).toBe(true);
    // 概要枠は 1 発表会に 1 件。
    for (const o of plan.occasions) expect(plan.slots.filter((s) => s.occasionKey === o.key && s.slotType === "概要")).toHaveLength(1);
  });

  it("概要枠に submissions の行が無い（④）。提出は結びついたメンバーのいるチームだけ（③）", () => {
    for (const s of plan.submissions) {
      expect(slotOf(s.slotKey).slotType).not.toBe("概要");
      expect(isLinkedTeam(s.teamKey)).toBe(true);
    }
    for (const s of plan.summaries) expect(isLinkedTeam(s.teamKey)).toBe(true);
    // 同じ (チーム, 枠) の提出は 1 件。同じ (チーム, 発表会) の概要は 1 件。
    expect(new Set(plan.submissions.map((s) => `${s.teamKey}/${s.slotKey}`)).size).toBe(plan.submissions.length);
    expect(new Set(plan.summaries.map((s) => `${s.teamKey}/${s.occasionKey}`)).size).toBe(plan.summaries.length);
    // どのチームにも提出が無い、結びついていないチーム。
    expect(plan.submissions.some((s) => s.teamKey === plan.unlinkedTeamKey)).toBe(false);
    expect(plan.summaries.some((s) => s.teamKey === plan.unlinkedTeamKey)).toBe(false);
  });

  it("日時はすべて固定の時点以下で、最初の提出 ≦ 最後の提出（⑩）", () => {
    const stamps = [
      ...plan.submissions.map((s) => [s.firstSubmittedAt, s.lastSubmittedAt] as const),
      ...plan.summaries.map((s) => [s.firstSubmittedAt, s.lastSubmittedAt] as const),
    ];
    for (const [first, last] of stamps) {
      expect(first).toMatch(/\+09:00$/);
      expect(at(first)).toBeLessThanOrEqual(at(last));
      expect(at(last)).toBeLessThanOrEqual(SNAPSHOT);
    }
    for (const c of plan.comments) {
      expect(at(c.createdAt)).toBeLessThanOrEqual(SNAPSHOT);
      if (c.editedAt) {
        expect(at(c.editedAt)).toBeGreaterThan(at(c.createdAt));
        expect(at(c.editedAt)).toBeLessThanOrEqual(SNAPSHOT);
      }
    }
  });

  it("プレゼン資料（設計）：20 チーム中 18。締切後の初回 2・締切後の差し替え 1・締切前の差し替え 3", () => {
    const slot = designSlot("プレゼン資料");
    const rows = plan.submissions.filter((s) => s.slotKey === slot.key);
    const deadline = at(slot.deadline!);
    expect(rows).toHaveLength(18);
    expect(rows.filter((s) => at(s.firstSubmittedAt) > deadline)).toHaveLength(2);
    expect(rows.filter((s) => at(s.firstSubmittedAt) <= deadline && at(s.lastSubmittedAt) > deadline)).toHaveLength(1);
    expect(rows.filter((s) => at(s.lastSubmittedAt) <= deadline && s.firstSubmittedAt !== s.lastSubmittedAt)).toHaveLength(3);
  });

  it("URL は https で FAKE を含み、長い", () => {
    expect(plan.submissions.length).toBeGreaterThan(0);
    for (const s of plan.submissions) {
      expect(isValidUrl(s.url)).toBe(true);
      expect(s.url).toContain("FAKE");
      expect(s.url.length).toBeGreaterThanOrEqual(60);
    }
  });

  it("概要（設計）：19 チーム。自由な欄は 0・1・2、A4 を超える長い文が 1、画像は 6 チームで 1〜2 枚、締切後が 1", () => {
    const occ = "occ-設計";
    const rows = plan.summaries.filter((s) => s.occasionKey === occ);
    expect(rows).toHaveLength(19);
    expect(new Set(rows.map((s) => s.extraSections.length))).toEqual(new Set([0, 1, 2]));
    expect(rows.filter((s) => (s.workOverview ?? "").length > 2000)).toHaveLength(1);
    const withImages = rows.filter((s) => s.images.length > 0);
    expect(withImages).toHaveLength(6);
    expect(new Set(withImages.map((s) => s.images.length))).toEqual(new Set([1, 2]));
    const deadline = at(designSlot("概要").deadline!);
    expect(rows.filter((s) => at(s.firstSubmittedAt) > deadline)).toHaveLength(1);
  });

  it("概要（試作）は 10 チーム・プレゼン資料は 4 チーム。12/01〜12/06 に収まる", () => {
    expect(plan.summaries.filter((s) => s.occasionKey === "occ-試作")).toHaveLength(10);
    expect(plan.submissions.filter((s) => s.slotKey === protoSlot("プレゼン資料").key)).toHaveLength(4);
    for (const s of plan.summaries.filter((x) => x.occasionKey === "occ-試作")) {
      expect(at(s.firstSubmittedAt)).toBeGreaterThanOrEqual(at("2026-12-01T00:00:00+09:00"));
    }
  });

  it("概要の本文・画像は、データ操作層の上限の中", () => {
    for (const s of plan.summaries) {
      expect(s.extraSections.length).toBeLessThanOrEqual(MAX_EXTRA_SECTIONS);
      for (const e of s.extraSections) {
        expect(e.heading.trim()).not.toBe("");
        expect(e.heading).toBe(e.heading.trim());
      }
      expect(s.images.length).toBeLessThanOrEqual(MAX_SUMMARY_IMAGES);
      // 全欄が空の保存は、データ操作層が断る。
      const hasBody = [s.introduction, s.workOverview, s.techStack, s.closing].some((v) => v !== null && v.trim() !== "") || s.extraSections.length > 0;
      expect(hasBody).toBe(true);
      for (const v of [s.introduction, s.workOverview, s.techStack, s.closing]) if (v !== null) expect(v).toBe(v.trim());
      for (const img of s.images) {
        // 紙面（A4：595 × 842 pt）の中。
        expect(img.x).toBeGreaterThanOrEqual(0);
        expect(img.y).toBeGreaterThanOrEqual(0);
        expect(img.x + img.width).toBeLessThanOrEqual(595);
        expect(img.y + img.height).toBeLessThanOrEqual(842);
        expect(img.width).toBeGreaterThan(0);
        expect(img.height).toBeGreaterThan(0);
      }
    }
  });

  it("発表順：設計は 1〜20 で重複なし、それ以外は未設定", () => {
    const design = plan.presentations.filter((p) => p.occasionKey === "occ-設計").map((p) => p.displayOrder);
    expect([...design].sort((a, b) => a! - b!)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (const p of plan.presentations.filter((x) => x.occasionKey !== "occ-設計")) expect(p.displayOrder).toBeNull();
    // 各チームに、4 発表会ぶんの発表が 1 件ずつ（createTeam と同じ）。
    for (const t of plan.teams) expect(plan.presentations.filter((p) => p.teamKey === t.key).map((p) => p.occasionKey)).toEqual(plan.occasions.map((o) => o.key));
  });
});

describe("コメントといいね", () => {
  const byKey = new Map(plan.comments.map((c) => [c.key, c]));

  it("約 100 件。設計（公開済み）だけで、試作には作らない（⑤）。label を入れる経路は無い（⑧）", () => {
    expect(plan.comments).toHaveLength(100);
    for (const c of plan.comments) {
      expect(c.occasionKey).toBe("occ-設計");
      expect(plan.occasions.find((o) => o.key === c.occasionKey)!.isPublished).toBe(true);
      expect(Object.keys(c)).not.toContain("label");
    }
  });

  it("本文は 1〜2000 字で前後に空白が無い。2000 字近い 1 件・改行を含む本文・絵文字が入る", () => {
    for (const c of plan.comments) {
      expect(c.body.length).toBeGreaterThan(0);
      expect(c.body.length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH);
      expect(c.body).toBe(c.body.trim());
    }
    expect(plan.comments.filter((c) => c.body.length >= 1900)).toHaveLength(1);
    expect(plan.comments.some((c) => c.body.includes("\n"))).toBe(true);
    expect(plan.comments.filter((c) => c.body.includes("\u{1F44D}") || c.body.includes("\u{1F389}")).length).toBeGreaterThanOrEqual(2);
  });

  it("日時は 10/15 13:00 から 10/17 の間。作成の順に並び、返信は親より後（⑥）", () => {
    const sorted = plan.comments.map((c) => at(c.createdAt));
    expect(sorted).toEqual([...sorted].sort((a, b) => a - b));
    for (const c of plan.comments) {
      expect(at(c.createdAt)).toBeGreaterThanOrEqual(at("2026-10-15T13:00:00+09:00"));
      expect(at(c.createdAt)).toBeLessThan(at("2026-10-18T00:00:00+09:00"));
    }
  });

  it("返信：親は同じ発表の最上位のコメントで、書き手は先生か自チームの結びついた生徒（⑥）", () => {
    const replies = plan.comments.filter((c) => c.parentKey !== null);
    expect(replies).toHaveLength(30);
    for (const c of replies) {
      const parent = byKey.get(c.parentKey!)!;
      expect(parent.parentKey).toBeNull();
      expect(parent.teamKey).toBe(c.teamKey);
      expect(at(parent.createdAt)).toBeLessThan(at(c.createdAt));
      const author = userOf(c.userKey);
      const ownLinked = teamOf(c.teamKey).members.some((m) => m.linked && m.userKey === c.userKey);
      expect(author.role === "teacher" || ownLinked).toBe(true);
    }
    // 返信の親が削除済みなのは、わざと残した 1 件だけ。
    const deletedParents = new Set(replies.filter((c) => byKey.get(c.parentKey!)!.isDeleted).map((c) => c.parentKey));
    expect(deletedParents.size).toBe(1);
  });

  it("編集済み 5%・削除済み 3 件（返信が残る親・最上位・返信）。削除済みは編集済みでない", () => {
    expect(plan.comments.filter((c) => c.editedAt !== null)).toHaveLength(5);
    const deleted = plan.comments.filter((c) => c.isDeleted);
    expect(deleted).toHaveLength(3);
    for (const c of deleted) expect(c.editedAt).toBeNull();
    expect(deleted.some((c) => c.parentKey === null && plan.comments.some((r) => r.parentKey === c.key))).toBe(true);
    expect(deleted.some((c) => c.parentKey === null && !plan.comments.some((r) => r.parentKey === c.key))).toBe(true);
    expect(deleted.some((c) => c.parentKey !== null)).toBe(true);
  });

  it("コメントへのいいねは、削除されていないコメントにだけ付く（⑦）。重複しない", () => {
    expect(plan.commentLikes.length).toBeGreaterThan(0);
    for (const l of plan.commentLikes) expect(byKey.get(l.commentKey)!.isDeleted).toBe(false);
    expect(new Set(plan.commentLikes.map((l) => `${l.commentKey}/${l.userKey}`)).size).toBe(plan.commentLikes.length);
    expect(new Set(plan.presentationLikes.map((l) => `${l.teamKey}/${l.occasionKey}/${l.userKey}`)).size).toBe(plan.presentationLikes.length);
  });

  it("書き手は、先生か、サインイン済みの生徒", () => {
    for (const c of plan.comments) expect(userOf(c.userKey)).toBeDefined();
    expect(plan.comments.some((c) => userOf(c.userKey).role === "teacher")).toBe(true);
    expect(plan.comments.some((c) => userOf(c.userKey).role === "student")).toBe(true);
  });
});

describe("画面から入らない値と、設定による違い", () => {
  it("公開許可（publication_consent）・コメントのラベルは、計画に持たない（⑧）", () => {
    const json = JSON.stringify(plan);
    expect(json).not.toContain("publicationConsent");
    expect(json).not.toContain("consentSetBy");
    expect(json).not.toContain('"label"');
  });

  it("FAKE_PAST_OCCASIONS=0 なら、設計書発表会のデータを入れず、日程も未設定のまま（本番どおり）", () => {
    const p = buildPlan({ pastOccasions: 0 });
    expect(p.comments).toHaveLength(0);
    expect(p.commentLikes).toHaveLength(0);
    expect(p.presentationLikes).toHaveLength(0);
    expect(p.slots).toHaveLength(8);
    expect(p.occasions.find((o) => o.kind === "設計")).toMatchObject({ eventDate: null, isPublished: false });
    expect(p.presentations.every((x) => x.displayOrder === null)).toBe(true);
    expect(p.submissions.every((s) => s.slotKey.startsWith("slot-試作-"))).toBe(true);
    expect(p.summaries.every((s) => s.occasionKey === "occ-試作")).toBe(true);
  });

  it("DEV_TEACHER_EMAIL があれば先生の先頭に入り、無くても架空の先生が 2 人いる", () => {
    expect(plan.teachers).toHaveLength(2);
    const p = buildPlan({ teacherEmail: "someone@example.invalid", teacherName: "" });
    expect(p.teachers[0]).toMatchObject({ email: "someone@example.invalid", isDev: true, name: "開発用の先生" });
    expect(p.teachers).toHaveLength(3);
  });

  it("開発者本人のアカウントは、データ全体を変えない（乱数に入れない）", () => {
    const withDev = buildPlan({ teacherEmail: "t@example.invalid", studentEmail: "s@example.invalid" });
    expect(withDev.teams.map((t) => t.members.map((m) => m.name))).toEqual(plan.teams.map((t) => t.members.map((m) => m.name)));
    expect(withDev.submissions).toEqual(plan.submissions);
    expect(withDev.summaries).toEqual(plan.summaries);
    expect(withDev.comments).toEqual(plan.comments);
    expect(withDev.presentationLikes).toEqual(plan.presentationLikes);
  });

  it("DEV_STUDENT_EMAIL があれば、IG21 の 1 チーム目の、空けておいたメンバーに結ばれる（⑬）", () => {
    const p = buildPlan({ studentEmail: "student@example.invalid", studentName: "" });
    const team = p.teams.find((t) => t.className === "IG21")!;
    const reserved = team.members.find((m) => m.key === p.reservedMemberKey)!;
    expect(team.key).toBe("team-IG21-1");
    expect(reserved.linked).toBe(true);
    expect(p.users.find((u) => u.key === reserved.userKey)).toMatchObject({ email: "student@example.invalid", role: "student", name: "開発用の生徒" });
    // 設定が無いときは、そのメンバーはサインインしていない。
    expect(plan.teams.flatMap((t) => t.members).find((m) => m.key === plan.reservedMemberKey)).toMatchObject({ userKey: null, linked: false });
    // 空けておくメンバーは、人数に数える（チームの人数は 3〜6 の範囲に収まる）。
    expect(team.members.length).toBeLessThanOrEqual(6);
  });

  it("メンバーが 1 人しか置けない設定では、DEV_STUDENT_EMAIL は投げる", () => {
    expect(() => buildPlan({ membersMin: 1, membersMax: 1, studentEmail: "student@example.invalid" })).toThrow("2 人以上");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// DB を使う部分。各テストはトランザクションの中で動かし、最後に取り消す（comments.test.ts と同じ流儀）。

type Db = Parameters<typeof createTeam>[0] &
  Parameters<typeof setupFiscalYear>[0] &
  Parameters<typeof addMaterialSlot>[0] &
  Parameters<typeof submitMaterial>[0] &
  Parameters<typeof saveSummary>[0] &
  Parameters<typeof setDisplayOrders>[0] &
  Parameters<typeof postComment>[0] &
  Pick<PrismaClient, "user" | "teamMember" | "team" | "presentation" | "eventOccasion" | "materialSlot" | "schoolClass" | "$transaction">;

class Rollback extends Error {}

let prisma: PrismaClient;

beforeAll(() => {
  if (!process.env.DATABASE_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 10 }) });
});

afterAll(async () => {
  await prisma?.$disconnect();
});

// 呼び出しが数百回になるので、対話的なトランザクションの待ち時間の上限（既定 5 秒）を広げる。
async function inTransaction(fn: (db: Db) => Promise<void>, isolationLevel?: "RepeatableRead") {
  try {
    await prisma.$transaction(
      async (tx) => {
        await fn(tx as unknown as Db);
        throw new Rollback();
      },
      { timeout: 120_000, maxWait: 20_000, ...(isolationLevel ? { isolationLevel } : {}) },
    );
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

const TABLES = Object.keys(planCounts(plan));

describeDb("計画を、データ操作層の関数に通す（検証・認可を通っても同じ値が入る）", () => {
  it(
    "年度の開始から、チーム・提出・概要・発表順・コメント・いいねまで、すべて成功し、行数が計画と同じ",
    async () => {
      const small = buildPlan({ year: 9891, classNames: ["IG21", "AI21"], teamsPerClass: 2, membersMin: 2, membersMax: 3 });
      await inTransaction(async (db) => {
        const count = async () => {
          const rows: Record<string, number> = {};
          for (const table of TABLES) {
            const [{ n }] = await (db as unknown as PrismaClient).$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${table}`);
            rows[table] = Number(n);
          }
          return rows;
        };
        const before = await count();

        // 先生（運用の開始時に SQL で入れる行）。操作する先生は、計画の最初の先生。
        const userId = new Map<string, number>();
        for (const t of small.teachers) userId.set(t.key, (await db.user.create({ data: { email: t.email, name: t.name, role: "teacher" } })).id);
        const teacher: Actor = { userId: String(userId.get(small.teachers[0].key)), role: "teacher" };

        // 年度の開始：本物の setupFiscalYear が作る発表会・資料枠が、計画の定番の枠と同じ。
        const { id: fiscalYearId } = await setupFiscalYear(db, teacher, { year: small.year.year, classNames: small.classes.map((c) => c.name) });
        const occasions = await db.eventOccasion.findMany({ where: { fiscalYearId }, orderBy: { id: "asc" }, select: { id: true, kind: true, materialSlots: { orderBy: { id: "asc" }, select: { id: true, slotType: true, isRequired: true, deadline: true } } } });
        expect(occasions.map((o) => o.kind)).toEqual(small.occasions.map((o) => o.kind));
        for (const o of occasions) {
          expect(o.materialSlots.map((s) => ({ slotType: s.slotType, isRequired: s.isRequired }))).toEqual(STANDARD_SLOTS);
          expect(o.materialSlots.every((s) => s.deadline === null)).toBe(true);
        }
        const occasionId = new Map(small.occasions.map((o, i) => [o.key, occasions[i].id]));
        const slotId = new Map<string, number>();

        // 先生が発表会を整える。
        for (const o of small.occasions) {
          if (o.eventDate) await updateOccasionDate(db, teacher, occasionId.get(o.key)!, o.eventDate);
          if (o.isPublished) await setOccasionPublished(db, teacher, occasionId.get(o.key)!, true);
        }
        for (const s of small.slots) {
          const standard = occasions.find((o) => o.id === occasionId.get(s.occasionKey))!.materialSlots.find((x) => x.slotType === s.slotType);
          if (standard) {
            slotId.set(s.key, standard.id);
            if (s.deadline) await updateMaterialSlot(db, teacher, standard.id, { deadline: new Date(s.deadline) });
          } else {
            const added = await addMaterialSlot(db, teacher, occasionId.get(s.occasionKey)!, { slotType: s.slotType, isRequired: s.isRequired, deadline: s.deadline ? new Date(s.deadline) : null, templateUrl: s.templateUrl });
            slotId.set(s.key, added.id);
          }
        }

        // チームとメンバー。リーダーは作成と同時に指定する。
        const classRows = await db.schoolClass.findMany({ where: { fiscalYearId } });
        const teamId = new Map<string, number>();
        const memberId = new Map<string, number>();
        for (const t of small.teams) {
          const classId = classRows.find((c) => c.name === t.className)!.id;
          const created = await createTeam(db, teacher, { classId, name: t.name, workTitle: t.workTitle, members: t.members.map((m) => m.name), leaderIndex: t.members.findIndex((m) => m.key === t.leaderKey) });
          teamId.set(t.key, created.id);
          created.members.forEach((m, i) => memberId.set(t.members[i].key, m.id));
          expect(created.leaderMemberId).toBe(memberId.get(t.leaderKey));
        }
        const added = await addMember(db, teacher, teamId.get(small.addedMember.teamKey)!, small.addedMember.name);
        expect(added.name).toBe(small.addedMember.name);

        // 生徒のサインイン（users の行）と、結びつけ。
        for (const u of small.users.filter((x) => x.role === "student")) userId.set(u.key, (await db.user.create({ data: { email: u.email, name: u.name, role: "student" } })).id);
        for (const t of small.teams) for (const m of t.members) if (m.linked) await db.teamMember.update({ where: { id: memberId.get(m.key)! }, data: { userId: userId.get(m.userKey!)! } });
        const studentOf = (teamKey: string): Actor => {
          const member = teamOf2(small, teamKey).members.find((m) => m.linked)!;
          return { userId: String(userId.get(member.userKey!)), role: "student" };
        };

        // 提出：初回の日時で出し、差し替えがあれば最後の日時で出し直す。遅延の判定が、計画の日時と合う。
        for (const s of small.submissions) {
          const deadline = small.slots.find((x) => x.key === s.slotKey)!.deadline;
          const first = await submitMaterial(db, studentOf(s.teamKey), teamId.get(s.teamKey)!, slotId.get(s.slotKey)!, s.url, new Date(s.firstSubmittedAt));
          expect(first.isLate).toBe(deadline !== null && at(s.firstSubmittedAt) > at(deadline));
          if (s.lastSubmittedAt !== s.firstSubmittedAt) {
            const again = await submitMaterial(db, studentOf(s.teamKey), teamId.get(s.teamKey)!, slotId.get(s.slotKey)!, s.url, new Date(s.lastSubmittedAt));
            expect(again.firstSubmittedAt.getTime()).toBe(at(s.firstSubmittedAt));
          }
        }

        // 概要：画像つきで保存する（JPEG を取り込み、位置と大きさが範囲の中であることも通る）。
        const makeImage = await loadImageMaker();
        expect(makeImage).not.toBeNull();
        for (const s of small.summaries) {
          const images = await Promise.all(s.images.map(async (img) => ({ data: new Uint8Array(await makeImage!(img)), x: img.x, y: img.y, width: img.width, height: img.height })));
          const input = { introduction: s.introduction, workOverview: s.workOverview, techStack: s.techStack, closing: s.closing, extraSections: s.extraSections, ...(images.length > 0 ? { images } : {}) };
          const saved = await saveSummary(db, studentOf(s.teamKey), teamId.get(s.teamKey)!, occasionId.get(s.occasionKey)!, input, new Date(s.firstSubmittedAt));
          expect(saved.images).toHaveLength(s.images.length);
          if (s.lastSubmittedAt !== s.firstSubmittedAt) await saveSummary(db, studentOf(s.teamKey), teamId.get(s.teamKey)!, occasionId.get(s.occasionKey)!, input, new Date(s.lastSubmittedAt));
        }

        // 発表順（設計）。
        const presentations = await db.presentation.findMany({ where: { team: { class: { fiscalYearId } } }, select: { id: true, teamId: true, eventOccasionId: true } });
        const presentationId = new Map(small.presentations.map((p) => [`${p.teamKey}/${p.occasionKey}`, presentations.find((x) => x.teamId === teamId.get(p.teamKey) && x.eventOccasionId === occasionId.get(p.occasionKey))!.id]));
        const orders = small.presentations.filter((p) => p.displayOrder !== null).map((p) => ({ presentationId: presentationId.get(`${p.teamKey}/${p.occasionKey}`)!, displayOrder: p.displayOrder }));
        await setDisplayOrders(db, teacher, occasionId.get("occ-設計")!, orders);

        // コメント（返信を含む）と、いいね。そのあとで、編集と削除。
        const actorOf = (key: string): Actor => ({ userId: String(userId.get(key)), role: small.users.find((u) => u.key === key)!.role });
        const commentId = new Map<string, number>();
        for (const c of small.comments) {
          const posted = await postComment(db, actorOf(c.userKey), teamId.get(c.teamKey)!, occasionId.get(c.occasionKey)!, c.body, c.parentKey ? commentId.get(c.parentKey) : null);
          commentId.set(c.key, posted.id);
        }
        for (const l of small.presentationLikes) await setPresentationLike(db, actorOf(l.userKey), teamId.get(l.teamKey)!, occasionId.get(l.occasionKey)!, true);
        for (const l of small.commentLikes) await setCommentLike(db, actorOf(l.userKey), commentId.get(l.commentKey)!, true);
        for (const c of small.comments) {
          if (c.editedAt) await editComment(db, actorOf(c.userKey), commentId.get(c.key)!, c.body);
          if (c.isDeleted) await deleteComment(db, actorOf(c.userKey), commentId.get(c.key)!);
        }

        // 行数が、計画の見積りと同じ（開始前からの増え方で見る）。
        const after = await count();
        const expected = planCounts(small);
        for (const table of TABLES) expect(after[table] - before[table], table).toBe(expected[table as keyof typeof expected]);
      }, "RepeatableRead"); // 最初の問い合わせの時点で見える行に固定する。ほかのテストファイルが同じ DB に確定する行が、前後の数え直しに混ざらない。
    },
    120_000,
  );

  it(
    "pg で直接書く writePlan が、既定の量でも、CHECK・一意・外部キーに当たらず、行数が計画と同じ",
    async () => {
      const full = buildPlan({ year: 9892 });
      const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
      try {
        // 同時に走る別のテストの確定が、数え直しに混ざらないよう、スナップショットを固定する。
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
        const count = async () => {
          const rows: Record<string, number> = {};
          for (const table of TABLES) rows[table] = Number((await client.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
          return rows;
        };
        const before = await count();
        await writePlan(client, full, await loadImageMaker());
        const after = await count();
        const expected = planCounts(full);
        for (const table of TABLES) expect(after[table] - before[table], table).toBe(expected[table as keyof typeof expected]);
        // リーダーはそのチームのメンバー（複合外部キーが通っている）。
        const { rows } = await client.query(
          `SELECT count(*) AS n FROM teams t JOIN classes c ON c.id = t.class_id JOIN fiscal_years f ON f.id = c.fiscal_year_id
           WHERE f.year = 9892 AND t.leader_member_id IS NOT NULL`,
        );
        expect(Number(rows[0].n)).toBe(20);
      } finally {
        await client.query("ROLLBACK");
        await client.end();
      }
    },
    120_000,
  );
});

function teamOf2(p: ReturnType<typeof buildPlan>, key: string) {
  return p.teams.find((t) => t.key === key)!;
}
