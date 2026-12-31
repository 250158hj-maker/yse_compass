// SC-10 の「欄をよける」：画像を欄と欄の間に置き、その分だけ下の欄を下げる。
// すき間は、直前の欄の本文の末尾に「改行 + ゼロ幅の文字」を足して作る（データの形と概要集の組み方は変えない。
// ゼロ幅の文字は、紙面に出ず、保存のときの前後の空白の除去でも消えない）。

const Z = "\u200b";
export const LINE = 9.5 * 1.7; // 本文 1 行の高さ（pt）。summary-booklet.tsx の body と同じ値。
export const PAD = 4; // 画像の上下の余白（pt）

export function encodeGap(body: string, lines: number): string {
  if (lines <= 0) return body;
  if (body.trim() === "") return Z + "\n".repeat(lines - 1 || 1) + Z;
  return body.trimEnd() + "\n".repeat(lines) + Z;
}

export function decodeGap(stored: string): { body: string; lines: number } {
  const empty = /^\u200b(\n+)\u200b$/.exec(stored);
  if (empty) return { body: "", lines: Math.max(1, empty[1].length + 1) };
  const m = /^([\s\S]*?)(\n+)\u200b$/.exec(stored);
  return m ? { body: m[1], lines: m[2].length } : { body: stored, lines: 0 };
}

// 本文が空の欄のすき間は、幅の無い文字の 2 行で作るので、最小を 2 行にそろえる。
export const linesFor = (height: number) => Math.max(2, Math.ceil((height + PAD * 2) / LINE));

// すき間が無いときの、欄の上端と下端（紙面の上からの pt）。
export type Section = { id: string; start: number; end: number };
export type Slotted = { slot?: string | null; x: number; y: number; width: number; height: number };

export type Arranged<T> = { images: T[]; gaps: Record<string, number>; tops: number[]; bottom: number };

// 紙面の行（上から順）。heading は、見出しの字の大きさの行かどうか。text は、空白を除いた行の文字。
export type Row = { top: number; heading: boolean; text: string };

// 見出しの行の位置から、すき間が無いときの欄の上端と下端を出す。lines は、その欄の下に今あるすき間の行数。
// 紙面からはみ出して見出しが読めない欄があれば、そこから下は置き場所にしない。1 つも読めないときだけ null。
export function sectionsFromRows(rows: Row[], sections: { id: string; heading: string; lines: number }[]): Section[] | null {
  const starts: number[] = [];
  let from = 0;
  for (const s of sections) {
    const want = s.heading.replace(/\s/g, "").slice(0, 8);
    const at = rows.findIndex((r, i) => i >= from && r.heading && r.text.startsWith(want));
    if (at < 0) break;
    starts.push(rows[at].top - 14);
    from = at + 1;
  }
  if (starts.length === 0) return null;
  const lastBottom = (rows.at(-1)?.top ?? 0) + 5;
  let added = 0;
  return sections.slice(0, starts.length).map((s, i) => {
    const start = starts[i] - added;
    const own = s.lines * LINE;
    const end = i + 1 < starts.length ? starts[i + 1] - added - own : lastBottom - added;
    added += own;
    return { id: s.id, start, end };
  });
}

// 同じ欄の下の画像（y の順）を、行にまとめる。次の 2 つを満たす画像は、同じ行（横並び）になる。
//   ・縦の範囲が、その行と半分以上（小さい方の高さの）重なっている  ・行の中のどの画像とも、左右が重なっていない
// 並びは、画像の位置から毎回導く（保存するのは位置だけで、並び方の値は持たない）。
function toRows<T extends Slotted>(here: { im: T; i: number }[]) {
  const rows: { top: number; bottom: number; members: { im: T; i: number }[] }[] = [];
  for (const m of here) {
    const row = rows.find((r) => Math.min(r.bottom, m.im.y + m.im.height) - Math.max(r.top, m.im.y) >= Math.min(r.bottom - r.top, m.im.height) / 2 && r.members.every((o) => m.im.x >= o.im.x + o.im.width || m.im.x + m.im.width <= o.im.x));
    if (row) {
      row.members.push(m);
      row.bottom = Math.max(row.bottom, m.im.y + m.im.height);
    } else rows.push({ top: m.im.y, bottom: m.im.y + m.im.height, members: [m] });
  }
  return rows;
}

// slot のある画像を、その欄のすぐ下に置き、欄のすき間の行数を返す。slot の無い画像は、そのまま。
// 横並びの画像（同じ行）は上端をそろえ、すき間は、その行でいちばん高い画像の高さで数える。
export function arrange<T extends Slotted>(sections: Section[], images: T[]): Arranged<T> {
  const next = [...images];
  const gaps: Record<string, number> = {};
  const tops: number[] = [];
  let added = 0;
  for (const s of sections) {
    tops.push(s.start + added);
    const here = images.map((im, i) => ({ im, i })).filter((x) => x.im.slot === s.id).sort((a, b) => a.im.y - b.im.y || a.im.x - b.im.x);
    let lines = 0;
    for (const row of toRows(here)) {
      for (const { im, i } of row.members) next[i] = { ...im, y: s.end + added + lines * LINE + PAD };
      lines += linesFor(Math.max(...row.members.map((m) => m.im.height)));
    }
    if (lines > 0) gaps[s.id] = lines;
    added += lines * LINE;
  }
  // 欄が無くなった slot は外す。
  next.forEach((im, i) => {
    if (im.slot && !sections.some((s) => s.id === im.slot)) next[i] = { ...im, slot: null };
  });
  const last = sections.at(-1);
  return { images: next, gaps, tops, bottom: last ? last.end + added : 0 };
}

// 画像の中心の高さに、いちばん近い置き場所（どの欄の下か）を選ぶ。
export function nearestSlot<T extends Slotted>(sections: Section[], images: T[], index: number, centerY: number): string | null {
  let best: string | null = null;
  let distance = Infinity;
  for (const s of sections) {
    const tried = images.map((im, i) => (i === index ? { ...im, slot: s.id } : im));
    const placed = arrange(sections, tried).images[index];
    const d = Math.abs(placed.y + placed.height / 2 - centerY);
    if (d < distance) {
      distance = d;
      best = s.id;
    }
  }
  return best;
}
