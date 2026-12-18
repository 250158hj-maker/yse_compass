import { PrismaPg } from "@prisma/adapter-pg";
import { getDocument, OPS, Util } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { getSummaryImages, MAX_SUMMARY_TEXT_LENGTH, previewSummary, saveSummary, type SummaryInput } from "@/lib/data/summaries";
import { readPdfText } from "@/test/pdf-text";
import { setOccasionPublished } from "@/lib/data/slots";
import { generateSummaryBooklet } from "@/lib/data/summary-booklet";
import { createTeam } from "@/lib/data/teams";
import { setupFiscalYear, setYearArchived, type Actor } from "@/lib/data/years";
import { IMAGE_LONG_EDGE_PX, MAX_SUMMARY_IMAGES } from "@/lib/summary-image-rules";
import { describeDb } from "@/test/describe-db";

// DB を使うテスト。流儀は summaries.test.ts と同じ（各テストはトランザクションの中で動かし、最後に取り消す）。
// 画像の取り込み（向き・縮小・形式）の細部は summary-image.test.ts が見る。ここは、保存・取得・認可・日時の動きを見る。
// 概要の行を保存したあとの失敗（指す先の無い keep）が取り消されることは、下の keep のテストが確かめる。画像の入れ替えの途中（消したあと・入れる前）の失敗は、確かめていない。

type Db = Parameters<typeof saveSummary>[0] & Parameters<typeof setupFiscalYear>[0] & Parameters<typeof createTeam>[0] & Parameters<typeof setOccasionPublished>[0] & Pick<PrismaClient, "user" | "schoolClass" | "work" | "presentation" | "$transaction">;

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
const T0 = new Date("2026-11-01T00:00:00Z");
const T1 = new Date("2026-11-02T00:00:00Z");

async function setup(db: Db, year: number) {
  const { id: fiscalYearId } = await setupFiscalYear(db, teacher, { year, classNames: ["IG21"] });
  const klass = await db.schoolClass.findFirstOrThrow({ where: { fiscalYearId } });
  const occasion = await db.eventOccasion.findFirstOrThrow({ where: { fiscalYearId, kind: "企画" } });
  const make = async (name: string) => {
    const team = await createTeam(db, teacher, { classId: klass.id, name, members: ["山田"] });
    const user = await db.user.create({ data: { email: `${name}@example.invalid`, name: "山田", role: "student" } });
    await db.teamMember.update({ where: { id: team.members[0].id }, data: { userId: user.id } });
    return { teamId: team.id, actor: { userId: String(user.id), role: "student" } as Actor };
  };
  return { fiscalYearId, occasionId: occasion.id, a: await make(`A${year}`), b: await make(`B${year}`) };
}

const TEXT: SummaryInput = { introduction: "はじめに", workOverview: "作品概要" };

// 色の違う JPEG（どの画像かを取り出したあとの色で見分けるため）。
const jpeg = (color: string, width = 300, height = 200) => sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();
// 紙面の上の位置と大きさ（pt）。値そのものはどれでもよい（取り込みの検査とは関係しない）。
const AT = { x: 36, y: 120, width: 240, height: 160 };
// 新しい画像を、位置と大きさを添えて渡す形にする。
const img = (data: Uint8Array, at: { x: number; y: number; width: number; height: number } = AT) => ({ data, ...at });
const RED = "#ff0000";
const BLUE = "#0000ff";
const GREEN = "#00ff00";

// 保存された画像の先頭の 1 画素（R, G, B）。JPEG の誤差があるので、どの色に近いかだけを見る。
async function firstPixel(data: Uint8Array) {
  const { data: raw } = await sharp(data).raw().toBuffer({ resolveWithObject: true });
  return [raw[0], raw[1], raw[2]];
}

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ name: "SubmissionError", code });
}

