import sharp from "sharp";
import { expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { composeBooklet, renderSummaryBooklet, renderSummaryPreview, type BookletTeam } from "@/lib/pdf/summary-booklet";
import { readPdfText } from "@/test/pdf-text";

// 5-2 の仮置きの組み方が、実際に PDF になることを見る。見た目（行の切れ目・字の大きさ）は、PDF を目で見て確かめる。
// ここで確かめるのは、日本語と画像が入ること・1 チーム 1 ページに固定してはみ出しを切ること（decisions.md 2026-11-30 の概要ページの形の行 ②）・目次とページ番号・
// 生成の時間（decisions.md 2026-11-06：20 チーム分で 3 秒以内）。
// ページ数は、先頭の目次を含む（decisions.md 2026-11-24）。

async function jpeg(color: string): Promise<Uint8Array> {
  return sharp({ create: { width: 1200, height: 675, channels: 3, background: color } }).jpeg().toBuffer();
}

// 紙面の上の位置と大きさ（pt）を添えた画像。
const placed = (data: Uint8Array, x = 50, y = 300, width = 240, height = 135) => ({ data, x, y, width, height });

const imageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Subtype\s*\/Image/g) ?? []).length;

// 全角の文を、指定の字数ぶん並べる。
const zen = (n: number) => "あ".repeat(n);

function team(over: Partial<BookletTeam> = {}): BookletTeam {
  return {
    className: "AI21",
    teamName: "チーム Cheers",
    memberNames: ["水戸", "蒲山", "鈴木"],
    workTitle: "卒業制作発表会の運営プラットフォーム",
    introduction: "資料の提出という行為が、提出管理・発表順整理・アーカイブを副産物として成立させる。",
    workOverview: "YSE Compass は、卒業制作発表会の運営を一か所にまとめる。",
    techStack: "TypeScript／Next.js／Prisma／PostgreSQL",
    closing: "今後は、ほかのチームにも使ってもらえるようにしたい。",
    extraSections: [],
    images: [],
    ...over,
  };
}

it("日本語の概要が、目次と 1 チーム 1 ページの PDF になる", async () => {
  const { pdf, pageCount } = await renderSummaryBooklet([team()]);
  expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(pageCount).toBe(2);
});

it("目次 1 ページと、チームの数だけの概要ページができる", async () => {
  const { pageCount } = await renderSummaryBooklet([team(), team({ teamName: "B" }), team({ teamName: "C" })]);
  expect(pageCount).toBe(4);
});

it("画像 0・1・2 枚のどれでも 1 ページに収まる", async () => {
  const a = await jpeg("#336699");
  const b = await jpeg("#993366");
  for (const images of [[], [placed(a)], [placed(a), placed(b, 300, 300)]]) {
    const { pageCount } = await renderSummaryBooklet([team({ images })]);
    expect(pageCount).toBe(2);
  }
});

it("空の芯の欄と、長い英数字の連なりがあっても作れる", async () => {
  const { pageCount } = await renderSummaryBooklet([
    team({ introduction: null, workOverview: "x".repeat(400), techStack: null, closing: null, workTitle: null }),
  ]);
  expect(pageCount).toBe(2);
});

it("字数があふれても、そのチームは 1 ページで、あふれた文字は出さない（はみ出しは切る）", async () => {
  const { pdf, pageCount } = await renderSummaryBooklet([team({ introduction: zen(4000), closing: "最後の節の文" })]);
  expect(pageCount).toBe(2);
  const text = (await readPdfText(pdf)).flatMap((p) => p.items.map((it) => it.str)).join("");
  expect(text).toContain("はじめに");
  expect(text).not.toContain("最後の節の文");
  expect(text.split("").filter((c) => c === "あ").length).toBeLessThan(4000);
});

it("画像は、紙面の端をまたいでも・紙面の外でも、ページを増やさない。端をまたぐ画像も載る", async () => {
  const a = await jpeg("#336699");
  const b = await jpeg("#993366");
  // 左上へはみ出す・下端をまたぐ（次のページへ送られずに 1 ページ目に出る）。
  const { pdf, pageCount } = await renderSummaryBooklet([team({ images: [placed(a, -60, -40, 300, 200), placed(b, 450, 700, 200, 300)] })]);
  expect(pageCount).toBe(2);
  expect(imageCount(pdf)).toBe(2);
  // 紙面の完全に外でも、ページは増え続けない。
  const outside = await renderSummaryBooklet([team({ images: [placed(a, 50, 900, 200, 300)] })]);
  expect(outside.pageCount).toBe(2);
});

