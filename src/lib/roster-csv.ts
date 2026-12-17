// 名簿の CSV（ヘッダー行なし。左から学籍番号・メールアドレス・氏名：docs/hearing.md §19-2）を、チーム作成の候補にする。
// ブラウザの中だけで読む（サーバーに送らない・保存しない）。メールアドレスの列は、返す値に入れない（docs/open-questions.md H-40 の選択肢 C）。
// studentNumber は、同姓同名を画面で見分けるためだけに使う。

export type RosterEntry = { id: number; studentNumber: string; name: string };
// skippedLines は、氏名が読めずに飛ばした行の番号（1 始まり。引用符の中の改行は数えない）。無ければ付けない。
export type Roster = RosterEntry[] & { skippedLines?: number[] };

// 文字コードは記録に無い（hearing.md §19-4）ので、UTF-8 として読めなければ Shift_JIS として読む。
export function decodeRosterBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("shift_jis").decode(bytes);
  }
}

// 引用符で囲んだ欄（中のカンマ・改行・"" を含む）に対応する、最小の CSV の読み取り。
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      rows.push([...row, field]);
      row = [];
      field = "";
    } else field += c;
  }
  // 閉じていない引用符は、後ろの行が 1 つの欄にまとまるので、読み込み失敗にする。
  if (quoted) throw new Error("unclosed quote");
  if (field !== "" || row.length > 0) rows.push([...row, field]);
  return rows;
}

// 氏名の欄が無い行・空の行は飛ばし、行の番号を skippedLines に入れる（すべて空の行は数えない）。
// 氏名の欄に @ がある行があれば、列の並びが違うとみなして 1 人も返さない（アドレスを氏名として保存しないため）。
// 氏名は、前後の空白を除いて連続した空白を 1 つにまとめるだけで、表記は変えない。
export function parseRoster(text: string): Roster {
  const rows = parseCsv(text.replace(/^﻿/, "")).map((cols, i) => ({
    line: i + 1,
    blank: cols.every((c) => c.trim() === ""),
    studentNumber: (cols[0] ?? "").trim(),
    name: (cols[2] ?? "").trim().replace(/\s+/g, " "),
  }));
  if (rows.some((r) => r.name.includes("@"))) return [];
  const roster: Roster = rows
    .filter((r) => r.name !== "")
    .map(({ studentNumber, name }, id) => ({ id, studentNumber, name }));
  const skippedLines = rows.filter((r) => r.name === "" && !r.blank).map((r) => r.line);
  if (skippedLines.length > 0) roster.skippedLines = skippedLines;
  return roster;
}
