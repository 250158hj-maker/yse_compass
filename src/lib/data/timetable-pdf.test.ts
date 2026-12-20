import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { addEventDay, setDaySchedule, updateEventDay } from "@/lib/data/event-days";
import { createTeam } from "@/lib/data/teams";
import { setCurrentPresentation, setDisplayOrders } from "@/lib/data/timetable";
import { generateTimetablePdf } from "@/lib/data/timetable-pdf";
import { setupFiscalYear, type Actor } from "@/lib/data/years";
import { describeDb } from "@/test/describe-db";
import { readPdfText } from "@/test/pdf-text";

// DB を使うテスト。流儀は summary-booklet.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。
// 作品名・氏名は、公開のリポジトリなので、架空の値（ダミー）だけを使う。

type Db = Parameters<typeof generateTimetablePdf>[0] &
  Parameters<typeof setupFiscalYear>[0] &
  Parameters<typeof createTeam>[0] &
  Parameters<typeof setDisplayOrders>[0] &
  Parameters<typeof addEventDay>[0] &
  Pick<PrismaClient, "user" | "schoolClass" | "work" | "$transaction">;

class Rollback extends Error {}

let prisma: PrismaClient;

beforeAll(() => {
  if (!process.env.DATABASE_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 10 }) });
});

afterAll(async () => {
  await prisma?.$disconnect();
});

