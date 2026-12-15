import { describe, expect, it } from "vitest";
import { LINE, PAD, arrange, decodeGap, encodeGap, linesFor, nearestSlot } from "./reflow";

const sections = [
  { id: "a", start: 100, end: 150 },
  { id: "b", start: 150, end: 200 },
];

describe("reflow", () => {
  it("すき間は、保存の形にして戻せる（前後の空白の除去でも消えない）", () => {
    for (const [body, lines] of [["本文", 3], ["", 4], ["本文", 0], ["1 行目\n\n2 行目", 2], ["", 2]] as const) {
      const stored = encodeGap(body, lines).trim();
      expect(decodeGap(stored)).toEqual({ body, lines });
    }
  });

  it("細長い画像でも、すき間は 2 行以上（空の欄で、紙面の行数とずれない）", () => {
    expect(linesFor(1)).toBe(2);
  });

  it("画像を欄の下に置くと、その下の欄だけが下がる", () => {
    const r = arrange(sections, [{ slot: "a", y: 0, height: 40 }]);
    expect(r.images[0].y).toBe(150 + PAD);
    expect(r.gaps).toEqual({ a: linesFor(40) });
    expect(r.tops).toEqual([100, 150 + linesFor(40) * LINE]);
    expect(r.bottom).toBe(200 + linesFor(40) * LINE);
  });

  it("slot の無い画像は動かさない。欄が無くなった slot は外す", () => {
    const r = arrange(sections, [{ slot: null, y: 10, height: 40 }, { slot: "gone", y: 20, height: 40 }]);
    expect(r.images.map((x) => [x.slot, x.y])).toEqual([[null, 10], [null, 20]]);
    expect(r.gaps).toEqual({});
  });

  it("中心の高さに近い置き場所を選ぶ", () => {
    const images = [{ slot: null, y: 0, height: 40 }];
    expect(nearestSlot(sections, images, 0, 165)).toBe("a");
    expect(nearestSlot(sections, images, 0, 260)).toBe("b");
  });
});