describeDb("saveSummary の画像（06 summary_images・H-52・H-53 の先行方針）", () => {
  it("画像つきで保存すると、取り込みの形（JPEG・長辺 1200px 以内）で、並びの順に保存される", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9851);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED, 3000, 2000)), img(await jpeg(BLUE))] }, T0);
      const images = await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId);
      expect(images.map((x) => x.displayOrder)).toEqual([1, 2]);
      const first = await sharp(images[0].imageData).metadata();
      expect([first.format, first.width, first.height]).toEqual(["jpeg", IMAGE_LONG_EDGE_PX, 800]);
      expect((await firstPixel(images[0].imageData))[0]).toBeGreaterThan(200); // 1 枚目は赤
      expect((await firstPixel(images[1].imageData))[2]).toBeGreaterThan(200); // 2 枚目は青
    });
  });

  it("images を指定しない保存は、いまの画像を変えない。空の配列は、画像をすべて消す", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9852);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, introduction: "直した" }, T1);
      expect(await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId)).toHaveLength(1);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [] }, T1);
      expect(await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId)).toHaveLength(0);
    });
  });

  it("差し替えでは、画像を入れ替える（枚数が減っても、並びの重複で失敗しない）。他のチームの画像は変えない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9853);
      await saveSummary(db, s.b.actor, s.b.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(GREEN))] }, T0);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED)), img(await jpeg(BLUE))] }, T0);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(BLUE))] }, T1);
      const a = await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId);
      expect(a.map((x) => x.displayOrder)).toEqual([1]);
      expect((await firstPixel(a[0].imageData))[2]).toBeGreaterThan(200);
      expect(await getSummaryImages(db, s.b.actor, s.b.teamId, s.occasionId)).toHaveLength(1);
    });
  });

  it("画像だけを変えた保存でも、最終更新日時が進む。初回提出日時は変わらない（06 summary_images の注）", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9854);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      const saved = await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(BLUE))] }, T1);
      expect(saved.firstSubmittedAt).toEqual(T0);
      expect(saved.lastSubmittedAt).toEqual(T1);
    });
  });

  it("枚数が上限を超える・画像でない・形式が合わないときは invalid_image で、本文も画像も保存しない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9855);
      const tooMany = await Promise.all(Array.from({ length: MAX_SUMMARY_IMAGES + 1 }, async () => img(await jpeg(RED))));
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: tooMany }, T0), "invalid_image");
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED)), img(Buffer.from("画像ではない"))] }, T0), "invalid_image");
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await sharp({ create: { width: 20, height: 20, channels: 3, background: RED } }).webp().toBuffer())] }, T0), "invalid_image");
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: "文字列" as never }, T0), "invalid_image");
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [[1, 2, 3]] as never }, T0), "invalid_image");
      expect(await db.summary.count({ where: { teamId: s.a.teamId } })).toBe(0);
      // すでに保存してあるときは、失敗しても、本文も画像もそのまま。
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, introduction: "直した", images: [img(Buffer.from("x"))] }, T1), "invalid_image");
      const kept = await db.summary.findFirstOrThrow({ where: { teamId: s.a.teamId } });
      expect([kept.introduction, kept.lastSubmittedAt]).toEqual(["はじめに", T0]);
      expect(await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId)).toHaveLength(1);
    });
  });

  it("画像だけで、本文の欄がすべて空の保存は、empty_summary（画像は本文の欄に数えない）", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9856);
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { images: [img(await jpeg(RED))] }, T0), "empty_summary");
      expect(await db.summary.count({ where: { teamId: s.a.teamId } })).toBe(0);
    });
  });

  it("位置と大きさを画像ごとに保存して返す。紙面の外の値・小数も、そのまま保存する（はみ出しは PDF で切る：H-80 ③ の既定）", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9871);
      const outside = { x: -50.5, y: 900, width: 700.25, height: 0.5 };
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED)), img(await jpeg(BLUE), outside)] }, T0);
      const images = await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId);
      expect(images.map(({ displayOrder, x, y, width, height }) => ({ displayOrder, x, y, width, height }))).toEqual([
        { displayOrder: 1, ...AT },
        { displayOrder: 2, ...outside },
      ]);
    });
  });

  it("keep で保存済みの画像を指すと、本体を送らずに、位置と大きさ・並びだけを変えられる。最終更新日時は進む", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9872);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED)), img(await jpeg(BLUE))] }, T0);
      const moved = { x: 300, y: 400, width: 120, height: 90 };
      // 並びを入れ替え（青を 1 枚目に）、赤の位置を変える。
      const saved = await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [{ keep: 2, ...AT }, { keep: 1, ...moved }] }, T1);
      expect(saved.lastSubmittedAt).toEqual(T1);
      const images = await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId);
      expect(images.map((x) => x.displayOrder)).toEqual([1, 2]);
      expect((await firstPixel(images[0].imageData))[2]).toBeGreaterThan(200); // 1 枚目は青
      expect((await firstPixel(images[1].imageData))[0]).toBeGreaterThan(200); // 2 枚目は赤
      expect({ x: images[1].x, y: images[1].y, width: images[1].width, height: images[1].height }).toEqual(moved);
      // 保存済みの 1 枚を残し、新しい 1 枚を足す。残さなかった画像は消える。
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [{ keep: 2, ...AT }, img(await jpeg(GREEN))] }, T1);
      const after = await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId);
      expect((await firstPixel(after[0].imageData))[0]).toBeGreaterThan(200); // 残した赤
      expect((await firstPixel(after[1].imageData))[1]).toBeGreaterThan(200); // 新しい緑
    });
  });

  it("keep が保存済みの画像を指していない・同じ画像を 2 回指す・data と keep の両方か片方も無い・位置と大きさが壊れているときは invalid_image で、何も変えない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9873);
      // 概要がまだ無いときの keep は、指す先が無い。
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [{ keep: 1, ...AT }] }, T0), "invalid_image");
      expect(await db.summary.count({ where: { teamId: s.a.teamId } })).toBe(0);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      const image = await jpeg(BLUE);
      const bad: unknown[][] = [
        [{ keep: 2, ...AT }],
        [{ keep: 1, ...AT }, { keep: 1, ...AT }],
        [{ keep: 0, ...AT }],
        [{ keep: "1", ...AT }],
        [{ data: image, keep: 1, ...AT }],
        [{ ...AT }],
        [{ data: image }],
        [img(image, { ...AT, x: Number.NaN })],
        [img(image, { ...AT, y: Number.POSITIVE_INFINITY })],
        [img(image, { ...AT, width: 0 })],
        [img(image, { ...AT, height: -1 })],
        [img(image, { ...AT, x: "10" as never })],
        [image],
      ];
      for (const images of bad) {
        await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, introduction: "直した", images: images as never }, T1), "invalid_image");
      }
      const kept = await db.summary.findFirstOrThrow({ where: { teamId: s.a.teamId } });
      expect([kept.introduction, kept.lastSubmittedAt]).toEqual(["はじめに", T0]);
      const images = await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId);
      expect(images.map(({ x, y, width, height }) => ({ x, y, width, height }))).toEqual([AT]);
    });
  });

  it("DB の CHECK も、有限でない値と、正でない幅・高さを断る（06 summary_images）", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9874);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      const raw = db as unknown as PrismaClient;
      // 失敗した文はトランザクションを中断させるので、確かめるのは 1 文だけ（NaN は、PostgreSQL ではどの数より大きい扱いで、'Infinity' との比べで外れる）。
      await expect(raw.$executeRawUnsafe(`UPDATE "summary_images" SET "x" = 'NaN' WHERE "summary_id" = (SELECT "id" FROM "summaries" WHERE "team_id" = ${s.a.teamId})`)).rejects.toThrow(/summary_images_placement_check/);
    });
  });

  it("認可・年度の確認が先：他チームの生徒・先生は、画像の検査より前に forbidden。アーカイブ済みの年度は year_archived", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9857);
      const bad = [img(Buffer.from("画像ではない"))];
      await expectError(saveSummary(db, s.b.actor, s.a.teamId, s.occasionId, { ...TEXT, images: bad }, T0), "forbidden");
      await expectError(saveSummary(db, teacher, s.a.teamId, s.occasionId, { ...TEXT, images: bad }, T0), "forbidden");
      await setYearArchived(db, teacher, s.fiscalYearId, true);
      await expectError(saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: bad }, T0), "year_archived");
    });
  });
});

