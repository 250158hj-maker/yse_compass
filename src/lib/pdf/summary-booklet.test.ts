import sharp from "sharp";
import { expect, it } from "vitest";
import { renderSummaryBooklet, renderSummaryPreview, type BookletTeam } from "@/lib/pdf/summary-booklet";
import { readPdfText } from "@/test/pdf-text";

// 5-2 の仮置きの組み方が、実際に PDF になることを見る。見た目（行の切れ目・字の大きさ）は、PDF を目で見て確かめる。
// ここで確かめるのは、日本語と画像が入ること・1 チーム 1 ページに固定してはみ出しを切ること（decisions.md 2026-11-30 の概要ページの形の行 ②）・目次とページ番号・
// 生成の時間（decisions.md 2026-11-06：20 チーム分で 3 秒以内）。
// ページ数は、表紙・目次・裏表紙を含む（このファイルでは「はじめに」を空にしている）。前後のページの中身は summary-booklet-front.test.ts が見る。

const render = (teams: BookletTeam[]) =>
  renderSummaryBooklet(teams, { fiscalYear: 2026, date: { year: 2026, month: 12, day: 17 }, departments: [], preface: "" });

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

it("日本語の概要が、前後のページと 1 チーム 1 ページの PDF になる", async () => {
  const { pdf, pageCount } = await render([team()]);
  expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(pageCount).toBe(4);
});

it("表紙・目次・裏表紙と、チームの数だけの概要ページができる", async () => {
  const { pageCount } = await render([team(), team({ teamName: "B" }), team({ teamName: "C" })]);
  expect(pageCount).toBe(6);
});

it("画像 0・1・2 枚のどれでも 1 ページに収まる", async () => {
  const a = await jpeg("#336699");
  const b = await jpeg("#993366");
  for (const images of [[], [placed(a)], [placed(a), placed(b, 300, 300)]]) {
    const { pageCount } = await render([team({ images })]);
    expect(pageCount).toBe(4);
  }
});

it("空の芯の欄と、長い英数字の連なりがあっても作れる", async () => {
  const { pageCount } = await render([
    team({ introduction: null, workOverview: "x".repeat(400), techStack: null, closing: null, workTitle: null }),
  ]);
  expect(pageCount).toBe(4);
});

it("字数があふれても、そのチームは 1 ページで、あふれた文字は出さない（はみ出しは切る）", async () => {
  const { pdf, pageCount } = await render([team({ introduction: zen(4000), closing: "最後の節の文" })]);
  expect(pageCount).toBe(4);
  const text = (await readPdfText(pdf)).flatMap((p) => p.items.map((it) => it.str)).join("");
  expect(text).toContain("はじめに");
  expect(text).not.toContain("最後の節の文");
  expect(text.split("").filter((c) => c === "あ").length).toBeLessThan(4000);
});

it("画像は、紙面の端をまたいでも・紙面の外でも、ページを増やさない。端をまたぐ画像も載る", async () => {
  const a = await jpeg("#336699");
  const b = await jpeg("#993366");
  // 左上へはみ出す・下端をまたぐ（次のページへ送られずに 1 ページ目に出る）。
  const { pdf, pageCount } = await render([team({ images: [placed(a, -60, -40, 300, 200), placed(b, 450, 700, 200, 300)] })]);
  expect(pageCount).toBe(4);
  expect(imageCount(pdf)).toBe(2);
  // 紙面の完全に外でも、ページは増え続けない。
  const outside = await render([team({ images: [placed(a, 50, 900, 200, 300)] })]);
  expect(outside.pageCount).toBe(4);
});

it("文字の切れる位置は、画像の有無と位置で変わらない", async () => {
  const a = await jpeg("#336699");
  const lastText = async (images: BookletTeam["images"]) => {
    const { pdf } = await render([team({ introduction: zen(4000), images })]);
    const page = (await readPdfText(pdf))[2];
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
  const { pdf } = await render(images.map((image, i) => team({ teamName: `T${i}`, images: [placed(image)] })));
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
  const { pageCount } = await render(Array.from({ length: 20 }, (_, i) => worst(i)));
  const elapsed = performance.now() - started;
  console.log(`20 チーム分：${Math.round(elapsed)}ms・${pageCount} ページ`);
  expect(pageCount).toBe(23);
  expect(elapsed).toBeLessThan(3000);
}, 20000);

it("1 チームの字数があふれても、あふれた分のページは残さない", async () => {
  const { pageCount, pdf } = await render([team({ teamName: "A" }), team({ teamName: "B", introduction: zen(4000) }), team({ teamName: "C" })]);
  expect(pageCount).toBe(6);
  expect(await readPdfText(pdf)).toHaveLength(6);
});

it("目次が複数ページになっても、全チームのページと裏表紙が残る", async () => {
  const { pdf, pageCount } = await render(Array.from({ length: 80 }, (_, i) => team({ teamName: `チーム ${i}` })));
  const pages = await readPdfText(pdf);
  const tocPages = pageCount - 80 - 2;
  expect(tocPages).toBeGreaterThan(1);
  expect(pages.at(-1)!.items.map((it) => it.str).join("")).toBe("横浜システム工学院専門学校");
}, 30000);

it("本文の高さは、ページ番号を足しても・1 ページに切る形にしても変わらない（1 ページに収まる境目は、足す前と同じ 2020 字）", async () => {
  // 全角の introduction だけのチーム（メンバー 1 人）で、足す前の部品を 10 字刻みで測った境目（2020 字まで 1 ページ・2030 字で 2 ページ）。
  // 境目が動くと、1 ページ集約のための字数の測定（Issue #121）をやり直すことになる（decisions.md 2026-11-24 ①）。字体や寸法を変えたら、測り直して直す。
  // 1 ページに切る形では、ページ数は変わらないので、紙面に出た「あ」の数で、全部収まったかを見る。
  const only = (n: number) =>
    team({ teamName: "T", memberNames: ["a"], workTitle: "題", introduction: zen(n), workOverview: null, techStack: null, closing: null });
  const fits = async (n: number) => {
    const pages = await readPdfText((await render([only(n)])).pdf);
    return pages[2].items.map((it) => it.str).join("").split("").filter((c) => c === "あ").length === n;
  };
  expect(await fits(2020)).toBe(true);
  expect(await fits(2030)).toBe(false);
});
