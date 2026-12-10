import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { getMemberLinks, linkMember, unlinkMember } from "@/lib/data/member-link";
import { createTeam } from "@/lib/data/teams";
import { describeDb } from "@/test/describe-db";

// DB を使うテスト。流儀は teams.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。

type Db = Parameters<typeof getMemberLinks>[0] & Parameters<typeof createTeam>[0];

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

const teacher = { userId: "teacher-1", role: "teacher" } as const;
const student = { userId: "student-1", role: "student" } as const;

async function seedTeam(db: Db, members: string[], year = 9001, name = "Cheers") {
  const fy = await db.fiscalYear.upsert({
    where: { year },
    update: {},
    create: { year, classes: { create: [{ name: "IG21" }] } },
    select: { id: true, classes: { select: { id: true } } },
  });
  return createTeam(db, teacher, { classId: fy.classes[0].id, name, members });
}

const seedUser = (db: Db, key: string, name: string, role = "student") => db.user.create({ data: { email: `${key}@example.invalid`, name, role } });

const linkedUser = async (db: Db, memberId: number) => (await db.teamMember.findUniqueOrThrow({ where: { id: memberId } })).userId;

describeDb("先生の手作業の結びつけ・解除", () => {
  it("候補は、どの行にも結ばれていない生徒だけ。結んだ行は、アドレスが分かる", async () => {
    await inTransaction(async (db) => {
      const team = await seedTeam(db, ["A", "B"]);
      const a = await seedUser(db, "link-a", "a");
      const b = await seedUser(db, "link-b", "b");
      const t = await seedUser(db, "link-t", "t", "teacher");
      await linkMember(db, teacher, team.members[0].id, a.id);
      const links = await getMemberLinks(db, teacher, team.id);
      expect(links.accounts).toEqual({ [team.members[0].id]: "link-a@example.invalid" });
      const ids = links.candidates.map((c) => c.id);
      expect(ids).toContain(b.id);
      expect(ids).not.toContain(a.id);
      expect(ids).not.toContain(t.id);
    });
  });

  it("解除すると user_id が空になる", async () => {
    await inTransaction(async (db) => {
      const team = await seedTeam(db, ["A"]);
      const a = await seedUser(db, "a", "a");
      await linkMember(db, teacher, team.members[0].id, a.id);
      await unlinkMember(db, teacher, team.members[0].id);
      expect(await linkedUser(db, team.members[0].id)).toBeNull();
    });
  });

  it("生徒は、一覧も結ぶ操作も解除もできない", async () => {
    await inTransaction(async (db) => {
      const team = await seedTeam(db, ["A"]);
      const a = await seedUser(db, "a", "a");
      await expect(getMemberLinks(db, student, team.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(linkMember(db, student, team.members[0].id, a.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(unlinkMember(db, student, team.members[0].id)).rejects.toMatchObject({ code: "forbidden" });
      expect(await linkedUser(db, team.members[0].id)).toBeNull();
    });
  });

  it("先生のアカウントは結べない。結ばれた行は上書きできない。無い行はそう返す", async () => {
    await inTransaction(async (db) => {
      const team = await seedTeam(db, ["A"]);
      const a = await seedUser(db, "a", "a");
      const b = await seedUser(db, "b", "b");
      const t = await seedUser(db, "t", "t", "teacher");
      const member = team.members[0].id;
      await expect(linkMember(db, teacher, member, t.id)).rejects.toMatchObject({ code: "user_not_linkable" });
      await linkMember(db, teacher, member, a.id);
      await expect(linkMember(db, teacher, member, b.id)).rejects.toMatchObject({ code: "member_already_linked" });
      await expect(linkMember(db, teacher, 2_000_000_000, b.id)).rejects.toMatchObject({ code: "member_not_found" });
      expect(await linkedUser(db, member)).toBe(a.id);
    });
  });

  it("別の行に結ばれた人は結べない", async () => {
    await inTransaction(async (db) => {
      const team = await seedTeam(db, ["A", "B"]);
      const a = await seedUser(db, "a", "a");
      await linkMember(db, teacher, team.members[0].id, a.id);
      // DB のエラーはトランザクションを中止するので、最後に置く。
      await expect(linkMember(db, teacher, team.members[1].id, a.id)).rejects.toMatchObject({ code: "user_already_linked" });
    });
  });
});
