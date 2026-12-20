import { expect, it } from "vitest";
import { MAX_KEPT_LATIN_RUN, splitForWrap } from "@/lib/pdf/font";

// 切れる位置は「空の音節」の前後。結合して元の語に戻ることと、どこで切れるか（空でない音節の並び）を見る。
const pieces = (word: string) => splitForWrap(word).filter((s) => s !== "");

it("日本語は 1 文字ずつ切れる", () => {
  expect(pieces("卒業制作")).toEqual(["卒", "業", "制", "作"]);
});

it("行頭に置けない文字は、前の文字にくっつく", () => {
  expect(pieces("提出、")).toEqual(["提", "出、"]);
  expect(pieces("日本語)")).toEqual(["日", "本", "語)"]);
});

it("英数字のつながりは、途中で切らない", () => {
  expect(pieces("Community")).toEqual(["Community"]);
  expect(pieces("Next.js")).toEqual(["Next.js"]);
});

it("英数字と日本語の境目では切れる", () => {
  expect(pieces("Next.jsで")).toEqual(["Next.js", "で"]);
  expect(pieces("使うPostgreSQL")).toEqual(["使", "う", "PostgreSQL"]);
});

it("長すぎる英数字（URL など）は、はみ出さないよう 1 文字ずつ切れる", () => {
  const long = "a".repeat(MAX_KEPT_LATIN_RUN + 1);
  expect(pieces(long)).toHaveLength(MAX_KEPT_LATIN_RUN + 1);
  expect(pieces("a".repeat(MAX_KEPT_LATIN_RUN))).toHaveLength(1);
});

it("どの語も、つなげると元の語に戻る", () => {
  for (const w of ["Community", "卒業制作、Next.jsで（試作）", "https://example.invalid/a-b-1234567890123"]) {
    expect(pieces(w).join("")).toBe(w);
  }
});