async function inTransaction(fn: (db: Db) => Promise<void>) {
  try {
    await prisma.$transaction(async (tx) => {
      await fn(tx as unknown as Db);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

const teacher: Actor = { userId: "1", role: "teacher" };
const student: Actor = { userId: "2", role: "student" };

// チーム名は "チームA" のように 1 つずつ。メンバーは、結びついた利用者がいるチームでは、そのフルネームを出す。
async function setup(db: Db, year: number, teamNames: string[], titles: Record<string, string> = {}) {
  const { id: fiscalYearId } = await setupFiscalYear(db, teacher, { year, classNames: ["IG21"] });
  const klass = await db.schoolClass.findFirstOrThrow({ where: { fiscalYearId } });
  const occasion = await db.eventOccasion.findFirstOrThrow({ where: { fiscalYearId, kind: "企画" } });
  const day = await db.eventDay.findFirstOrThrow({ where: { eventOccasionId: occasion.id } });
  const ids: Record<string, number> = {};
  for (const name of teamNames) {
    const team = await createTeam(db, teacher, { classId: klass.id, name, members: [`${name}の一郎`, `${name}の二郎`] });
    if (titles[name]) await db.work.upsert({ where: { teamId: team.id }, create: { teamId: team.id, title: titles[name] }, update: { title: titles[name] } });
    ids[name] = (await db.presentation.findFirstOrThrow({ where: { teamId: team.id, eventOccasionId: occasion.id } })).id;
  }
  return { occasionId: occasion.id, day, ids };
}

// 各ページの文字を、空白を除いて 1 本にする。
const pageTexts = async (pdf: Uint8Array) => (await readPdfText(pdf)).map((p) => p.items.map((i) => i.str).join("").replace(/\s/g, ""));

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ name: "TimetableError", code });
}

describeDb("generateTimetablePdf（#402：タイムテーブルの PDF）", () => {
  it("発表順・時刻・休憩・作品名・氏名を載せ、作品名が無いチームはチーム名をかっこで囲む。日が 1 つなら日付の見出しは出さない", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day, ids } = await setup(db, 9951, ["チームA", "チームB", "チームC"], { チームA: "作品あ", チームC: "作品う" });
      await setDisplayOrders(db, teacher, occasionId, [
        { presentationId: ids["チームC"], displayOrder: 1 },
        { presentationId: ids["チームA"], displayOrder: 2 },
        { presentationId: ids["チームB"], displayOrder: 5 },
      ]);
      await setDaySchedule(db, teacher, day.id, { startTime: "09:15", teamDurationMin: 15, breaks: [{ afterPosition: 2, durationMin: 10 }] });
      const result = await generateTimetablePdf(db, teacher, occasionId);
      expect(result.pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(result.pageCount).toBe(1);
      expect(result.fileName).toBe("9951_企画発表会_タイムテーブル.pdf");
      const [text] = await pageTexts(result.pdf);
      // 並び：C → A → B（発表順の昇順）。時刻は 09:15・09:30、休憩は 09:45〜09:55、3 番目は 09:55。
      const order = ["チームC", "チームA", "チームB"].map((n) => text.indexOf(n, text.indexOf("メンバー")));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect(text).toContain("09:15〜09:30");
      expect(text).toContain("09:30〜09:45");
      expect(text).toContain("09:45〜09:55休憩");
      expect(text).toContain("09:55〜10:10");
      expect(text).toContain("作品う");
      expect(text).toContain("作品あ");
      expect(text).toContain("（チームB）");
      expect(text).toContain("チームCの一郎、チームCの二郎");
      expect(text).not.toContain("年12月"); // 日付が空の日は、日付の見出しを出さない
    });
  });

  it("日が 2 つのときは、日ごとにページを改め、日付を添える。2 日目の時刻は 2 日目の設定から始まる", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day, ids } = await setup(db, 9952, ["チームA", "チームB", "チームC"]);
      await updateEventDay(db, teacher, day.id, { eventDate: "2026-12-18" });
      const day2 = await addEventDay(db, teacher, occasionId, { eventDate: "2026-12-19" });
      await setDaySchedule(db, teacher, day.id, { startTime: "09:00", teamDurationMin: 20, breaks: [] });
      await setDaySchedule(db, teacher, day2.id, { startTime: "13:00", teamDurationMin: 10, breaks: [] });
      await setDisplayOrders(db, teacher, occasionId, [
        { presentationId: ids["チームA"], displayOrder: 1, dayId: day.id },
        { presentationId: ids["チームB"], displayOrder: 2, dayId: day.id },
        { presentationId: ids["チームC"], displayOrder: 3, dayId: day2.id },
      ]);
      const { pdf, pageCount } = await generateTimetablePdf(db, teacher, occasionId);
      expect(pageCount).toBe(2);
      const [p1, p2] = await pageTexts(pdf);
      expect(p1).toContain("2026年12月18日");
      expect(p1).toContain("チームA");
      expect(p1).toContain("チームB");
      expect(p1).not.toContain("チームC");
      expect(p1).toContain("09:20〜09:40");
      expect(p2).toContain("2026年12月19日");
      expect(p2).toContain("チームC");
      expect(p2).toContain("13:00〜13:10");
    });
  });

  it("日の設定が未設定の日は時刻の欄を出さない。発表順が未設定のチームは番号も時刻も無く、最後に出す", async () => {
    await inTransaction(async (db) => {
      const { occasionId, ids } = await setup(db, 9953, ["チームA", "チームB"]);
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: ids["チームB"], displayOrder: 1 }]);
      const { pdf } = await generateTimetablePdf(db, teacher, occasionId);
      const [text] = await pageTexts(pdf);
      expect(text).not.toContain("時刻");
      expect(text).not.toContain("〜");
      // B（発表順あり）が A（未設定）より先。
      expect(text.indexOf("チームB", text.indexOf("メンバー"))).toBeLessThan(text.indexOf("チームA", text.indexOf("メンバー")));
    });
  });

  it("「順」の番号は、発表順の数字そのまま（抜けがあっても数え直さない。SC-07 と同じ）", async () => {
    await inTransaction(async (db) => {
      const { occasionId, ids } = await setup(db, 9956, ["チームA", "チームB"]);
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: ids["チームA"], displayOrder: 1 }, { presentationId: ids["チームB"], displayOrder: 3 }]);
      const strings = (await readPdfText((await generateTimetablePdf(db, teacher, occasionId)).pdf))[0].items.map((i) => i.str);
      expect(strings).toContain("3");
      expect(strings).not.toContain("2");
    });
  });

  it("「発表中」「発表済み」・自チームの強調・資料のリンクは載せない", async () => {
    await inTransaction(async (db) => {
      const { occasionId, ids } = await setup(db, 9954, ["チームA", "チームB"]);
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: ids["チームA"], displayOrder: 1 }, { presentationId: ids["チームB"], displayOrder: 2 }]);
      await setCurrentPresentation(db, teacher, occasionId, ids["チームA"]);
      const [text] = await pageTexts((await generateTimetablePdf(db, teacher, occasionId)).pdf);
      expect(text).not.toContain("発表中");
      expect(text).not.toContain("発表済み");
      expect(text).not.toContain("http");
    });
  });

  it("先生以外は forbidden。無い発表会は occasion_not_found。形の違う ID は invalid_input", async () => {
    await inTransaction(async (db) => {
      const { occasionId } = await setup(db, 9955, ["チームA"]);
      await expectError(generateTimetablePdf(db, student, occasionId), "forbidden");
      await expectError(generateTimetablePdf(db, teacher, 2_147_483_647), "occasion_not_found");
      await expectError(generateTimetablePdf(db, teacher, 0), "invalid_input");
    });
  });
});
