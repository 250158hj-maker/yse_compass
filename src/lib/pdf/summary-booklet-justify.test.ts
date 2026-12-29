import { expect, it } from "vitest";
import { renderSummaryBooklet, type BookletTeam } from "@/lib/pdf/summary-booklet";
import { readPdfText } from "@/test/pdf-text";

// 両端揃えのとき、日本語と英単語が混ざる段落で、語の間が大きく空かないこと（#505）。
// 部品（@react-pdf/textkit）に当てたパッチ（patches/）が効いているかを見る。部品の版を上げて、パッチが外れたり合わなくなったりしたときに、ここで気づく。
// 空白だけが伸びる元の計算だと、空白の位置で早く改行して、PostgreSQL の前後が 146pt ほど空いた。
const MIXED =
  "データベースには PostgreSQL を使い、Prisma を通して型の付いた形で読み書きしている。チームの中では、役割を分けながらも、すべての変更を必ず別の一人が確かめた。利用者への聞き取りを三回行い、困っていることを順番に並べて、優先するものを決めた。";

// 日本語だけの段落の例。この段落で、パッチの前後の行の切れ目が同じことを見る（パッチの前に取った切れ目）。
const JAPANESE_ONLY =
  "資料の提出という行為が、提出管理・発表順整理・アーカイブを副産物として成立させる。卒業制作発表会の運営を一か所にまとめ、先生と生徒の双方の負担を減らすことを目指して、三か月かけて設計と実装を進めた。チーム内では役割を分けながらも、すべての変更を別の一人が確かめる決まりにした。利用者への聞き取りを重ね、困っていることを順番に並べて、優先するものを決めた。";
const JAPANESE_ONLY_LINES = [
  "資料の提出という行為が、提出管理・発表順整理・アーカイブを副産物として成立させる。卒業制作発表会の運営を",
  "一か所にまとめ、先生と生徒の双方の負担を減らすことを目指して、三か月かけて設計と実装を進めた。チーム内で",
  "は役割を分けながらも、すべての変更を別の一人が確かめる決まりにした。利用者への聞き取りを重ね、困っている",
  "ことを順番に並べて、優先するものを決めた。",
];

const MAX_GAP_PT = 19; // 全角 2 文字ぶん（Issue #505 の完了の条件）

async function bodyLines(team: Partial<BookletTeam>) {
  const base: BookletTeam = {
    className: "AI21",
    teamName: "T",
    memberNames: ["A"],
    workTitle: "W",
    introduction: "x",
    workOverview: "x",
    techStack: "x",
    closing: "x",
    extraSections: [],
    images: [],
    ...team,
  };
  const { pdf } = await renderSummaryBooklet([base], { fiscalYear: 2026, date: { year: 2026, month: 12, day: 18 }, departments: [], preface: "" });
  const page = (await readPdfText(pdf))[2]; // 表紙・目次のあとの、チームの概要のページ
  const lines = new Map<number, typeof page.items>();
  for (const item of page.items) {
    const y = Math.round(item.y * 10) / 10;
    lines.set(y, [...(lines.get(y) ?? []), item]);
  }
  return [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, items]) => items.sort((a, b) => a.x - b.x));
}

const gapsOf = (items: { x: number; width: number }[]) => items.slice(1).map((item, i) => item.x - (items[i].x + items[i].width));

it("日本語と英単語が混ざる段落で、語の間が 2 文字ぶんを超えて空かない", async () => {
  const lines = await bodyLines({ introduction: MIXED });
  const maxGap = Math.max(0, ...lines.flatMap(gapsOf));
  expect(maxGap).toBeLessThanOrEqual(MAX_GAP_PT);
  // 「PostgreSQL」の前後が、同じ行の中に、空きなしでつながって出る（前は PostgreSQL だけが別の項目に離れた）。
  const first = lines.find((items) => items.some((i) => i.str.includes("データベースには")))!;
  expect(first).toHaveLength(1);
  expect(first[0].str).toContain("データベースには PostgreSQL を使い、Prisma");
});

it("この例の日本語だけの段落では、行の切れ目がパッチの前と変わらない", async () => {
  const lines = await bodyLines({ workOverview: JAPANESE_ONLY });
  const text = lines.map((items) => items.map((i) => i.str).join(""));
  const start = text.findIndex((l) => l.startsWith("資料の提出"));
  expect(text.slice(start, start + JAPANESE_ONLY_LINES.length)).toEqual(JAPANESE_ONLY_LINES);
});
