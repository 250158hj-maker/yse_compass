import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { addEventDay, deleteEventDay, setDaySchedule, updateEventDay } from "@/lib/data/event-days";
import { createTeam } from "@/lib/data/teams";
import { setDisplayOrders } from "@/lib/data/timetable";
import { setupFiscalYear, type Actor } from "@/lib/data/years";
import { describeDb } from "@/test/describe-db";

// DB を使うテスト。流儀は timetable.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。
// DB が失敗すると PostgreSQL はそのトランザクションを中止するので、DB のエラーを期待する検証は各テストの最後に置く。

type Db = Parameters<typeof addEventDay>[0] & Parameters<typeof setupFiscalYear>[0] & Parameters<typeof createTeam>[0] & Pick<PrismaClient, "user" | "schoolClass" | "eventDay" | "eventDayBreak">;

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

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ name: "EventDayError", code });
}

// 年度セットアップで 4 発表会を作る（どの発表会にも、日付の空の日が 1 つある）。企画の発表会に、チームを n 組置く。
async function setup(db: Db, year: number, teams = 0) {
  const { id: yearId } = await setupFiscalYear(db, teacher, { year, classNames: ["IG21"] });
  const klass = await db.schoolClass.findFirstOrThrow({ where: { fiscalYearId: yearId } });
  const occasion = await db.eventOccasion.findFirstOrThrow({ where: { fiscalYearId: yearId, kind: "企画" } });
  const day1 = await db.eventDay.findFirstOrThrow({ where: { eventOccasionId: occasion.id } });
  const presentationIds: number[] = [];
  for (let i = 0; i < teams; i++) {
    const team = await createTeam(db, teacher, { classId: klass.id, name: `チーム${i}`, members: [`メンバー${i}`] });
    presentationIds.push((await db.presentation.findFirstOrThrow({ where: { teamId: team.id, eventOccasionId: occasion.id } })).id);
  }
  return { occasionId: occasion.id, day1, presentationIds };
}

const dates = async (db: Db, occasionId: number) => (await db.eventDay.findMany({ where: { eventOccasionId: occasionId }, orderBy: { id: "asc" } })).map((d) => d.eventDate?.toISOString().slice(0, 10) ?? null);

describeDb("addEventDay（日を足す）", () => {
  it("日が 2 つ以上になるので、いまある日にも日付が要る。日付を入れてから足せる", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day1 } = await setup(db, 9931);
      await expectError(addEventDay(db, teacher, occasionId, { eventDate: "2026-12-19" }), "date_required");
      await updateEventDay(db, teacher, day1.id, { eventDate: "2026-12-18" });
      const day2 = await addEventDay(db, teacher, occasionId, { eventDate: "2026-12-19" });
      expect(day2).toMatchObject({ eventOccasionId: occasionId, eventDate: new Date("2026-12-19T00:00:00Z") });
      expect(await dates(db, occasionId)).toEqual(["2026-12-18", "2026-12-19"]);
      // 早い日付の日を、あとから足してもよい（日の並びは日付の順）。
      await addEventDay(db, teacher, occasionId, { eventDate: "2026-12-17" });
      expect(await dates(db, occasionId)).toEqual(["2026-12-18", "2026-12-19", "2026-12-17"]);
    });
  });

  it("同じ日付は置けない。形が違う・実在しない日付・日付なしは invalid_input", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day1 } = await setup(db, 9932);
      await updateEventDay(db, teacher, day1.id, { eventDate: "2026-12-18" });
      for (const bad of ["2026-02-30", "2026/12/19", "", null as never, 20261219 as never]) {
        await expectError(addEventDay(db, teacher, occasionId, { eventDate: bad }), "invalid_input");
      }
      await expectError(addEventDay(db, teacher, 0, { eventDate: "2026-12-19" }), "invalid_input");
      await expectError(addEventDay(db, teacher, occasionId, { eventDate: "2026-12-18" }), "duplicate_date");
    });
  });

  it("先生以外は forbidden。無い発表会は occasion_not_found", async () => {
    await inTransaction(async (db) => {
      const { occasionId } = await setup(db, 9933);
      await expectError(addEventDay(db, student, occasionId, { eventDate: "2026-12-19" }), "forbidden");
      expect(await dates(db, occasionId)).toEqual([null]);
      await expectError(addEventDay(db, teacher, 2_147_483_647, { eventDate: "2026-12-19" }), "occasion_not_found");
    });
  });
});

