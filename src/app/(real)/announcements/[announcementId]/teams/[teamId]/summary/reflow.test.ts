import { describe, expect, it } from "vitest";
import { LINE, PAD, arrange, decodeGap, encodeGap, linesFor, nearestSlot, sectionsFromRows } from "./reflow";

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
    const r = arrange(sections, [{ slot: "a", x: 0, y: 0, width: 100, height: 40 }]);
    expect(r.images[0].y).toBe(150 + PAD);
    expect(r.gaps).toEqual({ a: linesFor(40) });
    expect(r.tops).toEqual([100, 150 + linesFor(40) * LINE]);
    expect(r.bottom).toBe(200 + linesFor(40) * LINE);
  });

  it("同じ高さで左右が重ならない 2 枚は横に並び、下の欄は高い方の分だけ下がる", () => {
    const r = arrange(sections, [
      { slot: "a", x: 0, y: 0, width: 100, height: 40 },
      { slot: "a", x: 120, y: 10, width: 100, height: 70 },
    ]);
    expect(r.images.map((x) => x.y)).toEqual([150 + PAD, 150 + PAD]);
    expect(r.gaps).toEqual({ a: linesFor(70) });
  });

  it("左右が重なる 2 枚や、高さが離れた 2 枚は、縦に積む（今までどおり）", () => {
    const lap = arrange(sections, [
      { slot: "a", x: 0, y: 0, width: 100, height: 40 },
      { slot: "a", x: 50, y: 10, width: 100, height: 40 },
    ]);
    expect(lap.images[1].y).toBe(150 + linesFor(40) * LINE + PAD);
    const apart = arrange(sections, [
      { slot: "a", x: 0, y: 0, width: 100, height: 40 },
      { slot: "a", x: 120, y: 200, width: 100, height: 40 },
    ]);
    expect(apart.gaps).toEqual({ a: linesFor(40) * 2 });
  });

  it("並べた結果を置き直しても、並びは変わらない（開き直しで保たれる）", () => {
    const once = arrange(sections, [
      { slot: "a", x: 0, y: 0, width: 100, height: 40 },
      { slot: "a", x: 120, y: 10, width: 100, height: 70 },
    ]);
    const twice = arrange(sections, once.images);
    expect(twice.images).toEqual(once.images);
    expect(twice.gaps).toEqual(once.gaps);
  });

  describe("横並びの端のケース", () => {
    const img = (slot: string | null, x: number, y: number, width = 100, height = 40) => ({ slot, x, y, width, height });
    const ys = (r: { images: { y: number }[] }) => r.images.map((i) => i.y);

    it("縦に積んで保存した今までの概要は、開き直しても積んだまま（置き直しても動かない）", () => {
      const stacked = arrange(sections, [img("a", 0, 0), img("a", 0, 5)]);
      expect(stacked.images[1].y).toBeGreaterThan(stacked.images[0].y + 40);
      const again = arrange(sections, stacked.images);
      expect(again.images).toEqual(stacked.images);
      expect(again.gaps).toEqual({ a: linesFor(40) * 2 });
    });

    it("左右が接しているだけ（端がぴったり）なら並ぶ。わずかでも重なれば積む", () => {
      expect(ys(arrange(sections, [img("a", 0, 0), img("a", 100, 0)]))[0]).toBe(ys(arrange(sections, [img("a", 0, 0), img("a", 100, 0)]))[1]);
      const lap = arrange(sections, [img("a", 0, 0), img("a", 99.9, 0)]);
      expect(lap.images[1].y).toBeGreaterThan(lap.images[0].y);
    });

    it("縦の重なりが、小さい方の高さの半分に足りなければ積む（半分ちょうどは並ぶ）", () => {
      expect(arrange(sections, [img("a", 0, 0, 100, 40), img("a", 120, 25, 100, 40)]).images[1].y).toBeGreaterThan(arrange(sections, [img("a", 0, 0)]).images[0].y);
      const half = arrange(sections, [img("a", 0, 0, 100, 40), img("a", 120, 20, 100, 40)]);
      expect(half.images[0].y).toBe(half.images[1].y);
    });

    it("右の画像のほうが上にあっても、並ぶ（順番は y と x で決まる）", () => {
      const r = arrange(sections, [img("a", 0, 10), img("a", 120, 0)]);
      expect(r.images[0].y).toBe(r.images[1].y);
      expect(r.gaps).toEqual({ a: linesFor(40) });
    });

    it("違う欄の下の画像は、同じ高さに見えても別の行（欄をまたいで並べない）", () => {
      const r = arrange(sections, [img("a", 0, 0), img("b", 120, 0)]);
      expect(r.gaps).toEqual({ a: linesFor(40), b: linesFor(40) });
      expect(r.images[1].y).toBeGreaterThan(r.images[0].y);
    });

    it("3 枚（上限を増やしたとき）：2 枚が並び、3 枚目は下の行になる／3 枚並ぶ", () => {
      const mix = arrange(sections, [img("a", 0, 0), img("a", 120, 0), img("a", 60, 100)]);
      expect(mix.images[0].y).toBe(mix.images[1].y);
      expect(mix.images[2].y).toBeGreaterThan(mix.images[0].y + 40);
      expect(mix.gaps).toEqual({ a: linesFor(40) * 2 });
      const three = arrange(sections, [img("a", 0, 0, 60), img("a", 70, 0, 60), img("a", 140, 0, 60)]);
      expect(new Set(ys(three)).size).toBe(1);
      expect(three.gaps).toEqual({ a: linesFor(40) });
    });

    it("横に並べた画像が、広げて重なったら、積む（隠れない・重ならない）", () => {
      const row = arrange(sections, [img("a", 0, 0), img("a", 120, 0)]);
      const grown = arrange(sections, [{ ...row.images[0], width: 150 }, row.images[1]]);
      expect(grown.images[1].y).toBeGreaterThan(grown.images[0].y);
    });

    it("1 枚を消すと、残った 1 枚の分だけのすき間になる", () => {
      const row = arrange(sections, [img("a", 0, 0, 100, 40), img("a", 120, 0, 100, 90)]);
      expect(row.gaps).toEqual({ a: linesFor(90) });
      expect(arrange(sections, [row.images[0]]).gaps).toEqual({ a: linesFor(40) });
    });

    it("下の欄は、横並びの行でいちばん高い画像の分だけ下がり、画像とは重ならない", () => {
      const r = arrange(sections, [img("a", 0, 0, 100, 40), img("a", 120, 0, 100, 90)]);
      expect(r.tops[1]).toBe(150 + linesFor(90) * LINE);
      expect(r.images[1].y + 90).toBeLessThanOrEqual(r.tops[1] + 0.0001);
    });

    it("並べる動きの置き場所選び：横に並べられる位置なら、その画像のいる欄を選ぶ", () => {
      const placed = arrange(sections, [img("a", 0, 0)]).images;
      const images = [placed[0], img(null, 120, placed[0].y + 5)];
      expect(nearestSlot(sections, images, 1, placed[0].y + 5 + 20)).toBe("a");
    });

    it("同じ画像が重なる位置でも、置き場所は欄のどれかに決まる（落ちない・null にならない）", () => {
      const images = [img("a", 0, 154), img(null, 0, 154)];
      expect(["a", "b"]).toContain(nearestSlot(sections, images, 1, 174));
    });
  });

  it("slot の無い画像は動かさない。欄が無くなった slot は外す", () => {
    const r = arrange(sections, [{ slot: null, x: 0, y: 10, width: 100, height: 40 }, { slot: "gone", x: 0, y: 20, width: 100, height: 40 }]);
    expect(r.images.map((x) => [x.slot, x.y])).toEqual([[null, 10], [null, 20]]);
    expect(r.gaps).toEqual({});
  });

  it("中心の高さに近い置き場所を選ぶ", () => {
    const images = [{ slot: null, x: 0, y: 0, width: 100, height: 40 }];
    expect(nearestSlot(sections, images, 0, 165)).toBe("a");
    expect(nearestSlot(sections, images, 0, 260)).toBe("b");
  });

  it("紙面からはみ出して読めない欄があっても、読めた欄までは置き場所にする", () => {
    const rows = [
      { top: 100, heading: true, text: "はじめに" },
      { top: 120, heading: false, text: "本文" },
      { top: 150, heading: true, text: "作品概要" },
      { top: 800, heading: false, text: "長い本文" },
    ];
    const want = [
      { id: "a", heading: "はじめに", lines: 0 },
      { id: "b", heading: "作品概要", lines: 0 },
      { id: "c", heading: "開発環境", lines: 0 },
    ];
    expect(sectionsFromRows(rows, want)).toEqual([
      { id: "a", start: 86, end: 136 },
      { id: "b", start: 136, end: 805 },
    ]);
    expect(sectionsFromRows([], want)).toBeNull();
  });
});