describeDb("getSummaryImages（画像の取得：概要の本文と同じ線引き）", () => {
  it("概要が無い（未提出）・画像が無いときは、空の配列", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9861);
      expect(await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId)).toEqual([]);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, TEXT, T0);
      expect(await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId)).toEqual([]);
    });
  });

  it("公開前の発表会は、先生と自チームの生徒だけ。他チームの生徒は forbidden。公開後は他チームの生徒にも返す", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9862);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      expect(await getSummaryImages(db, teacher, s.a.teamId, s.occasionId)).toHaveLength(1);
      expect(await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId)).toHaveLength(1);
      await expectError(getSummaryImages(db, s.b.actor, s.a.teamId, s.occasionId), "forbidden");
      await setOccasionPublished(db, teacher, s.occasionId, true);
      expect(await getSummaryImages(db, s.b.actor, s.a.teamId, s.occasionId)).toHaveLength(1);
    });
  });

  it("アーカイブ済みの年度は、生徒には無いのと同じ結果。先生には返す。他のチームの画像は混ざらない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9863);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      await saveSummary(db, s.b.actor, s.b.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(BLUE)), img(await jpeg(GREEN))] }, T0);
      expect(await getSummaryImages(db, teacher, s.a.teamId, s.occasionId)).toHaveLength(1);
      await setYearArchived(db, teacher, s.fiscalYearId, true);
      await expectError(getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId), "occasion_not_found");
      expect(await getSummaryImages(db, teacher, s.b.teamId, s.occasionId)).toHaveLength(2);
    });
  });

  it("年度が違う組み合わせ・無い ID・先生でも生徒でもない主体・不正な ID を断る", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9864);
      const other = await setup(db, 9865);
      await expectError(getSummaryImages(db, teacher, s.a.teamId, other.occasionId), "occasion_not_found");
      await expectError(getSummaryImages(db, teacher, 2_000_000_000, s.occasionId), "occasion_not_found");
      await expectError(getSummaryImages(db, { userId: "1", role: "other" as never }, s.a.teamId, s.occasionId), "forbidden");
      await expectError(getSummaryImages(db, teacher, 0, s.occasionId), "invalid_input");
    });
  });
});