describeDb("updateEventDay（日付を変える）", () => {
  it("日が 1 つのときは、null で未設定に戻せる。2 つ以上のときは、日付が要る", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day1 } = await setup(db, 9934);
      await updateEventDay(db, teacher, day1.id, { eventDate: "2026-12-18" });
      expect(await dates(db, occasionId)).toEqual(["2026-12-18"]);
      await updateEventDay(db, teacher, day1.id, { eventDate: null });
      expect(await dates(db, occasionId)).toEqual([null]);
      await updateEventDay(db, teacher, day1.id, { eventDate: "2026-12-18" });
      const day2 = await addEventDay(db, teacher, occasionId, { eventDate: "2026-12-19" });
      await expectError(updateEventDay(db, teacher, day2.id, { eventDate: null }), "date_required");
      await expectError(updateEventDay(db, teacher, day2.id, { eventDate: "2026-12-18" }), "duplicate_date");
      await expectError(updateEventDay(db, teacher, day2.id, { eventDate: "2026-02-30" }), "invalid_input");
      await expectError(updateEventDay(db, teacher, 0, { eventDate: "2026-12-20" }), "invalid_input");
      await expectError(updateEventDay(db, teacher, 2_147_483_647, { eventDate: "2026-12-20" }), "day_not_found");
      await expectError(updateEventDay(db, student, day2.id, { eventDate: "2026-12-20" }), "forbidden");
    });
  });

  it("日付を変えて、早い日の発表が遅い日の発表より後ろになるときは、断る（日の順）", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day1, presentationIds: [p0, p1] } = await setup(db, 9935, 2);
      await updateEventDay(db, teacher, day1.id, { eventDate: "2026-12-18" });
      const day2 = await addEventDay(db, teacher, occasionId, { eventDate: "2026-12-19" });
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: p0, displayOrder: 1, dayId: day1.id }, { presentationId: p1, displayOrder: 2, dayId: day2.id }]);
      // 1 日目を 2 日目より遅くすると、1 番目の発表が 2 番目の発表より遅い日になる。
      await expectError(updateEventDay(db, teacher, day1.id, { eventDate: "2026-12-20" }), "day_order_conflict");
      expect(await dates(db, occasionId)).toEqual(["2026-12-18", "2026-12-19"]);
      // 順に反しない変更は通る。
      await updateEventDay(db, teacher, day2.id, { eventDate: "2026-12-25" });
      expect(await dates(db, occasionId)).toEqual(["2026-12-18", "2026-12-25"]);
    });
  });
});

describeDb("deleteEventDay（日を消す）", () => {
  it("発表が入っている日と、最後の 1 つの日は消せない。空の日は消せて、休憩も一緒に消える", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day1, presentationIds: [p0] } = await setup(db, 9936, 1);
      await expectError(deleteEventDay(db, teacher, day1.id), "last_day");
      await updateEventDay(db, teacher, day1.id, { eventDate: "2026-12-18" });
      const day2 = await addEventDay(db, teacher, occasionId, { eventDate: "2026-12-19" });
      await setDaySchedule(db, teacher, day2.id, { startTime: "09:00", teamDurationMin: 15, breaks: [{ afterPosition: 2, durationMin: 10 }] });
      // 発表順が未設定で、日だけ決まっている発表も、日が空でないとみなす。
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: p0, displayOrder: null, dayId: day2.id }]);
      await expectError(deleteEventDay(db, teacher, day2.id), "day_has_presentations");
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: p0, displayOrder: null, dayId: null }]);
      await expectError(deleteEventDay(db, student, day2.id), "forbidden");
      await expectError(deleteEventDay(db, teacher, 2_147_483_647), "day_not_found");
      expect(await deleteEventDay(db, teacher, day2.id)).toEqual({ id: day2.id });
      expect(await dates(db, occasionId)).toEqual(["2026-12-18"]);
      expect(await db.eventDayBreak.count({ where: { eventDayId: day2.id } })).toBe(0);
    });
  });
});

