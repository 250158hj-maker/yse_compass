import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { getArchivedWork, listArchivedWorks, listArchivedYears } from "@/lib/data/archive";
import { createTeam } from "@/lib/data/teams";
import { describeDb } from "@/test/describe-db";

// 流儀は teams.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。

type Db = Parameters<typeof getArchivedWork>[0] &
  Parameters<typeof createTeam>[0] &
  Pick<PrismaClient, "eventOccasion" | "materialSlot" | "comment" | "work">;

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

const at = new Date("2027-01-10T00:00:00Z");

async function setup(db: Db) {
  const user = async (name: string, role: "teacher" | "student") => {
    const { id } = await db.user.create({ data: { email: `${name}-9201@example.invalid`, name, role }, select: { id: true } });
    return { userId: String(id), role };
  };
  const teacher = await user("teacher", "teacher");
  const own = await user("own", "student");
  const other = await user("other", "student");

  const year = await db.fiscalYear.create({ data: { year: 9201, classes: { create: [{ name: "IG21" }] } }, select: { id: true, classes: { select: { id: true } } } });
  // 公開した「試作」と、公開していない「最終」。
  const occasions: { id: number; slotId: number }[] = [];
  for (const [kind, isPublished] of [["最終", false], ["試作", true]] as const) {
    const occasion = await db.eventOccasion.create({ data: { fiscalYearId: year.id, kind, isPublished }, select: { id: true } });
    const slot = await db.materialSlot.create({ data: { eventOccasionId: occasion.id, slotType: "スライド", isRequired: true }, select: { id: true } });
    occasions.push({ id: occasion.id, slotId: slot.id });
  }
  const team = async (name: string, consent: "unset" | "approved" | "rejected") => {
    const created = await createTeam(db, teacher, { classId: year.classes[0].id, name, workTitle: `${name}の作品`, members: ["部員"] });
    await db.work.update({ where: { teamId: created.id }, data: { publicationConsent: consent, consentSetBy: consent === "unset" ? null : Number(teacher.userId) } });
    for (const o of occasions) {
      await db.submission.create({ data: { teamId: created.id, materialSlotId: o.slotId, url: `https://example.invalid/${o.slotId}`, firstSubmittedAt: at, lastSubmittedAt: at } });
      await db.summary.create({ data: { teamId: created.id, eventOccasionId: o.id, introduction: "はじめに", firstSubmittedAt: at, lastSubmittedAt: at } });
      const presentation = await db.presentation.findUniqueOrThrow({ where: { teamId_eventOccasionId: { teamId: created.id, eventOccasionId: o.id } }, select: { id: true } });
      await db.comment.create({ data: { presentationId: presentation.id, userId: Number(teacher.userId), body: "感想" } });
    }
    return created;
  };
  const ok = await team("許可", "approved");
  const unset = await team("未設定", "unset");
  const ng = await team("拒否", "rejected");
  await db.teamMember.update({ where: { id: ok.members[0].id }, data: { userId: Number(own.userId) } });
  // それぞれ、許可していないチーム（未設定・拒否）に入っている生徒。
  const unsetMember = await user("unset-member", "student");
  const ngMember = await user("ng-member", "student");
  await db.teamMember.update({ where: { id: unset.members[0].id }, data: { userId: Number(unsetMember.userId) } });
  await db.teamMember.update({ where: { id: ng.members[0].id }, data: { userId: Number(ngMember.userId) } });
  const archive = () => db.fiscalYear.update({ where: { id: year.id }, data: { isArchived: true } });
  return { yearId: year.id, ok, unset, ng, teacher, own, other, unsetMember, ngMember, archive };
}

const notFound = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ name: "ArchiveError", code: "not_found" });

describeDb("アーカイブの読み取り（#406）", () => {
  it("アーカイブする前の年度は、どの経路でも返らない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      expect((await listArchivedYears(db, s.other)).map((y) => y.id)).not.toContain(s.yearId);
      await notFound(listArchivedWorks(db, s.other, s.yearId));
      await notFound(getArchivedWork(db, s.other, s.ok.id));
    });
  });

  it("「許可」の作品だけを返す。未設定と拒否は、先生が開いても返らない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await s.archive();
      for (const actor of [s.teacher, s.other]) {
        expect((await listArchivedYears(db, actor)).map((y) => y.id)).toContain(s.yearId);
        expect((await listArchivedWorks(db, actor, s.yearId)).works).toEqual([{ teamId: s.ok.id, teamName: "許可", workTitle: "許可の作品" }]);
        await notFound(getArchivedWork(db, actor, s.unset.id));
        await notFound(getArchivedWork(db, actor, s.ng.id));
      }
    });
  });

  it("公開していない発表会の資料・概要・コメントは、先生と自チームにだけ返す", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await s.archive();
      const seen = await getArchivedWork(db, s.other, s.ok.id);
      expect(seen.occasions.map((o) => o.kind)).toEqual(["試作"]);
      expect(seen.memberNames).toEqual(["own"]);
      expect(seen.occasions[0].links).toHaveLength(1);
      expect(seen.occasions[0].paper?.introduction).toBe("はじめに");
      expect(seen.occasions[0].comments.map((c) => [c.authorName, c.body])).toEqual([["teacher", "感想"]]);
      for (const actor of [s.teacher, s.own]) {
        expect((await getArchivedWork(db, actor, s.ok.id)).occasions.map((o) => o.kind)).toEqual(["試作", "最終"]);
      }
    });
  });

  it("「許可」でない作品は、そのチームの生徒が開いても返らない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await s.archive();
      await notFound(getArchivedWork(db, s.unsetMember, s.unset.id));
      await notFound(getArchivedWork(db, s.ngMember, s.ng.id));
    });
  });

  it("ほかのチームに入っている生徒には、公開していない発表会の分を返さない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await s.archive();
      expect((await getArchivedWork(db, s.unsetMember, s.ok.id)).occasions.map((o) => o.kind)).toEqual(["試作"]);
    });
  });

  it("先生でも生徒でもない主体は、どの読み取りも断る", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await s.archive();
      const unknown = { userId: s.teacher.userId, role: "guest" } as unknown as typeof s.teacher;
      for (const read of [listArchivedYears(db, unknown), listArchivedWorks(db, unknown, s.yearId), getArchivedWork(db, unknown, s.ok.id)]) {
        await expect(read).rejects.toMatchObject({ name: "ArchiveError", code: "forbidden" });
      }
    });
  });

  it("削除したコメントは、本文と投稿者名を返さない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db);
      await db.comment.updateMany({ where: { presentation: { teamId: s.ok.id } }, data: { isDeleted: true } });
      await s.archive();
      const work = await getArchivedWork(db, s.other, s.ok.id);
      expect(work.occasions[0].comments[0]).toMatchObject({ isDeleted: true, body: null, authorName: null });
    });
  });
});