it("文字の切れる位置は、画像の有無と位置で変わらない", async () => {
  const a = await jpeg("#336699");
  const lastText = async (images: BookletTeam["images"]) => {
    const { pdf } = await renderSummaryBooklet([team({ introduction: zen(4000), images })]);
    const page = (await readPdfText(pdf))[1];
    return page.items.filter((it) => it.y > 48).map((it) => it.str).join("").length;
  };
  const none = await lastText([]);
  expect(await lastText([placed(a)])).toBe(none);
  expect(await lastText([placed(a, 450, 700, 200, 300)])).toBe(none);
});

it("プレビューは、そのチームの 1 ページだけで、目次とページ番号を出さない", async () => {
  const a = await jpeg("#336699");
  const pdf = await renderSummaryPreview(team({ introduction: zen(4000), images: [placed(a)] }));
  const pages = await readPdfText(pdf);
  expect(pages).toHaveLength(1);
  expect(pages[0].items.some((it) => it.str.includes("目次"))).toBe(false);
  expect(pages[0].items.filter((it) => it.y < 48)).toEqual([]);
  expect(imageCount(pdf)).toBe(1);
});

it("末尾近くの 1 バイトだけが違う画像も、チームごとに別の画像として入る", async () => {
  const base = await jpeg("#336699");
  // 0x80 以上は UTF-8 として不正な並びになり、Buffer.toString() では同じ文字（U+FFFD）にまとまる。
  const images = Array.from({ length: 5 }, (_, i) => {
    const copy = Buffer.from(base);
    copy[copy.length - 10] = 0x80 + i;
    return copy;
  });
  const { pdf } = await renderSummaryBooklet(images.map((image, i) => team({ teamName: `T${i}`, images: [placed(image)] })));
  expect(imageCount(pdf)).toBe(5);
});

it("20 チーム分の最悪ケース（全欄が上限近く・画像 2 枚・自由な欄 2 件）を 3 秒以内に作る", async () => {
  const a = await jpeg("#336699");
  const b = await jpeg("#993366");
  const worst = (i: number) =>
    team({
      teamName: `チーム ${i}`,
      introduction: zen(150),
      workOverview: zen(150),
      techStack: zen(150),
      closing: zen(150),
      extraSections: [
        { heading: "機能一覧", body: zen(150) },
        { heading: "画面の構成", body: zen(150) },
      ],
      images: [placed(a), placed(b, 300, 300)],
    });
  const started = performance.now();
  const { pageCount } = await renderSummaryBooklet(Array.from({ length: 20 }, (_, i) => worst(i)));
  const elapsed = performance.now() - started;
  console.log(`20 チーム分：${Math.round(elapsed)}ms・${pageCount} ページ`);
  expect(pageCount).toBe(21);
  expect(elapsed).toBeLessThan(3000);
}, 20000);

it("各チームの最初のページの番号は、目次を 1 として通しで数える", async () => {
  const { teamStartPages } = await renderSummaryBooklet([team({ teamName: "A" }), team({ teamName: "B" }), team({ teamName: "C" })]);
  expect(teamStartPages).toEqual([2, 3, 4]);
});

it("1 チームの字数があふれても、番号は 1 チーム 1 ページで続けて数える（あふれた分のページは数えない）", async () => {
  const { teamStartPages, pageCount, tocNumbersDropped } = await renderSummaryBooklet([
    team({ teamName: "A" }),
    team({ teamName: "B", introduction: zen(4000) }),
    team({ teamName: "C" }),
  ]);
  expect(teamStartPages).toEqual([2, 3, 4]);
  expect(pageCount).toBe(4);
  expect(tocNumbersDropped).toBe(false);
});