// PDF の 1 ページ目に置かれた画像を、描いた順に読む（元の画素の大きさと、紙面に置くときの変換行列）。
async function paintedImages(pdf: Uint8Array) {
  const task = getDocument({ data: new Uint8Array(pdf) });
  try {
    const { fnArray, argsArray } = await (await (await task.promise).getPage(1)).getOperatorList();
    const stack: number[][] = [];
    let matrix = [1, 0, 0, 1, 0, 0];
    const images: { pixels: number[]; matrix: number[] }[] = [];
    fnArray.forEach((fn, i) => {
      if (fn === OPS.save) stack.push(matrix);
      else if (fn === OPS.restore) matrix = stack.pop()!;
      else if (fn === OPS.transform) matrix = Util.transform(matrix, argsArray[i]);
      else if (fn === OPS.paintImageXObject) images.push({ pixels: [argsArray[i][1], argsArray[i][2]], matrix });
    });
    return images;
  } finally {
    await task.destroy();
  }
}

describeDb("previewSummary（SC-10 のプレビュー：保存前の入力から 1 ページの PDF）", () => {
  it("1 欄の長さの上限は保存と同じ。ちょうどは組め、超えると text_too_long", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9880);
      const preview = (introduction: string) => previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, { introduction });
      await expectError(preview("あ".repeat(MAX_SUMMARY_TEXT_LENGTH + 1)), "text_too_long");
      expect((await preview("あ".repeat(MAX_SUMMARY_TEXT_LENGTH))).byteLength).toBeGreaterThan(0);
    });
  });

  it("保存前の本文と、保存済みの画像の新しい位置で組む。1 ページで、DB は変えない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9881);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED)), img(await jpeg(BLUE))] }, T0);
      const pdf = await previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, { introduction: "まだ保存していない文", images: [{ keep: 2, x: 300, y: 500, width: 120, height: 80 }] });
      const pages = await readPdfText(pdf);
      expect(pages).toHaveLength(1);
      expect(pages[0].items.map((it) => it.str).join("")).toContain("まだ保存していない文");
      expect(pdf.toString("latin1").match(/\/Subtype\s*\/Image/g)).toHaveLength(1);
      const saved = await db.summary.findFirstOrThrow({ where: { teamId: s.a.teamId } });
      expect([saved.introduction, saved.lastSubmittedAt]).toEqual(["はじめに", T0]);
      expect(await getSummaryImages(db, s.a.actor, s.a.teamId, s.occasionId)).toHaveLength(2);
    });
  });

  it("images を省くと、保存済みの画像を、保存してある位置と大きさのまま並びの順に置く（空の配列は 0 枚）", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9883);
      const second = { x: 300, y: 500, width: 100, height: 100 };
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED, 300, 200)), img(await jpeg(BLUE, 200, 200), second)] }, T0);
      const preview = async (input: SummaryInput) => paintedImages(await previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, input));
      const omitted = await preview(TEXT);
      expect(omitted.map((image) => image.pixels)).toEqual([[300, 200], [200, 200]]);
      expect(omitted).toEqual(await preview({ ...TEXT, images: [{ keep: 1, ...AT }, { keep: 2, ...second }] }));
      expect(await preview({ ...TEXT, images: [] })).toEqual([]);
    });
  });

  it("新しい画像（data）・指す先の無い keep は invalid_image、全欄が空は empty_summary、他チームの生徒と先生は forbidden", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9882);
      await expectError(previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }), "invalid_image");
      await expectError(previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [{ keep: 1, ...AT }] }), "invalid_image");
      await expectError(previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, {}), "empty_summary");
      await expectError(previewSummary(db, s.b.actor, s.a.teamId, s.occasionId, TEXT), "forbidden");
      await expectError(previewSummary(db, teacher, s.a.teamId, s.occasionId, TEXT), "forbidden");
      // 概要が無くても、本文だけなら組める。
      expect((await readPdfText(await previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, TEXT))).length).toBe(1);
    });
  });
});

