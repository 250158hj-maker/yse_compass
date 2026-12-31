import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { getPublicationConsent, isConsentOpen, listPublicationConsents, setPublicationConsent } from "@/lib/data/publication";
import { createTeam, updateTeam } from "@/lib/data/teams";
import { describeDb } from "@/test/describe-db";

// 流儀は teams.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。

type Db = Parameters<typeof setPublicationConsent>[0] & Parameters<typeof createTeam>[0] & Pick<PrismaClient, "eventDay" | "schoolClass">;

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
      await fn(tx);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

const onDay = new Date("2027-02-10T00:00:00+09:00");
const dayBefore = new Date("2027-02-09T23:59:59+09:00");

async function setup(db: Db, { dates = ["2027-02-10"] as (string | null)[], title = "作品" as string | null } = {}) {
  const year = await db.fiscalYear.create({ data: { year: 9101, classes: { create: [{ name: "IG21" }] } }, select: { id: true, classes: { select: { id: true } } } });
  for (const date of dates) {
    const occasion = await db.eventOccasion.create({ data: { fiscalYearId: year.id, kind: "最終" }, select: { id: true } });
    await db.eventDay.create({ data: { eventOccasionId: occasion.id, eventDate: date ? new Date(`${date}T00:00:00Z`) : null } });
  }
  const user = async (name: string, role: "teacher" | "student") => {
    const { id } = await db.user.create({ data: { email: `${name}-9101@example.invalid`, name, role }, select: { id: true } });
    return { userId: String(id), role };
  };
  const teacher = await user("teacher", "teacher");
  const leader = await user("leader", "student");
  const member = await user("member", "student");
  const outsider = await user("outsider", "student");
  const team = await createTeam(db, teacher, { classId: year.classes[0].id, name: "チーム", workTitle: title, members: ["代表", "部員"], leaderIndex: 0 });
  await db.teamMember.update({ where: { id: team.members[0].id }, data: { userId: Number(leader.userId) } });
  await db.teamMember.update({ where: { id: team.members[1].id }, data: { userId: Number(member.userId) } });
  return { yearId: year.id, teamId: team.id, teacher, leader, member, outsider };
}

async function expectError(promise: Promise<unknown>, name: string, code: string) {
  await expect(promise).rejects.toMatchObject({ name, code });
}

const stored = (db: Db, teamId: number) => db.work.findUniqueOrThrow({ where: { teamId }, select: { publicationConsent: true, consentSetBy: true } });

