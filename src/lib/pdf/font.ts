import path from "node:path";
import { Font } from "@react-pdf/renderer";

// 概要集の PDF（summary-booklet.tsx）とタイムテーブルの PDF（timetable.tsx）が共有する、字体の登録と日本語の折り返しの規則。
// 概要集から切り出しただけで、中身は変えていない（概要集の見た目を変えない：Issue #402）。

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
  // 日本語は文字の間で折り返せる。1 文字ずつの間に空の音節を挟むと、ハイフンを足さずに切れる位置になる（音節どうしの切れ目では textkit が「-」を足す）。
  // 行頭に置けない文字（閉じ括弧・句読点・小書きの仮名など）は、前の文字にくっつける。文字の集合は仮のもの（5-2-1 の範囲は未決）。開き括弧が行末に来るのは防がない。
  Font.registerHyphenationCallback((word) => {
    const units: string[] = [];
    for (const ch of Array.from(word)) {
      if (units.length > 0 && NO_LINE_START.test(ch)) units[units.length - 1] += ch;
      else units.push(ch);
    }
    return units.flatMap((u) => [u, ""]);
  });
  fontRegistered = true;
}
