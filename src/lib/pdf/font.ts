import path from "node:path";
import { Font } from "@react-pdf/renderer";

// 概要集の PDF（summary-booklet.tsx）とタイムテーブルの PDF（timetable.tsx）が共有する、字体の登録と日本語の折り返しの規則。
// 概要集から切り出したもの。英数字のつながりを途中で切らないように直した（#499 のレビュー）ので、英語を含む概要の行の切れ目は、以前と変わる。

export const PDF_FONT_FAMILY = "NotoSansJP";
const FONT_DIR = path.join(process.cwd(), "node_modules", "@expo-google-fonts", "noto-sans-jp");

const NO_LINE_START = /[、。，．・：；？！ー)）」』】〕〉》ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/;

let fontRegistered = false;
export function registerPdfFont() {
  if (fontRegistered) return;
  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: path.join(FONT_DIR, "400Regular", "NotoSansJP_400Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "700Bold", "NotoSansJP_700Bold.ttf"), fontWeight: 700 },
    ],
  });
  Font.registerHyphenationCallback(splitForWrap);
  fontRegistered = true;
}

// 英数字のつながりは、幅の見込みがこの値までなら 1 つのまとまりとして残す。これより長い語（URL など）は、はみ出すよりよいので切る。
// タイムテーブルの狭い列（チーム名の列は、小文字で約 18 文字ぶん）に収まる範囲に置いた。
export const MAX_KEPT_LATIN_WIDTH = 18;

// 幅の見込み：小文字を 1 とし、大文字は 1.2、特に広い字（W・M・m・w・@・%）は 1.6。字体の実測ではなく、レビューで試した見込み。
const WIDE = /[WMmw@%]/;
const UPPER = /[A-Z]/;
const widthOf = (text: string) => Array.from(text).reduce((sum, ch) => sum + (WIDE.test(ch) ? 1.6 : UPPER.test(ch) ? 1.2 : 1), 0);

const ASCII_VISIBLE = /[!-~]/;

// 長い英数字のつながりを切る。先に「/」「,」の後ろで分け（技術名を空白なしでつないだ書き方：React/Next.js/…）、それでも長い部分だけを 1 文字ずつ切る。
function splitLongRun(run: string): string[] {
  return run.split(/(?<=[/,])/).flatMap((part) => (widthOf(part) <= MAX_KEPT_LATIN_WIDTH ? [part] : Array.from(part)));
}

// 日本語は文字の間で折り返せる。1 文字ずつの間に空の音節を挟むと、ハイフンを足さずに切れる位置になる（音節どうしの切れ目では textkit が「-」を足す）。
// 英数字のつながり（English・Next.js など）は、途中で切らない（幅の見込みが MAX_KEPT_LATIN_WIDTH まで）。
// 行頭に置けない文字（閉じ括弧・句読点・小書きの仮名など）は、前の文字にくっつける。文字の集合は仮のもの（5-2-1 の範囲は未決）。開き括弧が行末に来るのは防がない。
export function splitForWrap(word: string): string[] {
  const units: string[] = [];
  let run = "";
  const flushRun = () => {
    if (run === "") return;
    if (widthOf(run) <= MAX_KEPT_LATIN_WIDTH) units.push(run);
    else units.push(...splitLongRun(run));
    run = "";
  };
  for (const ch of Array.from(word)) {
    if (run === "" && units.length > 0 && NO_LINE_START.test(ch)) units[units.length - 1] += ch;
    else if (ASCII_VISIBLE.test(ch)) run += ch;
    else {
      flushRun();
      if (units.length > 0 && NO_LINE_START.test(ch)) units[units.length - 1] += ch;
      else units.push(ch);
    }
  }
  flushRun();
  return units.flatMap((u) => [u, ""]);
}
