"use client";

import { useEffect, useRef, useState } from "react";
import { previewSummaryAction, type SummaryActionInput } from "@/lib/actions/submissions";
import { summaryErrorMessage } from "@/lib/summary-messages";
import { LINE, arrange, nearestSlot, type Section } from "./reflow";

// 紙面（A4）の寸法は pt。決定行（2026-11-30 の概要ページの形）のとおり、紙面の左上が原点。
export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
const MAX_VIEW_W = 560;
// 拡大したときは、入力欄を隠して、ページの幅いっぱい（A4 の実寸 794px を少し超える）まで広げる。本文の 10pt が約 15px になる。
const EXPANDED_W = 900;

export type Placement = { x: number; y: number; width: number; height: number };
// keep は、保存済みの画像の並びの番号（display_order）。
// slot は、どの欄の下に置いているか（保存はしない。null は、好きな位置）。
export type PlacedImage = Placement & { keep: number; slot?: string | null };

export type PaperSection = { id: string; heading: string; lines: number };

// 組んだ PDF の見出しの位置から、すき間が無いときの欄の上端と下端を出す。
async function readSections(page: import("pdfjs-dist").PDFPageProxy, sections: PaperSection[]): Promise<Section[] | null> {
  const content = await page.getTextContent();
  const lines = new Map<number, { x: number; str: string }[]>();
  for (const it of content.items) {
    if (!("str" in it) || it.str.replaceAll("\u200b", "").trim() === "") continue;
    const y = Math.round(it.transform[5]);
    lines.set(y, [...(lines.get(y) ?? []), { x: it.transform[4], str: it.str }]);
  }
  // 上から順。下の余白（ページ番号）は除く。
  const rows = [...lines.entries()]
    .filter(([y]) => y > 40)
    .sort((a, b) => b[0] - a[0])
    .map(([y, items]) => ({ top: PAGE_H - y, text: items.sort((a, b) => a.x - b.x).map((i) => i.str).join("").replace(/\s/g, "") }));
  const starts: number[] = [];
  let from = 0;
  for (const s of sections) {
    const want = s.heading.replace(/\s/g, "").slice(0, 8);
    const at = rows.findIndex((r, i) => i >= from && r.text.startsWith(want));
    if (at < 0) return null;
    starts.push(rows[at].top - 14);
    from = at + 1;
  }
  const lastBottom = (rows.at(-1)?.top ?? 0) + 5;
  let added = 0;
  return sections.map((s, i) => {
    const start = starts[i] - added;
    const own = s.lines * LINE;
    const end = i + 1 < sections.length ? starts[i + 1] - added - own : lastBottom - added;
    added += own;
    return { id: s.id, start, end };
  });
}

const SPRING = "cubic-bezier(.34,1.45,.64,1)";

// 拡大・縮小のアイコン。四隅の矢印で表す（拡大は、矢印が四隅へ向かう。縮小は、中央へ向かう）。
// 矢印の頭を、角のかぎ形で描く。線は太めの黒（currentColor）。
const iconProps = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "butt", strokeLinejoin: "miter", "aria-hidden": true } as const;

function ExpandIcon() {
  return (
    <svg {...iconProps}>
      <path d="M3 9V3H9M3 3L10 10" />
      <path d="M15 3H21V9M21 3L14 10" />
      <path d="M3 15V21H9M3 21L10 14" />
      <path d="M21 15V21H15M21 21L14 14" />
    </svg>
  );
}

function CollapseIcon() {
  return (
    <svg {...iconProps}>
      <path d="M9 4V9H4M3 3L9 9" />
      <path d="M15 4V9H20M21 3L15 9" />
      <path d="M9 20V15H4M3 21L9 15" />
      <path d="M15 20V15H20M21 21L15 15" />
    </svg>
  );
}

type Drag = { index: number; mode: "move" | "resize"; startX: number; startY: number; origin: Placement };

// 紙面を出せなかったとき（通信の断・サーバーの失敗・描画の部品の失敗）の案内。
const DRAW_FAILED = "紙面を表示できませんでした。ページを読み込み直してください。";

