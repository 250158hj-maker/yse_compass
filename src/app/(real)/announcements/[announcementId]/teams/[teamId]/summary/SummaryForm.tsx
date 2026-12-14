"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormField, fieldClassName } from "@/components/ui/FormField";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { saveSummaryAction } from "@/lib/actions/submissions";
import { ACCEPTED_IMAGE_FORMATS, MAX_IMAGE_INPUT_BYTES, MAX_SUMMARY_IMAGES } from "@/lib/summary-image-rules";
import { summaryErrorMessage } from "@/lib/summary-messages";
import {
  EXTRA_HEADING_HINT,
  SUMMARY_FIELDS,
  extraBodyLabel,
  extraHeadingLabel,
  type CoreFieldKey,
} from "@/lib/summary-fields";
import { PAGE_H, PAGE_W, SummaryPaper, type PlacedImage } from "./SummaryPaper";
import { LINE, arrange, decodeGap, encodeGap, type Section } from "./reflow";
import { useLeaveGuard } from "./use-leave-guard";
import { useSummaryAction } from "./use-summary-action";

export type SummaryInitial = Record<CoreFieldKey, string> & {
  extraSections: { heading: string; body: string }[];
};

type ExtraRow = { key: number; heading: string; body: string };

// 受け付ける形式は、データ層と同じ定数から組む（決着したら、定数のファイルだけを直せば、選べる形式と案内がそろう）。
const ACCEPT_ATTRIBUTE = ACCEPTED_IMAGE_FORMATS.map((f) => `image/${f}`).join(",");
const FORMAT_LABEL = ACCEPTED_IMAGE_FORMATS.map((f) => f.toUpperCase()).join(" か ");