describeDb("setPublicationConsent（#407）", () => {
  it("リーダー本人と先生は設定でき、設定した人が残る。先生は未設定へ戻せる", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await setPublicationConsent(db, s.leader, s.teamId, "approved", onDay);
      expect(await stored(db, s.teamId)).toEqual({ publicationConsent: "approved", consentSetBy: Number(s.leader.userId) });
      await setPublicationConsent(db, s.teacher, s.teamId, "rejected", onDay);
      expect(await stored(db, s.teamId)).toEqual({ publicationConsent: "rejected", consentSetBy: Number(s.teacher.userId) });
      await setPublicationConsent(db, s.teacher, s.teamId, "unset", onDay);
      expect(await stored(db, s.teamId)).toEqual({ publicationConsent: "unset", consentSetBy: null });
    });
  });

  it("リーダー以外のメンバーと他チームの生徒は、設定も読み取りもできない。生徒は未設定へ戻せない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      for (const actor of [s.member, s.outsider]) {
        await expectError(setPublicationConsent(db, actor, s.teamId, "approved", onDay), "PublicationError", "forbidden");
        await expectError(getPublicationConsent(db, actor, s.teamId), "PublicationError", "forbidden");
      }
      await expectError(setPublicationConsent(db, s.leader, s.teamId, "unset", onDay), "PublicationError", "invalid_input");
      expect((await stored(db, s.teamId)).publicationConsent).toBe("unset");
    });
  });

  it("別のチームのリーダーは、設定も読み取りもできない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      const klass = await db.schoolClass.findFirstOrThrow({ where: { fiscalYearId: s.yearId } });
      const team = await createTeam(db, s.teacher, { classId: klass.id, name: "別のチーム", members: ["別の代表"], leaderIndex: 0 });
      await db.teamMember.update({ where: { id: team.members[0].id }, data: { userId: Number(s.outsider.userId) } });
      await expectError(setPublicationConsent(db, s.outsider, s.teamId, "approved", onDay), "PublicationError", "forbidden");
      await expectError(getPublicationConsent(db, s.outsider, s.teamId), "PublicationError", "forbidden");
    });
  });

  it("リーダーのメンバー行がアカウントに結ばれていないチームは、生徒はだれも設定できない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await db.teamMember.updateMany({ where: { teamId: s.teamId, userId: Number(s.leader.userId) }, data: { userId: null } });
      for (const actor of [s.leader, s.member]) {
        await expectError(setPublicationConsent(db, actor, s.teamId, "approved", onDay), "PublicationError", "forbidden");
      }
    });
  });

  it("年度をアーカイブしたあとは、リーダーは読み取りもできない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await db.fiscalYear.update({ where: { id: s.yearId }, data: { isArchived: true } });
      await expectError(getPublicationConsent(db, s.leader, s.teamId), "PublicationError", "team_not_found");
    });
  });

  it("年度をアーカイブしたあとは、リーダーは設定できず、先生は訂正できる", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await db.fiscalYear.update({ where: { id: s.yearId }, data: { isArchived: true } });
      await expectError(setPublicationConsent(db, s.leader, s.teamId, "approved", onDay), "PublicationError", "team_not_found");
      await setPublicationConsent(db, s.teacher, s.teamId, "approved", onDay);
      expect((await stored(db, s.teamId)).publicationConsent).toBe("approved");
    });
  });

  it("開催日の当日（日本時間）より前は、先生も設定できない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      for (const actor of [s.leader, s.teacher]) {
        await expectError(setPublicationConsent(db, actor, s.teamId, "approved", dayBefore), "PublicationError", "not_open_yet");
      }
    });
  });

  it("作品名が空の作品は、許可にできない（拒否はできる）", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, { title: null });
      await expectError(setPublicationConsent(db, s.teacher, s.teamId, "approved", onDay), "PublicationError", "title_required");
      await setPublicationConsent(db, s.teacher, s.teamId, "rejected", onDay);
      expect((await stored(db, s.teamId)).publicationConsent).toBe("rejected");
    });
  });
});

describeDb("isConsentOpen（decisions.md 2026-12-20）", () => {
  it("最終発表会が 2 つあれば遅いほうの日から。どちらかに開催日が無ければ開かない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, { dates: ["2027-02-09", "2027-02-10"] });
      expect(await isConsentOpen(db, s.yearId, dayBefore)).toBe(false);
      expect(await isConsentOpen(db, s.yearId, onDay)).toBe(true);
    });
    await inTransaction(async (db) => {
      const s = await setup(db, { dates: ["2027-02-09", null] });
      expect(await isConsentOpen(db, s.yearId, onDay)).toBe(false);
    });
  });
});

describeDb("listPublicationConsents（SC-18）", () => {
  it("先生にだけ、時期の前でも一覧を返す", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      const list = await listPublicationConsents(db, s.teacher, s.yearId, dayBefore);
      expect(list.open).toBe(false);
      expect(list.teams).toEqual([{ teamId: s.teamId, teamName: "チーム", className: "IG21", leaderName: "leader", workTitle: "作品", consent: "unset", setByName: null }]);
      await expectError(listPublicationConsents(db, s.leader, s.yearId), "PublicationError", "forbidden");
    });
  });
});

describeDb("updateTeam の作品名（H-59）", () => {
  it("許可した作品の作品名は空にできないが、書き換えはできる。許可をやめれば空にできる", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await setPublicationConsent(db, s.teacher, s.teamId, "approved", onDay);
      await expectError(updateTeam(db, s.teacher, s.teamId, { workTitle: "  " }), "TeamError", "work_title_locked");
      await updateTeam(db, s.teacher, s.teamId, { workTitle: "新しい名前" });
      await setPublicationConsent(db, s.teacher, s.teamId, "rejected", onDay);
      await updateTeam(db, s.teacher, s.teamId, { workTitle: null });
      expect((await db.work.findUniqueOrThrow({ where: { teamId: s.teamId } })).title).toBeNull();
    });
  });
});
