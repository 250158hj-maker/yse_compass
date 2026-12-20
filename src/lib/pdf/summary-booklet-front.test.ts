import { expect, it } from "vitest";
import { renderSummaryBooklet, type BookletFront, type BookletTeam } from "@/lib/pdf/summary-booklet";
import { readPdfText, type PdfPageText } from "@/test/pdf-text";

// 表紙・はじめに・注意書き・裏表紙（decisions.md 2026-12-10 の概要集の前後のページの行）。

const team: BookletTeam = {
  className: "AI21",
  teamName: "チームA",
  memberNames: ["山田"],
  workTitle: "作品A",
  introduction: "背景。",
  workOverview: "概要。",
  techStack: null,
  closing: null,
  extraSections: [],
  images: [],
};

const front: BookletFront = {
  fiscalYear: 2026,
  date: { year: 2026, month: 12, day: 17 },
  departments: ["AI・データサイエンス科", "IT・ゲームソフト科"],
  preface: "ごあいさつの文です。",
};

const textOf = (page: PdfPageText) => page.items.map((it) => it.str).join("").replace(/\s/g, "");
const bottomNumbers = (page: PdfPageText) => page.items.filter((it) => it.y < 48 && /^\d+$/.test(it.str)).map((it) => it.str);

it("表紙 → はじめに → 目次と注意書き → チーム → 裏表紙の順に並ぶ", async () => {
  const { pdf, pageCount } = await renderSummaryBooklet([team], front);
  const pages = await readPdfText(pdf);
  expect(pageCount).toBe(5);
  expect(pages).toHaveLength(5);
  const [cover, preface, toc, body, back] = pages.map(textOf);
  for (const s of ["令和8年度（2026年度）", "卒業制作発表会", "作品概要集", "AI・データサイエンス科", "IT・ゲームソフト科", "2026年12月17日", "横浜システム工学院専門学校"]) {
    expect(cover).toContain(s);
  }
  for (const s of ["はじめに", "ごあいさつの文です。", "2026.12.17", "YSE卒業制作実行委員会"]) expect(preface).toContain(s);
  for (const s of ["目次", "チームA", "各社の登録商標又は商標です", "本冊子の記述は2026年12月17日現在のものです", "045-367-1881"]) expect(toc).toContain(s);
  expect(body).toContain("作品A");
  expect(back).toContain("横浜システム工学院専門学校");
});

it("開催日が 2 日以上あるときは、表紙に全部の日付を並べ、はじめにと目次の日付はいちばん早い日のままにする", async () => {
  const { pdf } = await renderSummaryBooklet([team], { ...front, otherDates: [{ year: 2026, month: 12, day: 18 }] });
  const [cover, preface, toc] = (await readPdfText(pdf)).map(textOf);
  expect(cover).toContain("2026年12月17日、2026年12月18日");
  expect(preface).toContain("2026.12.17");
  expect(preface).not.toContain("2026.12.18");
  expect(toc).toContain("本冊子の記述は2026年12月17日現在のものです");
});

it("番号はチームのページだけに、1 から出る", async () => {
  const { pdf } = await renderSummaryBooklet([team, { ...team, teamName: "チームB" }], front);
  const pages = await readPdfText(pdf);
  expect(pages.map(bottomNumbers)).toEqual([[], [], [], ["1"], ["2"], []]);
});

it("はじめにが空白と改行だけなら、ページを作らない", async () => {
  const { pdf, pageCount } = await renderSummaryBooklet([team], { ...front, preface: " \n　\n" });
  expect(pageCount).toBe(4);
  expect((await readPdfText(pdf)).map(textOf)[1]).toContain("目次");
});

it("はじめにが 1 ページを超えるときは、切らずに次のページへ続ける。チームの番号は 1 のまま", async () => {
  const { pdf, pageCount } = await renderSummaryBooklet([team], { ...front, preface: `${"あ".repeat(3000)}\nおわりの一文` });
  const pages = await readPdfText(pdf);
  expect(pageCount).toBeGreaterThan(5);
  expect(pages.map(textOf).join("")).toContain("おわりの一文");
  expect(pages.flatMap(bottomNumbers)).toEqual(["1"]);
});
