import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { createCallbacks } from "@/lib/auth/callbacks";
import { linkMemberByEmail, linkUserByEmail } from "@/lib/data/member-email-link";
import { getMemberLinks, unlinkMember } from "@/lib/data/member-link";
import { TeamError, addMember, createTeam, setMemberEmail } from "@/lib/data/teams";
import { describeDb } from "@/test/describe-db";

// 対応: decisions.md 2026-12-15（メールアドレスの一致で自動で結ぶ）。流儀は member-link.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。

type Db = Parameters<typeof createTeam>[0] & Parameters<typeof linkUserByEmail>[0] & Parameters<typeof getMemberLinks>[0] & Parameters<typeof createCallbacks>[0];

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

async function seedTeam(db: Db, members: string[], memberEmails: (string | null)[], year = 9002, name = "Cheers") {
  const fy = await db.fiscalYear.upsert({
    where: { year },
    update: {},
    create: { year, classes: { create: [{ name: "IG21" }] } },
    select: { id: true, classes: { select: { id: true } } },
  });
  return createTeam(db, teacher, { classId: fy.classes[0].id, name, members, memberEmails });
}

const seedUser = (db: Db, key: string, role = "student") => db.user.create({ data: { email: `${key}@example.invalid`, name: key, role } });
const linkedUser = async (db: Db, memberId: number) => (await db.teamMember.findUniqueOrThrow({ where: { id: memberId } })).userId;