it("目次が複数ページになっても、番号は一致する", async () => {
  const teams = Array.from({ length: 80 }, (_, i) => team({ teamName: `チーム ${i}` }));
  const { teamStartPages, pageCount, tocNumbersDropped } = await renderSummaryBooklet(teams);
  const tocPages = teamStartPages[0] - 1;
  expect(tocPages).toBeGreaterThan(1);
  expect(pageCount).toBe(tocPages + 80);
  expect(teamStartPages[79]).toBe(tocPages + 80);
  expect(tocNumbersDropped).toBe(false);
}, 30000);

// 偽の pass が返す PDF（ページを捨てる処理が読めるように、白紙のページを並べた本物の PDF にする）。
async function blankPdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return Buffer.from(await doc.save());
}

it("番号を入れて組むと目次のページ数が変わったときは、その生成では番号の欄を落として組み直す", async () => {
  const pdf = await blankPdf(4);
  const calls: [number[] | null, number[] | null][] = [];
  const pass = async (numbers: number[] | null, toc: number[] | null) => {
    calls.push([numbers, toc]);
    // 1 回目は目次 1 ページ、番号を入れた 2 回目は目次 2 ページ（目次の番号の桁が増えて、目次があふれた場合の想定）。番号の欄を落とすと 1 ページに戻る。
    const starts = calls.length === 2 ? [3, 4] : [2, 3];
    return { pdf, starts };
  };
  const result = await composeBooklet(pass, 2);
  expect(calls).toEqual([
    [null, [0, 0]],
    [[2, 3], [2, 3]],
    [null, null],
    [[2, 3], null],
  ]);
  expect(result.tocNumbersDropped).toBe(true);
  expect(result.teamStartPages).toEqual([2, 3]);
  expect(result.pageCount).toBe(3);
});

it("最初のページの番号が取れなかった（全部 0 のまま）ときは、数えられないので失敗にする", async () => {
  const pdf = await blankPdf(2);
  const pass = async () => ({ pdf, starts: [0, 0] });
  await expect(composeBooklet(pass, 2)).rejects.toThrow("数えられなかった");
});

it("目次のページ数が変わらなければ、2 回組んで終わる（番号の欄を落とさない）。チームの 2 ページ目以降は捨てる", async () => {
  const pdf = await blankPdf(5);
  const calls: [number[] | null, number[] | null][] = [];
  const pass = async (numbers: number[] | null, toc: number[] | null) => {
    calls.push([numbers, toc]);
    // 1 番目のチームが 3 ページにあふれた場合（目次 1・チーム 1 が 2〜4・チーム 2 が 5）。
    return { pdf, starts: [2, 5] };
  };
  const result = await composeBooklet(pass, 2);
  expect(calls).toEqual([
    [null, [0, 0]],
    [[2, 3], [2, 3]],
  ]);
  expect(result.tocNumbersDropped).toBe(false);
  expect(result.teamStartPages).toEqual([2, 3]);
  expect(result.pageCount).toBe(3);
  expect((await PDFDocument.load(result.pdf)).getPageCount()).toBe(3);
});

it("本文の高さは、ページ番号を足しても・1 ページに切る形にしても変わらない（1 ページに収まる境目は、足す前と同じ 2020 字）", async () => {
  // 全角の introduction だけのチーム（メンバー 1 人）で、足す前の部品を 10 字刻みで測った境目（2020 字まで 1 ページ・2030 字で 2 ページ）。
  // 境目が動くと、1 ページ集約のための字数の測定（Issue #121）をやり直すことになる（decisions.md 2026-11-24 ①）。字体や寸法を変えたら、測り直して直す。
  // 1 ページに切る形では、ページ数は変わらないので、紙面に出た「あ」の数で、全部収まったかを見る。
  const only = (n: number) =>
    team({ teamName: "T", memberNames: ["a"], workTitle: "題", introduction: zen(n), workOverview: null, techStack: null, closing: null });
  const fits = async (n: number) => {
    const pages = await readPdfText((await renderSummaryBooklet([only(n)])).pdf);
    return pages[1].items.map((it) => it.str).join("").split("").filter((c) => c === "あ").length === n;
  };
  expect(await fits(2020)).toBe(true);
  expect(await fits(2030)).toBe(false);
});