// 概要入力（SC-10）。項目の並び・ラベル・説明文は lib/summary-fields.ts の一覧（H-37 の先行方針〔L2〕。あとで変わりうるので 1 か所に置く）を回して描く。
// 空の欄の扱い・自由な欄の見出しの確認・全部が空のときの拒否は、関数が行う（画面では判定しない）。自由な欄を足せる最大数だけ、サーバーから受けて、足すボタンを出し分ける。
export function SummaryForm({
  teamId,
  occasionId,
  maxExtraSections,
  initial,
  initialImages,
  submitted,
  notice,
  lastUpdated,
}: {
  teamId: number;
  occasionId: number;
  maxExtraSections: number;
  initial: SummaryInitial;
  initialImages: PlacedImage[];
  submitted: boolean;
  // 入力欄の上に出す注意書き。拡大している間は隠す。最終更新の表示は、拡大していても出す。
  notice: React.ReactNode;
  lastUpdated: React.ReactNode;
}) {
  const router = useRouter();
  const { run, pending, error, clearError } = useSummaryAction();
  // 画像：保存済みの画像の位置と大きさ（紙面の pt）。足した時点で保存され、位置の変更・削除は「提出する／更新する」で保存される。
  const [images, setImages] = useState<PlacedImage[]>(initialImages);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // 拡大：入力欄を隠して、紙面をページの幅いっぱいに見せる。入力欄は消さずに隠すだけなので、打った文字や保存前の変更は残る。
  const [expanded, setExpanded] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  // 拡大している間は、Esc で入力に戻る。切り替えたら、ページの先頭の位置に合わせる。
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    wrapRef.current?.scrollIntoView({ block: "start" });
  }, [expanded]);
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);
  // 保存された本文の末尾のすき間は、入力欄には出さず、別に持つ。
  const [core, setCore] = useState<Record<CoreFieldKey, string>>({
    introduction: decodeGap(initial.introduction).body,
    workOverview: decodeGap(initial.workOverview).body,
    techStack: decodeGap(initial.techStack).body,
    closing: decodeGap(initial.closing).body,
  });
  const [extras, setExtras] = useState<ExtraRow[]>(() => initial.extraSections.map((s, i) => ({ key: i + 1, ...s, body: decodeGap(s.body).body })));
  const [gaps, setGaps] = useState<Record<string, number>>(() => {
    const all: [string, string][] = [
      ["introduction", initial.introduction],
      ["workOverview", initial.workOverview],
      ["techStack", initial.techStack],
      ["closing", initial.closing],
      ...initial.extraSections.map((s, i): [string, string] => [`extra:${i + 1}`, s.body]),
    ];
    return Object.fromEntries(all.map(([id, v]) => [id, decodeGap(v).lines]).filter(([, n]) => n));
  });
  // 欄をよける（画像を欄と欄の間に置く）。外すと、これまでどおり好きな位置に置ける。
  const [avoid, setAvoid] = useState(true);
  const [history, setHistory] = useState<PlacedImage[][]>([]);
  const layoutRef = useRef<Section[] | null>(null);
  const [nextKey, setNextKey] = useState(initial.extraSections.length + 1);
  // 完了の表示。押した時点の「初回か更新か」で文言を決めて持つ（成功のあとの読み込み直しで、提出済みに変わっても、文言を変えない）。
  const [done, setDone] = useState<string | null>(null);

  function edited() {
    setDone(null);
    clearError();
  }

  // プレビューと保存に渡す本文（画像は別に持つ）。
  const locked = pending || imageBusy;
  const gap = (id: string, body: string) => encodeGap(body, gaps[id] ?? 0);
  // 空の芯の欄は紙面に出ないので、すき間を足さない（すき間だけで「本文がある」扱いにしない）。
  const coreGap = (id: CoreFieldKey) => (core[id].trim() ? gap(id, core[id]) : core[id]);
  const baseInput = {
    introduction: coreGap("introduction"),
    workOverview: coreGap("workOverview"),
    techStack: coreGap("techStack"),
    closing: coreGap("closing"),
    extraSections: extras.map((x) => ({ heading: x.heading, body: gap(`extra:${x.key}`, x.body) })),
  };

  // 紙面に出る欄（並びは SUMMARY_FIELDS）。空の芯の欄は、紙面に出ない（すき間だけの欄は出る）。
  const paperSections = SUMMARY_FIELDS.flatMap((f) => {
    if (f.kind === "text") return core[f.key].trim() ? [{ id: f.key, heading: f.label, lines: gaps[f.key] ?? 0 }] : [];
    return extras.filter((x) => x.heading.trim()).map((x) => ({ id: `extra:${x.key}`, heading: x.heading.trim(), lines: gaps[`extra:${x.key}`] ?? 0 }));
  });

  function apply(next: PlacedImage[]) {
    const sections = layoutRef.current;
    if (!sections) {
      setImages(next);
      return;
    }
    const r = arrange(sections, next);
    setImages(r.images);
    setGaps(r.gaps);
  }

  function change(next: PlacedImage[]) {
    setHistory((h) => [...h.slice(-49), images]);
    // 「欄をよける」を外して動かした画像だけ、欄の間から外す（ほかの画像のすき間は残す）。
    const untouched = (im: PlacedImage) => images.some((o) => o.keep === im.keep && o.x === im.x && o.y === im.y && o.width === im.width);
    apply(avoid ? next : next.map((im) => (untouched(im) ? im : { ...im, slot: null })));
    setDone(null);
  }

  function undo() {
    if (locked || history.length === 0) return;
    apply(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setDone(null);
  }

  // 紙面を組み直すたびに呼ばれる。最初は、すき間に入っている画像の置き場所を読み取る。
  // 本文を書き足して欄の高さが変わったら、画像とすき間を置き直す。
  function onLayout(sections: Section[]) {
    const first = !layoutRef.current;
    layoutRef.current = sections;
    let list = images;
    if (first) {
      let added = 0;
      list = images.map((im) => ({ ...im }));
      for (const s of sections) {
        const height = (gaps[s.id] ?? 0) * LINE;
        for (const im of list) {
          const center = im.y + im.height / 2;
          if (height && center > s.end + added && center < s.end + added + height) im.slot = s.id;
        }
        added += height;
      }
    }
    const r = arrange(sections, list);
    const moved = r.images.some((im, i) => Math.abs(im.y - images[i].y) > 2 || (im.slot ?? null) !== (images[i].slot ?? null));
    if (moved) setImages(r.images);
    if (JSON.stringify(r.gaps) !== JSON.stringify(gaps) && list.some((im) => im.slot)) setGaps(r.gaps);
  }

  // Ctrl+Z（Mac は ⌘+Z）。文字を打っている間は、ブラウザの「元に戻す」に任せる。
  const undoRef = useRef(undo);
  useEffect(() => {
    undoRef.current = undo;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea")) return;
      e.preventDefault();
      undoRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const toKeep = (list: PlacedImage[]) => list.map(({ keep, x, y, width, height }) => ({ keep, x, y, width, height }));

  // 最後に保存した内容との違いがあるときは、画面を離れる前に確かめる。保存の間に打った分も、違いとして残る。
  const snapshot = (input: typeof baseInput, list: PlacedImage[]) => JSON.stringify([input, toKeep(list)]);
  const [savedSnapshot, setSavedSnapshot] = useState(() => snapshot(baseInput, initialImages));
  useLeaveGuard(snapshot(baseInput, images) !== savedSnapshot);

  // 画像の足し・保存の間は、次の操作を止める。保存は画像の一覧をまるごと入れ替えるので、古い一覧で重ねて保存すると、足した画像が消える。

  // 保存の結果の画像（並びの番号・位置・大きさ）で、手元の一覧を置き換える。番号は、次の保存で keep に指す値になる。
  function applySaved(saved: { displayOrder: number; x: number; y: number; width: number; height: number }[]) {
    // 保存の結果は、位置が同じ画像の置き場所（slot）を引き継ぐ。番号が変わるので、「元に戻す」の記録は消す。
    const next = saved.map(({ displayOrder, x, y, width, height }) => ({ keep: displayOrder, x, y, width, height, slot: images.find((im) => Math.abs(im.x - x) < 1 && Math.abs(im.y - y) < 1)?.slot ?? null }));
    setImages(next);
    setHistory([]);
    setSavedSnapshot(snapshot(baseInput, next));
  }

  function chooseFile() {
    if (locked) return;
    setImageError(null);
    if (images.length >= MAX_SUMMARY_IMAGES) {
      setImageError(`画像は ${MAX_SUMMARY_IMAGES} 枚までです。`);
      return;
    }
    fileRef.current?.click();
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMAGE_INPUT_BYTES) {
      setImageError(`画像は 1 枚 ${MAX_IMAGE_INPUT_BYTES / 1024 / 1024}MB までです。`);
      return;
    }
    void addImage(file);
  }

  // 新しい画像は、先に保存する（プレビューが受けるのは保存済みの画像だけ）。初めの位置は、縦横比を保ち、紙面の中央に、幅は紙面の半分（画面の仮置き）。
  async function addImage(file: File) {
    setImageBusy(true);
    setImageError(null);
    setDone(null);
    try {
      // 画像として開けないファイルと、保存の失敗とは、原因が違うので案内を分ける。
      let ratio: number;
      try {
        const bitmap = await createImageBitmap(file);
        ratio = bitmap.height / bitmap.width;
        bitmap.close();
      } catch {
        setImageError(`画像を読み込めませんでした。${FORMAT_LABEL} を選んでください。`);
        return;
      }
      const width = PAGE_W / 2;
      const height = width * ratio;
      const data = new Uint8Array(await file.arrayBuffer());
      const doneText = submitted ? "概要を更新しました。" : "概要を提出しました。";
      const res = await saveSummaryAction(teamId, occasionId, {
        ...baseInput,
        images: [...toKeep(images), { data, x: (PAGE_W - width) / 2, y: (PAGE_H - height) / 2, width, height }],
      });
      if (!res.ok) {
        // 本文が全部空のときの拒否は関数が返す（画面では判定しない）。画像を足す場面に合わせた文にする。
        setImageError(res.code === "empty_summary" ? "画像は、本文を書いてから足せます。" : summaryErrorMessage(res.code));
        return;
      }
      applySaved(res.data.images);
      setDone(doneText);
      router.refresh();
    } catch {
      // 通信やサーバーの側の失敗（混雑で大きな送信を断る場合を含む）。画像の形式の誤りは、関数が invalid_image で返す。
      setImageError("画像を保存できませんでした。時間をおいて、もう一度試してください。");
    } finally {
      setImageBusy(false);
    }
  }

  return (
    <>
    {!expanded && notice}
    {lastUpdated}
    <div ref={wrapRef} className={`scroll-mt-20 ${expanded ? "" : "lg:grid lg:grid-cols-2 lg:gap-8"}`}>
    <form
      ref={formRef}
      className={expanded ? "hidden" : "mt-6 flex flex-col"}
      onSubmit={(e) => {
        e.preventDefault();
        // ボタンは押せないようにしているが、Enter キーでの送信もここで止める。
        if (locked) return;
        setDone(null);
        const doneText = submitted ? "概要を更新しました。" : "概要を提出しました。";
        run(
          () => saveSummaryAction(teamId, occasionId, { ...baseInput, images: toKeep(images) }),
          (saved) => {
            applySaved(saved.images);
            setDone(doneText);
          },
        );
      }}
    >
      {SUMMARY_FIELDS.map((f) => {
        if (f.kind === "text") {
          return (
            <FormField key={f.key} label={f.label} htmlFor={f.key} hint={f.hint}>
              <textarea
                id={f.key}
                rows={f.rows}
                className={fieldClassName}
                value={core[f.key]}
                onChange={(e) => {
                  setCore({ ...core, [f.key]: e.target.value });
                  edited();
                }}
              />
            </FormField>
          );
        }
        return (
          <div key="extras" className="flex flex-col">
            {extras.map((x, i) => (
              <Card key={x.key} className="mb-4">
                <FormField label={extraHeadingLabel(i + 1)} htmlFor={`extra-heading-${x.key}`} hint={EXTRA_HEADING_HINT}>
                  <input
                    id={`extra-heading-${x.key}`}
                    className={fieldClassName}
                    value={x.heading}
                    onChange={(e) => {
                      setExtras(extras.map((r) => (r.key === x.key ? { ...r, heading: e.target.value } : r)));
                      edited();
                    }}
                  />
                </FormField>
                <FormField label={extraBodyLabel(i + 1)} htmlFor={`extra-body-${x.key}`}>
                  <textarea
                    id={`extra-body-${x.key}`}
                    rows={4}
                    className={fieldClassName}
                    value={x.body}
                    onChange={(e) => {
                      setExtras(extras.map((r) => (r.key === x.key ? { ...r, body: e.target.value } : r)));
                      edited();
                    }}
                  />
                </FormField>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setExtras(extras.filter((r) => r.key !== x.key));
                    edited();
                  }}
                >
                  この欄を消す
                </Button>
              </Card>
            ))}
            {extras.length < maxExtraSections && (
              <div className="mb-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setExtras([...extras, { key: nextKey, heading: "", body: "" }]);
                    setNextKey(nextKey + 1);
                    edited();
                  }}
                >
                  自由な欄を足す
                </Button>
              </div>
            )}
          </div>
        );
      })}

      <div className="mb-4">
        <p className="text-sm font-medium text-slate-900">画像</p>
        <p className="mt-1 text-xs text-slate-500">
          画像を足すと、今の内容（画像の移動・削除を含む）が提出されます。
          <br />
          移動や削除だけのときは「{submitted ? "概要を更新する" : "概要を提出する"}」で保存します。
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={chooseFile} disabled={locked}>
            {imageBusy ? "保存しています…" : "画像を足す"}
          </Button>
          <span className="text-xs text-slate-500">
            {images.length} / {MAX_SUMMARY_IMAGES} 枚
          </span>
          <input ref={fileRef} type="file" accept={ACCEPT_ATTRIBUTE} className="hidden" onChange={onFile} />
        </div>
        {imageError && (
          <div className="mt-2">
            <InlineNotice tone="danger">{imageError}</InlineNotice>
          </div>
        )}
      </div>
      {error && (
        <div className="mb-3">
          <InlineNotice tone="danger">{error}</InlineNotice>
        </div>
      )}
      {done && !error && (
        <div className="mb-3">
          <InlineNotice tone="info">{done}</InlineNotice>
        </div>
      )}
      <Button type="submit" variant="primary" className="self-start" disabled={locked}>
        {submitted ? "概要を更新する" : "概要を提出する"}
      </Button>
    </form>
    <div className={expanded ? "" : "lg:sticky lg:top-20 lg:self-start"}>
      {expanded && (
        <div className="mt-6 flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={chooseFile} disabled={locked}>
              {imageBusy ? "保存しています…" : "画像を足す"}
            </Button>
            <span className="text-xs text-slate-500">
              {images.length} / {MAX_SUMMARY_IMAGES} 枚
            </span>
            <Button type="button" variant="primary" disabled={locked} onClick={() => formRef.current?.requestSubmit()}>
              {submitted ? "概要を更新する" : "概要を提出する"}
            </Button>
            <span className="text-xs text-slate-500">入力に戻るには、紙面の右上のボタンか、Esc キーを使います。</span>
          </div>
          {/* 拡大中は入力欄の説明文が隠れるので、ここにも保存のことを出す。 */}
          <p className="text-xs text-slate-500">画像を足すと、今の内容がそのまま提出されます。</p>
          {imageError && <InlineNotice tone="danger">{imageError}</InlineNotice>}
          {error && <InlineNotice tone="danger">{error}</InlineNotice>}
          {done && !error && <InlineNotice tone="info">{done}</InlineNotice>}
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-slate-900">
          <input type="checkbox" checked={avoid} onChange={(e) => setAvoid(e.target.checked)} />
          欄をよける
        </label>
      </div>
      <SummaryPaper
        sections={paperSections}
        avoid={avoid}
        onLayout={onLayout}
        teamId={teamId}
        occasionId={occasionId}
        input={baseInput}
        images={images}
        onChange={change}
        onRemove={(i) => {
          // 保存・画像の足しの間は消さない（ほかの操作と同じ。保存の結果で一覧を置き換えるので、その間の操作は消える）。
          if (locked) return;
          change(images.filter((_, k) => k !== i));
          setDone(null);
        }}
        expanded={expanded}
        onToggleExpand={() => setExpanded((v) => !v)}
        locked={locked}
      />
    </div>
    </div>
    </>
  );
}
