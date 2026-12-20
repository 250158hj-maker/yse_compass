import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { auth } from "@/auth";
import { PrismaClient } from "@/generated/prisma/client";
import { GET } from "@/app/api/timetable/[occasionId]/route";
import { createTeam } from "@/lib/data/teams";
import { setupFiscalYear, type Actor } from "@/lib/data/years";
import { describeDb } from "@/test/describe-db";

// 生成の入口の薄い層（サインインの確認・クエリの読み取り・エラーの HTTP への直し）を確かめる。規則と PDF の中身は lib/data/timetable-pdf.test.ts が見る。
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

function signInAs(role: "teacher" | "student" | null) {
  vi.mocked(auth).mockResolvedValue((role ? { user: { id: "1", role }, expires: "" } : null) as never);
}

const teacher: Actor = { userId: "1", role: "teacher" };

async function setup(db: Tx, year: number) {
  const { id: fiscalYearId } = await setupFiscalYear(db, teacher, { year, classNames: ["IG21"] });
  const klass = await db.schoolClass.findFirstOrThrow({ where: { fiscalYearId } });
  const occasion = await db.eventOccasion.findFirstOrThrow({ where: { fiscalYearId, kind: "企画" } });
  await createTeam(db, teacher, { classId: klass.id, name: "チームA", members: ["山田"] });
  return occasion.id;
}

const call = (occasionId: number | string, query = "") =>
  GET(new Request(`http://localhost/api/timetable/${occasionId}${query}`), { params: Promise.resolve({ occasionId: String(occasionId) }) });

describeDb("タイムテーブルの PDF の入口（GET /api/timetable/[occasionId]）", () => {
  it("未サインインは 401、生徒は 403。PDF は返さない", async () => {
    await inTransaction(async (db) => {
      const occasionId = await setup(db, 9961);
      signInAs(null);
      expect((await call(occasionId)).status).toBe(401);
      signInAs("student");
      const res = await call(occasionId);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ code: "forbidden" });
    });
  });

  it("先生は PDF を受け取れる。既定は別タブで開く形（inline）で、キャッシュさせない", async () => {
    await inTransaction(async (db) => {
      const occasionId = await setup(db, 9962);
      signInAs("teacher");
      const res = await call(occasionId);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
      expect(res.headers.get("Content-Disposition")).toBe(`inline; filename="timetable.pdf"; filename*=UTF-8''${encodeURIComponent("9962_企画発表会_タイムテーブル.pdf")}`);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    });
  });

  it("?download=1 はダウンロード（attachment）になる", async () => {
    await inTransaction(async (db) => {
      const occasionId = await setup(db, 9963);
      signInAs("teacher");
      const res = await call(occasionId, "?download=1");
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Disposition")).toBe(`attachment; filename="timetable.pdf"; filename*=UTF-8''${encodeURIComponent("9963_企画発表会_タイムテーブル.pdf")}`);
    });
  });

  it("発表会の ID が ID の形でない・存在しないときは、400・404", async () => {
    await inTransaction(async (db) => {
      const occasionId = await setup(db, 9964);
      signInAs("teacher");
      const invalid = await call("abc");
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toEqual({ code: "invalid_input" });
      expect((await call(`${occasionId}.0`)).status).toBe(400);
      expect((await call(2_000_000_000)).status).toBe(404);
    });
  });
});
