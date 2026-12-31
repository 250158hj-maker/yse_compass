import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { auth } from "@/auth";
import { PrismaClient } from "@/generated/prisma/client";
import { GET } from "@/app/api/summary-paper/[occasionId]/[teamId]/route";
import { createTeam } from "@/lib/data/teams";
import { setupFiscalYear, type Actor } from "@/lib/data/years";
import { describeDb } from "@/test/describe-db";

// 紙面の PDF の入口で、発表詳細と同じ人だけに返ることを確かめる。PDF の中身は lib/pdf のテストが見る。
// 流儀は api/summary-booklet の route.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。
const holder = vi.hoisted(() => ({ db: null as unknown as Record<string, unknown> }));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_, key) => holder.db[key as string] }) }));

class Rollback extends Error {}

let client: PrismaClient;

beforeAll(() => {
  if (!process.env.DATABASE_URL) return;
  client = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 10 }) });
});

afterAll(async () => {
  await client?.$disconnect();
});

beforeEach(() => {
  vi.mocked(auth).mockReset();
});

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

async function inTransaction(fn: (db: Tx) => Promise<void>) {
  try {
    await client.$transaction(async (tx) => {
      holder.db = tx as never;
      await fn(tx);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

function signInAs(actor: Actor | null) {
  vi.mocked(auth).mockResolvedValue((actor ? { user: { id: actor.userId, role: actor.role }, expires: "" } : null) as never);
}

const teacher: Actor = { userId: "1", role: "teacher" };

// 企画の発表会に、概要のあるチームと、ほかのチーム（それぞれ生徒 1 人を結びつける）を作る。
async function setup(db: Tx, year: number) {
  const { id: fiscalYearId } = await setupFiscalYear(db, teacher, { year, classNames: ["IG21"] });
  const klass = await db.schoolClass.findFirstOrThrow({ where: { fiscalYearId } });
  const occasion = await db.eventOccasion.findFirstOrThrow({ where: { fiscalYearId, kind: "企画" } });
  const make = async (name: string, email: string) => {
    const team = await createTeam(db, teacher, { classId: klass.id, name, members: ["山田"] });
    const user = await db.user.create({ data: { email, name: "山田", role: "student" } });
    await db.teamMember.update({ where: { id: team.members[0].id }, data: { userId: user.id } });
    return { teamId: team.id, actor: { userId: String(user.id), role: "student" } as Actor };
  };
  const own = await make("チームA", `a${year}@example.invalid`);
  const other = await make("チームB", `b${year}@example.invalid`);
  const now = new Date();
  await db.summary.create({ data: { teamId: own.teamId, eventOccasionId: occasion.id, introduction: "はじめに", firstSubmittedAt: now, lastSubmittedAt: now } });
  return { fiscalYearId, occasionId: occasion.id, own, other };
}

const call = (occasionId: number | string, teamId: number | string) =>
  GET(new Request(`http://localhost/api/summary-paper/${occasionId}/${teamId}`), { params: Promise.resolve({ occasionId: String(occasionId), teamId: String(teamId) }) });

async function expectPdf(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get("Content-Type")).toBe("application/pdf");
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
}

async function expectCode(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ code });
}

// PDF を実際に組むので、既定の 5 秒では足りないことがある。
describeDb("概要の紙面の PDF の入口（GET /api/summary-paper/[occasionId]/[teamId]）", { timeout: 30_000 }, () => {
  it("サインインしていなければ 401", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9971);
      signInAs(null);
      await expectCode(await call(s.occasionId, s.own.teamId), 401, "unauthenticated");
    });
  });

  it("公開前は、先生とそのチームの生徒に返し、ほかのチームの生徒は 403", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9972);
      signInAs(teacher);
      await expectPdf(await call(s.occasionId, s.own.teamId));
      signInAs(s.own.actor);
      await expectPdf(await call(s.occasionId, s.own.teamId));
      signInAs(s.other.actor);
      await expectCode(await call(s.occasionId, s.own.teamId), 403, "forbidden");
    });
  });

  it("公開後は、ほかのチームの生徒にも返す", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9973);
      await db.eventOccasion.update({ where: { id: s.occasionId }, data: { isPublished: true } });
      signInAs(s.other.actor);
      await expectPdf(await call(s.occasionId, s.own.teamId));
    });
  });

  it("アーカイブ済みの年度は、先生に返し、生徒は自分のチームでも 404", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9974);
      await db.eventOccasion.update({ where: { id: s.occasionId }, data: { isPublished: true } });
      await db.fiscalYear.update({ where: { id: s.fiscalYearId }, data: { isArchived: true } });
      signInAs(teacher);
      await expectPdf(await call(s.occasionId, s.own.teamId));
      for (const actor of [s.own.actor, s.other.actor]) {
        signInAs(actor);
        await expectCode(await call(s.occasionId, s.own.teamId), 404, "occasion_not_found");
      }
    });
  });

  it("概要が無いチームは 404。ID の形でなければ 400、無い ID は 404", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9975);
      signInAs(teacher);
      await expectCode(await call(s.occasionId, s.other.teamId), 404, "summary_not_found");
      await expectCode(await call("abc", s.own.teamId), 400, "invalid_input");
      await expectCode(await call(s.occasionId, "1.0"), 400, "invalid_input");
      await expectCode(await call(2_000_000_000, s.own.teamId), 404, "occasion_not_found");
    });
  });
});
