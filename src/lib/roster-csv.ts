// 名簿の CSV（ヘッダー行なし。左から学籍番号・メールアドレス・氏名：docs/hearing.md §19-2）を、チーム作成の候補にする。
// ブラウザの中だけで読む（サーバーに送らない・保存しない）。メールアドレスの列は、返す値に入れない（docs/open-questions.md H-40 の選択肢 C）。
// studentNumber は、同姓同名を画面で見分けるためだけに使う。

export type RosterEntry = { id: number; studentNumber: string; name: string };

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
  if (field !== "" || row.length > 0) rows.push([...row, field]);
  return rows;
}

// 氏名の欄が無い行・空の行は飛ばす。氏名は、前後の空白を除いて連続した空白を 1 つにまとめるだけで、表記は変えない。
export function parseRoster(text: string): RosterEntry[] {
  return parseCsv(text.replace(/^﻿/, ""))
    .map((cols) => ({ studentNumber: (cols[0] ?? "").trim(), name: (cols[2] ?? "").trim().replace(/\s+/g, " ") }))
    .filter((r) => r.name !== "")
    .map((r, id) => ({ id, ...r }));
}