describeDb("previewSummary の線引き", () => {
  it("チームと年度の合わない発表会は occasion_not_found。公開した発表会でも、他チームの生徒は forbidden", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9884);
      const other = await setup(db, 9885);
      await expectError(previewSummary(db, s.a.actor, s.a.teamId, other.occasionId, TEXT), "occasion_not_found");
      await setOccasionPublished(db, teacher, s.occasionId, true);
      await expectError(previewSummary(db, s.b.actor, s.a.teamId, s.occasionId, TEXT), "forbidden");
    });
  });

  it("アーカイブ済みの年度でも、自チームの生徒は組める。他のチームの画像は混ざらない", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9886);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED, 300, 200))] }, T0);
      await saveSummary(db, s.b.actor, s.b.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(BLUE, 200, 200)), img(await jpeg(GREEN, 120, 80))] }, T0);
      await setYearArchived(db, teacher, s.fiscalYearId, true);
      const painted = await paintedImages(await previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, TEXT));
      expect(painted.map((image) => image.pixels)).toEqual([[300, 200]]);
      await expectError(previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [{ keep: 2, ...AT }] }), "invalid_image");
    });
  });
});

describeDb("プレビューと概要集は、同じ入力から同じ紙面になる（requirements.md §3-3 の受け入れ基準）", () => {
  it("ヘッダ（作品名・クラス・チーム名・メンバー名）と本文の文字と位置が、ページ番号を除いて一致する", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9881);
      // 結びついた利用者がいるメンバーは利用者の名前、いないメンバーはメンバー行の名前で出る。
      await db.user.update({ where: { id: Number(s.a.actor.userId) }, data: { name: "山田太郎" } });
      await db.teamMember.create({ data: { teamId: s.a.teamId, name: "佐藤" } });
      await db.work.upsert({ where: { teamId: s.a.teamId }, create: { teamId: s.a.teamId, title: "作品の名前" }, update: { title: "作品の名前" } });
      const input: SummaryInput = { ...TEXT, techStack: "道具", closing: "結び", extraSections: [{ heading: "自由な見出し", body: "自由な本文" }] };
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, input, T0);

      const preview = await readPdfText(await previewSummary(db, s.a.actor, s.a.teamId, s.occasionId, input));
      const booklet = await readPdfText((await generateSummaryBooklet(db, teacher, s.occasionId, { skipConfirmed: true })).pdf);

      const page = booklet[2].items.filter((item) => item.y > 40);
      expect(page).toEqual(preview[0].items);
      const printed = page.map((item) => item.str).join("");
      for (const word of ["作品の名前", "IG21", "A9881", "山田太郎・佐藤", "自由な本文", "結び"]) expect(printed).toContain(word);
    });
  });
});

describeDb("saveSummary の戻り値の画像（画面が、保存のあとに本体を取り直さないで済むように）", () => {
  it("保存した画像の並びの番号・位置・大きさを、本体を付けずに返す", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9871);
      const second = { x: 10, y: 20, width: 30, height: 40 };
      const saved = await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED)), img(await jpeg(BLUE), second)] }, T0);
      expect(saved.images).toStrictEqual([
        { displayOrder: 1, ...AT },
        { displayOrder: 2, ...second },
      ]);

      // 1 枚目を消すと、残った画像の番号は詰まる。
      const removed = await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [{ keep: 2, ...second }] }, T1);
      expect(removed.images).toStrictEqual([{ displayOrder: 1, ...second }]);
    });
  });

  it("images を指定しない保存でも、保存されている画像を返す。画像が無ければ空の配列", async () => {
    await inTransaction(async (db) => {
      const s = await setup(db, 9872);
      expect((await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, TEXT, T0)).images).toStrictEqual([]);
      await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, images: [img(await jpeg(RED))] }, T0);
      expect((await saveSummary(db, s.a.actor, s.a.teamId, s.occasionId, { ...TEXT, introduction: "直した" }, T1)).images).toStrictEqual([{ displayOrder: 1, ...AT }]);
    });
  });
});
