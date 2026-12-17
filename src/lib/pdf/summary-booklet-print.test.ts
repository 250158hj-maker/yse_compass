import { expect, it } from "vitest";
import { renderSummaryBooklet, type BookletTeam } from "@/lib/pdf/summary-booklet";
import { readPdfText, type PdfPageText } from "@/test/pdf-text";

// 紙（PDF）に印字された番号を、PDF から読んで確かめる（decisions.md 2026-11-24 ①②③）。
// summary-booklet.test.ts は、数えた番号（返り値）を見る。ここは、印字された文字と位置を見る（pdfjs-dist の getTextContent）。
const render = (teams: BookletTeam[]) =>
  renderSummaryBooklet(teams, { fiscalYear: 2026, date: { year: 2026, month: 12, day: 17 }, departments: [], preface: "" });

// 目次の行は、左の列にチーム名（x≈50）、右の端に番号。概要ページでは、チーム名は右上のメタの欄（x が大きい）にある。

const zen = (n: number) => "あ".repeat(n);

function team(over: Partial<BookletTeam> = {}): BookletTeam {
  return {
    className: "AI21",
    teamName: "チーム",
    memberNames: ["水戸", "蒲山"],
    workTitle: "作品",
    introduction: "はじめに。",
    workOverview: "概要。",
    techStack: "TypeScript",
    closing: "終わりに。",
    extraSections: [],
    images: [],
    ...over,
  };
}

const TOC_NAME_MAX_X = 100;
const isDigits = (s: string) => /^\d+$/.test(s);

// i 番目（0 始まり）のチームが、実際に始まるページ（1 始まり）。概要ページの右上のメタの欄にチーム名がある最初のページ。
function actualStart(pages: PdfPageText[], teamName: string): number {
  const index = pages.findIndex((p) => p.items.some((it) => it.str === teamName && it.x > TOC_NAME_MAX_X));
  return index + 1;
}

// 目次の行：左の列にチーム名がある行の、同じ高さの文字（チーム名・作品名・番号）。
function tocRow(pages: PdfPageText[], teamName: string) {
  for (const page of pages) {
    const name = page.items.find((it) => it.str === teamName && it.x < TOC_NAME_MAX_X);
    if (name) return page.items.filter((it) => Math.abs(it.y - name.y) < 1).sort((a, b) => a.x - b.x);
  }
  return [];
}

it("概要ページの下の余白の中央に、最初のチームを 1 とした番号が数字だけで出る。表紙・目次・裏表紙には出ない", async () => {
  const { pdf } = await render([team({ teamName: "チームA" }), team({ teamName: "チームB", introduction: zen(4000) }), team({ teamName: "チームC" })]);
  const pages = await readPdfText(pdf);
  expect(pages).toHaveLength(6); // 表紙・目次・A・B・C・裏表紙（B のあふれた分は切る）
  const numbers = pages.map((page) => page.items.filter((it) => it.y < 48 && isDigits(it.str)));
  expect(numbers.map((n) => n.map((it) => it.str))).toEqual([[], [], ["1"], ["2"], ["3"], []]);
  for (const [it] of numbers.slice(2, 5)) expect(Math.abs(it.x - pages[0].width / 2)).toBeLessThan(12);
});

it("目次の番号は、各チームの概要ページに印字した番号と一致する（目次が 2 ページ・1 チームがあふれる場合）", async () => {
  const teams = Array.from({ length: 40 }, (_, i) =>
    team({ teamName: `チーム${String(i).padStart(2, "0")}`, introduction: i === 4 ? zen(4000) : "はじめに。" }),
  );
  const { pdf, pageCount } = await render(teams);
  const pages = await readPdfText(pdf);
  expect(pageCount - teams.length).toBe(4); // 表紙・目次 2・裏表紙
  for (const [i, t] of teams.entries()) {
    const printed = tocRow(pages, t.teamName).filter((it) => it.x > 400 && isDigits(it.str));
    expect(printed.map((it) => it.str)).toEqual([String(i + 1)]);
    const own = pages[actualStart(pages, t.teamName) - 1].items.filter((it) => it.y < 48);
    expect(own.map((it) => it.str)).toEqual([String(i + 1)]);
  }
});

it("作品名が未設定のチームは、目次の作品名の欄を空ける（チーム名で埋めない）", async () => {
  const { pdf } = await render([team({ teamName: "チームX", workTitle: "作品X" }), team({ teamName: "チームY", workTitle: null })]);
  const pages = await readPdfText(pdf);
  expect(tocRow(pages, "チームX").map((it) => it.str)).toEqual(["チームX", "作品X", "1"]);
  expect(tocRow(pages, "チームY").map((it) => it.str)).toEqual(["チームY", "2"]);
});