describeDb("setDaySchedule（日ごとの設定）", () => {
  it("開始時刻・持ち時間・休憩を保存し、休憩は渡したもので入れ替わる。null で未設定に戻せる", async () => {
    await inTransaction(async (db) => {
      const { day1 } = await setup(db, 9937);
      await setDaySchedule(db, teacher, day1.id, { startTime: "09:15", teamDurationMin: 15, breaks: [{ afterPosition: 4, durationMin: 10 }, { afterPosition: 8, durationMin: 10 }] });
      const saved = await db.eventDay.findUniqueOrThrow({ where: { id: day1.id }, include: { breaks: { orderBy: { afterPosition: "asc" } } } });
      expect(saved.startTime?.toISOString().slice(11, 16)).toBe("09:15");
      expect(saved.teamDurationMin).toBe(15);
      expect(saved.breaks.map((b) => [b.afterPosition, b.durationMin])).toEqual([[4, 10], [8, 10]]);

      await setDaySchedule(db, teacher, day1.id, { startTime: null, teamDurationMin: null, breaks: [{ afterPosition: 3, durationMin: 5 }] });
      const replaced = await db.eventDay.findUniqueOrThrow({ where: { id: day1.id }, include: { breaks: true } });
      expect(replaced.startTime).toBeNull();
      expect(replaced.teamDurationMin).toBeNull();
      expect(replaced.breaks.map((b) => [b.afterPosition, b.durationMin])).toEqual([[3, 5]]);
    });
  });

  it("保存のとき、24:00 を超える設定は断る。ちょうど 24:00 は通る。発表が増えて超えたときは、発表順の保存は断らない", async () => {
    await inTransaction(async (db) => {
      const { occasionId, day1, presentationIds: [p0, p1, p2] } = await setup(db, 9939, 3);
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: p0, displayOrder: 1 }, { presentationId: p1, displayOrder: 2 }]);
      // 23:30 開始・15 分・2 チーム → 終わりは 24:00（通る）。
      await setDaySchedule(db, teacher, day1.id, { startTime: "23:30", teamDurationMin: 15, breaks: [] });
      // 24:00 を超える。何も変わらない。
      await expectError(setDaySchedule(db, teacher, day1.id, { startTime: "23:30", teamDurationMin: 16, breaks: [] }), "schedule_past_midnight");
      expect((await db.eventDay.findUniqueOrThrow({ where: { id: day1.id } })).teamDurationMin).toBe(15);
      // 3 チーム目に発表順を付けて超えても、発表順の保存は断らない。
      await setDisplayOrders(db, teacher, occasionId, [{ presentationId: p2, displayOrder: 3 }]);
      expect(await db.presentation.count({ where: { dayId: day1.id, displayOrder: { not: null } } })).toBe(3);
    });
  });

  it("形・範囲の違う設定は invalid_input で、何も変えない。先生以外は forbidden。無い日は day_not_found", async () => {
    await inTransaction(async (db) => {
      const { day1 } = await setup(db, 9938);
      const ok = { startTime: "09:00", teamDurationMin: 15, breaks: [] };
      await setDaySchedule(db, teacher, day1.id, ok);
      const bads = [
        { ...ok, startTime: "24:00" },
        { ...ok, startTime: "9:00" },
        { ...ok, teamDurationMin: 0 },
        { ...ok, teamDurationMin: 181 },
        { ...ok, teamDurationMin: 15.5 },
        { ...ok, breaks: [{ afterPosition: 0, durationMin: 10 }] },
        { ...ok, breaks: [{ afterPosition: 2_147_483_648, durationMin: 10 }] },
        { ...ok, breaks: [{ afterPosition: 2, durationMin: 0 }] },
        { ...ok, breaks: [{ afterPosition: 2, durationMin: 121 }] },
        { ...ok, breaks: [{ afterPosition: 2, durationMin: 10 }, { afterPosition: 2, durationMin: 5 }] },
        { ...ok, breaks: null as never },
      ];
      for (const bad of bads) await expectError(setDaySchedule(db, teacher, day1.id, bad), "invalid_input");
      await expectError(setDaySchedule(db, teacher, 0, ok), "invalid_input");
      expect((await db.eventDay.findUniqueOrThrow({ where: { id: day1.id } })).teamDurationMin).toBe(15);
      await expectError(setDaySchedule(db, student, day1.id, { ...ok, teamDurationMin: 20 }), "forbidden");
      expect((await db.eventDay.findUniqueOrThrow({ where: { id: day1.id } })).teamDurationMin).toBe(15);
      await expectError(setDaySchedule(db, teacher, 2_147_483_647, ok), "day_not_found");
    });
  });
});