// SC-10 のプレビュー。サーバーで組んだ 1 ページの PDF（previewSummaryAction）を pdfjs でキャンバスに描き、その上に画像の枠を重ねる。
// 枠は紙面の座標（pt）で持ち、画面の倍率（表示している幅 ÷ 紙面の幅）で px に換算する。枠を離したときだけ PDF を作り直す。
// 作り直しの点滅を避けるため、見えていないキャンバスに描いてから、見えているキャンバスへ 1 回で貼る。
export function SummaryPaper({
  teamId,
  occasionId,
  input,
  images,
  onChange,
  onRemove,
  expanded,
  onToggleExpand,
  locked,
  sections,
  avoid,
  onLayout,
}: {
  sections: PaperSection[];
  avoid: boolean;
  onLayout: (sections: Section[]) => void;
  teamId: number;
  occasionId: number;
  input: SummaryActionInput;
  images: PlacedImage[];
  onChange: (next: PlacedImage[]) => void;
  onRemove: (index: number) => void;
  expanded: boolean;
  onToggleExpand: () => void;
  // 保存の間は、枠の操作を止める（保存の結果で一覧を置き換えるので、その間の操作は消える）。
  locked: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(MAX_VIEW_W);
  const [status, setStatus] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [live, setLive] = useState<PlacedImage[] | null>(null);
  // 欄の位置（すき間なし）と、組んだときのすき間。
  const layoutRef = useRef<{ sections: Section[]; lines: Record<string, number> } | null>(null);
  const onLayoutRef = useRef(onLayout);
  useEffect(() => {
    onLayoutRef.current = onLayout;
  });
  // 動かしている間（と、組み直しが終わるまで）は、今の紙面の絵を欄ごとに切り分けて動かす。
  const [film, setFilm] = useState<{ src: string; sections: Section[]; lines: Record<string, number>; images: PlacedImage[] } | null>(null);
  const dwell = useRef<{ slot: string | null; timer: ReturnType<typeof setTimeout> | null }>({ slot: null, timer: null });
  const pdfRef = useRef<Uint8Array | null>(null);
  const pdfjsRef = useRef<typeof import("pdfjs-dist") | null>(null);
  const workerRef = useRef<InstanceType<typeof import("pdfjs-dist").PDFWorker> | null>(null);
  // 番号は 2 つに分ける。seq は PDF の作り直し（サーバーへの依頼）、drawSeq はキャンバスへの描き込み。
  // 1 つにまとめると、作り直しの途中で幅が変わったとき（拡大など）に、作り直しの結果まで捨てられて、紙面が古いままになる。
  const seq = useRef(0);
  const drawSeq = useRef(0);
  const widthRef = useRef(width);

  const scale = width / PAGE_W;
  const shown = live ?? images;
  // まだ紙面が無い（本文が空・まだ作っていない）あいだは、紙面と枠を出さない。本文が空かどうかは関数が返す（画面では判定しない）。
  const [blank, setBlank] = useState(true);

  // 表示する幅を、入れ物の幅に合わせる。
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const maxW = expanded ? EXPANDED_W : MAX_VIEW_W;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, Math.min(maxW, Math.floor(el.clientWidth)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded]);

  // 紙面を出せなかったときは、紙面と枠を隠して、案内だけを白い紙の上に出す（前の紙面に重ねない）。
  // 走っている描き込みの番号も進めて、あとから返る描き込みが紙面を出し直さないようにする。
  function hidePaper(message: string) {
    drawSeq.current++;
    setBlank(true);
    setStatus(message);
  }

  // 貼れたら true、あとから始めた描き込みに譲って貼らなかったら false を返す。
  async function draw(bytes: Uint8Array, viewW: number): Promise<boolean> {
    // あとから始めた描き込みがあれば、こちらの結果は貼らない。
    const drawId = ++drawSeq.current;
    if (!pdfjsRef.current) {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      pdfjsRef.current = pdfjs;
    }
    if (!workerRef.current) workerRef.current = new pdfjsRef.current.PDFWorker();
    const task = pdfjsRef.current.getDocument({ data: bytes.slice(), worker: workerRef.current });
    try {
      const page = await (await task.promise).getPage(1);
      const viewport = page.getViewport({ scale: (viewW / PAGE_W) * (window.devicePixelRatio || 1) });
      const off = document.createElement("canvas");
      off.width = Math.round(viewport.width);
      off.height = Math.round(viewport.height);
      await page.render({ canvas: off, viewport }).promise;
      if (drawId !== drawSeq.current || !canvasRef.current) return false;
      const canvas = canvasRef.current;
      if (canvas.width !== off.width || canvas.height !== off.height) {
        canvas.width = off.width;
        canvas.height = off.height;
      }
      canvas.style.width = `${viewW}px`;
      canvas.style.height = `${(viewW * PAGE_H) / PAGE_W}px`;
      canvas.getContext("2d")!.drawImage(off, 0, 0);
      setFilm(null);
      return true;
    } finally {
      void task.destroy();
    }
  }

  // 本文・画像の位置が変わったら、PDF を作り直す（本文は打ち終わりを待つ）。
  const key = JSON.stringify([input, images]);
  useEffect(() => {
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const res = await previewSummaryAction(teamId, occasionId, { ...input, images: images.map(({ keep, x, y, width: w, height: h }) => ({ keep, x, y, width: w, height: h })) });
        if (id !== seq.current) return;
        if (!res.ok) {
          pdfRef.current = null;
          hidePaper(res.code === "empty_summary" ? "本文を書くと、ここに紙面が出ます。" : summaryErrorMessage(res.code));
          return;
        }
        setStatus(null);
        pdfRef.current = res.data;
        // 貼らなかったとき（あとから始めた描き込みに譲った・失敗で隠した）は、紙面の出し入れをその描き込みに任せる。
        const drawn = await draw(res.data, widthRef.current);
        if (drawn && id === seq.current) {
          setBlank(false);
          const pdfjs = pdfjsRef.current!;
          const task = pdfjs.getDocument({ data: res.data.slice(), worker: workerRef.current! });
          try {
            const found = await readSections(await (await task.promise).getPage(1), sections);
            if (found && id === seq.current) {
              layoutRef.current = { sections: found, lines: Object.fromEntries(sections.map((s) => [s.id, s.lines])) };
              onLayoutRef.current(found);
            }
          } finally {
            void task.destroy();
          }
        }
      } catch {
        if (id !== seq.current) return;
        pdfRef.current = null;
        hidePaper(DRAW_FAILED);
      }
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, teamId, occasionId]);

  // 幅が変わったときは、PDF を作り直さず、同じ PDF を描き直す。
  useEffect(() => {
    widthRef.current = width;
    if (!pdfRef.current) return;
    // 描き直しの失敗では PDF を残し、次に幅が変わったときに描き直せたら、紙面を出し直す。
    draw(pdfRef.current, width)
      .then((drawn) => {
        if (!drawn) return;
        setStatus(null);
        setBlank(false);
      })
      .catch(() => hidePaper(DRAW_FAILED));
  }, [width]);

  // 画面を離れたら、描画の別スレッド（worker）を壊し、あとから返るプレビューの結果は捨てる。
  useEffect(
    () => () => {
      seq.current++;
      drawSeq.current++;
      workerRef.current?.destroy();
      workerRef.current = null;
    },
    [],
  );

  function begin(e: React.PointerEvent, index: number, mode: Drag["mode"]) {
    e.stopPropagation();
    // 文字が選ばれた状態で掴むと、ブラウザが文字のドラッグを始めて掴みが外れるので、止める。
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { x, y, width: w, height: h, slot } = images[index];
    const origin = { x, y, width: w, height: h };
    dwell.current.slot = slot ?? null;
    if (avoid && layoutRef.current && canvasRef.current) {
      setFilm({ src: canvasRef.current.toDataURL(), ...layoutRef.current, images });
    }
    setDrag({ index, mode, startX: e.clientX, startY: e.clientY, origin });
    setLive(images);
  }

  function move(e: React.PointerEvent) {
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / scale;
    const dy = (e.clientY - drag.startY) / scale;
    const o = drag.origin;
    const cur = live ?? images;
    const w = Math.max(24, o.width + dx);
    const moved = drag.mode === "move" ? { ...cur[drag.index], x: o.x + dx, y: o.y + dy } : { ...cur[drag.index], width: w, height: (w * o.height) / o.width };
    const next = cur.map((im, i) => (i === drag.index ? moved : im));
    setLive(next);
    // 行き先の欄は、少し止まってから変える（通り過ぎただけでは動かさない）。
    if (drag.mode === "move" && film) {
      const slot = nearestSlot(film.sections, next, drag.index, moved.y + moved.height / 2);
      const d = dwell.current;
      if (slot !== d.slot) {
        d.slot = slot;
        if (d.timer) clearTimeout(d.timer);
        d.timer = setTimeout(() => setLive((l) => l && l.map((im, i) => (i === drag.index ? { ...im, slot } : im))), 120);
      }
    }
  }

  // 指やマウスを離したほか、掴みが外れたとき（離した合図が届かないとき）にも呼ぶ。2 回呼ばれても、1 回だけ確定する。
  const ended = useRef<Drag | null>(null);
  function end() {
    if (!drag || ended.current === drag) return;
    ended.current = drag;
    if (dwell.current.timer) clearTimeout(dwell.current.timer);
    let next = live ?? images;
    // 動かしていないとき（押しただけ）は、何も変えない。
    const before = images[drag.index];
    const after = next[drag.index];
    const same = before.x === after.x && before.y === after.y && before.width === after.width;
    if (!same && film) next = next.map((im, i) => (i === drag.index ? { ...im, slot: dwell.current.slot } : im));
    setDrag(null);
    setLive(null);
    if (same) setFilm(null);
    else onChange(next);
  }

  // 動かしている間の並び。slot のある画像とすき間を置き直す（掴んでいる画像は、指の位置のまま）。
  const plan = film ? arrange(film.sections, shown) : null;
  const frames = plan ? shown.map((im, i) => (drag && drag.index === i ? im : plan.images[i])) : shown;
  const overflow = plan ? plan.bottom > PAGE_H - 48 : false;
  // 紙面の絵の一部（元の位置 from の矩形）を、背景として切り出す。
  const slice = (x: number, y: number) => ({ backgroundImage: `url(${film!.src})`, backgroundSize: `${width}px ${(width * PAGE_H) / PAGE_W}px`, backgroundPosition: `${-x * scale}px ${-y * scale}px` });

  return (
    <section className="mt-8 lg:mt-6" aria-label="プレビュー">
      {/* 拡大・縮小のボタンは、画面の幅が変わっても、紙面のすぐ右上に置く（見出しの行を紙面と同じ幅にする）。 */}
      <div className="flex items-end justify-between gap-3" style={{ width }}>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            プレビュー <span className="font-normal text-slate-500">（概要集と同じ紙面です）</span>
          </h2>
          <p className="mt-1 text-xs text-slate-500">画像の枠をドラッグすると動かせます。離すと、紙面が作り直されます。</p>
        </div>
        <button
          type="button"
          onClick={onToggleExpand}
          aria-label={expanded ? "縮小（入力に戻る）" : "拡大"}
          title={expanded ? "縮小（入力に戻る）" : "拡大"}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
        >
          {expanded ? <CollapseIcon /> : <ExpandIcon />}
        </button>
      </div>
      {overflow && <p className="mt-2 text-xs text-rose-700">下の欄が紙面からはみ出します。画像を小さくするか、本文を短くしてください。</p>}
      <div ref={boxRef} className="mt-3">
        <div
          className="relative border border-slate-300 bg-white shadow-sm"
          style={{ width, height: (width * PAGE_H) / PAGE_W }}
        >
          <canvas ref={canvasRef} className={blank ? "invisible block" : "block"} />
          {film && plan && (
            <div className="absolute inset-0 overflow-hidden bg-white">
              <div className="absolute inset-x-0 top-0" style={{ height: (film.sections[0]?.start ?? 0) * scale, ...slice(0, 0) }} />
              {film.sections.map((s, i) => {
                const before = film.sections.slice(0, i).reduce((n, p) => n + (film.lines[p.id] ?? 0) * LINE, 0);
                return (
                  <div key={s.id} className="absolute inset-x-0 top-0" style={{ height: (s.end - s.start) * scale, transform: `translateY(${plan.tops[i] * scale}px)`, transition: `transform .45s ${SPRING}`, ...slice(0, s.start + before) }} />
                );
              })}
              <div className="absolute inset-x-0 bottom-0" style={{ height: 40 * scale, ...slice(0, PAGE_H - 40) }} />
            </div>
          )}
          {status && (
            <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-slate-500">{status}</div>
          )}
          {!blank &&
            frames.map((im, i) => (
              <div
                key={im.keep}
                data-frame={i}
                onPointerDown={(e) => begin(e, i, "move")}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
                onLostPointerCapture={end}
                className={`absolute box-border cursor-move touch-none select-none border-2 border-dashed border-rose-500 ${locked ? "pointer-events-none opacity-60" : ""}`}
                style={{
                  left: im.x * scale,
                  top: im.y * scale,
                  width: im.width * scale,
                  height: im.height * scale,
                  // 掴んでいる画像は、少し浮かせる。ほかの画像は、欄と同じ動きでよける。
                  ...(film && film.images[i] ? { ...slice(film.images[i].x, film.images[i].y), backgroundSize: `${(width * im.width) / film.images[i].width}px ${(((width * PAGE_H) / PAGE_W) * im.height) / film.images[i].height}px`, backgroundPosition: `${(-film.images[i].x * scale * im.width) / film.images[i].width}px ${(-film.images[i].y * scale * im.height) / film.images[i].height}px` } : {}),
                  ...(drag?.index === i ? { scale: "1.04", boxShadow: "0 10px 24px rgb(0 0 0 / .25)", zIndex: 1 } : { transition: film ? `top .45s ${SPRING}` : undefined }),
                }}
              >
                <button
                  type="button"
                  aria-label={`画像 ${i + 1} を消す`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onRemove(i)}
                  disabled={locked}
                  className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-xs text-white"
                >
                  ×
                </button>
                <div
                  aria-label={`画像 ${i + 1} の大きさを変える`}
                  onPointerDown={(e) => begin(e, i, "resize")}
                  onPointerMove={(e) => {
                    e.stopPropagation();
                    move(e);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    end();
                  }}
                  className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize touch-none bg-rose-500"
                />
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}