describeDb("メールの一致で、メンバー行と生徒の利用者を結ぶ", () => {
  it("名簿にメールを入れてチームを作ると、すでにサインイン済みの生徒と結ばれる（大文字小文字・前後の空白は区別しない）", async () => {
    await inTransaction(async (db) => {
      const a = await seedUser(db, "auto-a");
      const team = await seedTeam(db, ["A", "B"], ["  AUTO-A@Example.Invalid ", null]);
      expect(await linkedUser(db, team.members[0].id)).toBe(a.id);
      expect(await linkedUser(db, team.members[1].id)).toBeNull();
    });
  });

  it("あとからサインインしたとき、メールが一致する未結びつきの行に結ばれる（jwt）。メールを入れていない行は結ばれない", async () => {
    await inTransaction(async (db) => {
      const team = await seedTeam(db, ["A", "B"], ["auto-b@example.invalid", null]);
      const cb = createCallbacks(db, "example.invalid");
      const token = await cb.jwt!({ token: {}, account: { provider: "google" }, profile: { email: "auto-b@example.invalid", name: "b", hd: "example.invalid", email_verified: true } } as never);
      expect(await linkedUser(db, team.members[0].id)).toBe((token as { userId: number }).userId);
      expect(await linkedUser(db, team.members[1].id)).toBeNull();
    });
  });

  it("先生のアカウントは、メールが一致しても結ばない", async () => {
    await inTransaction(async (db) => {
      const t = await seedUser(db, "auto-t", "teacher");
      const team = await seedTeam(db, ["A"], ["auto-t@example.invalid"]);
      expect(await linkMemberByEmail(db, team.members[0].id)).toBe(false);
      const cb = createCallbacks(db, "example.invalid");
      await cb.jwt!({ token: {}, account: { provider: "google" }, profile: { email: t.email, name: "t", hd: "example.invalid", email_verified: true } } as never);
      expect(await linkedUser(db, team.members[0].id)).toBeNull();
    });
  });

  it("一致する行が 0 件・複数件のときは結ばない（先生の手動に回す）", async () => {
    await inTransaction(async (db) => {
      const none = await seedUser(db, "auto-none");
      expect(await linkUserByEmail(db, none)).toBe(false);

      const dup = await seedUser(db, "auto-dup");
      const team = await seedTeam(db, ["A", "B"], ["auto-dup@example.invalid", "AUTO-DUP@example.invalid"]);
      expect(await linkUserByEmail(db, dup)).toBe(false);
      expect(await linkedUser(db, team.members[0].id)).toBeNull();
      expect(await linkedUser(db, team.members[1].id)).toBeNull();
    });
  });

  it("利用者が複数（大文字小文字だけ違う 2 件）一致するときは結ばない", async () => {
    await inTransaction(async (db) => {
      await db.user.create({ data: { email: "auto-case@example.invalid", name: "x", role: "student" } });
      await db.user.create({ data: { email: "Auto-Case@example.invalid", name: "y", role: "student" } });
      const team = await seedTeam(db, ["A"], ["auto-case@example.invalid"]);
      expect(await linkedUser(db, team.members[0].id)).toBeNull();
    });
  });

  it("すでに結ばれている行は上書きしない。すでに別の行に結ばれた利用者は、別の行に結ばない", async () => {
    await inTransaction(async (db) => {
      const a = await seedUser(db, "auto-keep-a");
      const b = await seedUser(db, "auto-keep-b");
      const team = await seedTeam(db, ["A", "B"], [null, null]);
      await db.teamMember.update({ where: { id: team.members[0].id }, data: { userId: a.id, email: "auto-keep-b@example.invalid" } });
      expect(await linkMemberByEmail(db, team.members[0].id)).toBe(false);
      expect(await linkedUser(db, team.members[0].id)).toBe(a.id);

      await db.teamMember.update({ where: { id: team.members[1].id }, data: { email: "auto-keep-a@example.invalid" } });
      expect(await linkMemberByEmail(db, team.members[1].id)).toBe(false);
      expect(await linkUserByEmail(db, a)).toBe(false);
      expect(await linkedUser(db, team.members[1].id)).toBeNull();
      expect(b.id).not.toBe(a.id);
    });
  });

  it("メンバーを足す・メールを入れ直すときも結ぶ。メールを消しても、結びつきは外れない", async () => {
    await inTransaction(async (db) => {
      const c = await seedUser(db, "auto-c");
      const d = await seedUser(db, "auto-d");
      const team = await seedTeam(db, ["A"], [null]);
      const added = await addMember(db, teacher, team.id, "C", "auto-c@example.invalid");
      expect(await linkedUser(db, added.id)).toBe(c.id);

      await setMemberEmail(db, teacher, team.members[0].id, "auto-d@example.invalid");
      expect(await linkedUser(db, team.members[0].id)).toBe(d.id);

      await setMemberEmail(db, teacher, team.members[0].id, null);
      expect(await linkedUser(db, team.members[0].id)).toBe(d.id);
    });
  });

  it("先生が解除すると、行のメールも空になり、次のサインインで結び直されない", async () => {
    await inTransaction(async (db) => {
      const a = await seedUser(db, "auto-unlink");
      const team = await seedTeam(db, ["A"], ["auto-unlink@example.invalid"]);
      expect(await linkedUser(db, team.members[0].id)).toBe(a.id);

      await unlinkMember(db, teacher, team.members[0].id);
      const row = await db.teamMember.findUniqueOrThrow({ where: { id: team.members[0].id } });
      expect(row).toMatchObject({ userId: null, email: null });

      const cb = createCallbacks(db, "example.invalid");
      await cb.jwt!({ token: {}, account: { provider: "google" }, profile: { email: a.email, name: "a", hd: "example.invalid", email_verified: true } } as never);
      expect(await linkedUser(db, team.members[0].id)).toBeNull();
    });
  });

  it("結びつけが失敗しても、サインインは通る（メールは記録に出さない）", async () => {
    await inTransaction(async (db) => {
      const broken = { user: db.user, teamMember: { findUnique: () => Promise.reject(Object.assign(new Error("secret@example.invalid"), { code: "P2022" })) } };
      const cb = createCallbacks(broken as never, "example.invalid");
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const token = await cb.jwt!({ token: {}, account: { provider: "google" }, profile: { email: "auto-fail@example.invalid", name: "f", hd: "example.invalid", email_verified: true } } as never);
        expect(token).toMatchObject({ role: "student" });
        expect(JSON.stringify(spy.mock.calls)).not.toContain("secret@example.invalid");
      } finally {
        spy.mockRestore();
      }
    });
  });

  it("メールの中の _ と % は、ふつうの文字として比べる（任意の文字に一致しない）", async () => {
    await inTransaction(async (db) => {
      const u = await seedUser(db, "auto_wild");
      const team = await seedTeam(db, ["A", "B"], ["autoxwild@example.invalid", "auto%@example.invalid"]);
      expect(await linkedUser(db, team.members[0].id)).toBeNull();
      expect(await linkedUser(db, team.members[1].id)).toBeNull();
      expect(await linkUserByEmail(db, u)).toBe(false);
    });
  });

  it("メールの列と一覧は先生だけが読める。生徒は弾く。メールの入力と変更も先生だけ", async () => {
    await inTransaction(async (db) => {
      const team = await seedTeam(db, ["A", "B"], ["roster-a@example.invalid", null]);
      const links = await getMemberLinks(db, teacher, team.id);
      expect(links.rosterEmails).toEqual({ [team.members[0].id]: "roster-a@example.invalid" });
      await expect(getMemberLinks(db, student, team.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(setMemberEmail(db, student, team.members[0].id, "x@example.invalid")).rejects.toBeInstanceOf(TeamError);
      await expect(setMemberEmail(db, teacher, 2147483000, "x@example.invalid")).rejects.toMatchObject({ code: "member_not_found" });
    });
  });

  it("memberEmails の数が members と合わないときは invalid_input", async () => {
    await inTransaction(async (db) => {
      await expect(seedTeam(db, ["A", "B"], ["only-one@example.invalid"])).rejects.toMatchObject({ code: "invalid_input" });
    });
  });
});
