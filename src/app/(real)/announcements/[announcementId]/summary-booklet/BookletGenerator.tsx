"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClassName } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField, fieldClassName } from "@/components/ui/FormField";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { generateSummaryBookletAction } from "@/lib/actions/summary-booklet";
import { bookletErrorMessage } from "@/lib/booklet-messages";
import type { BookletPlan, BookletPlanItem } from "@/lib/data/summary-booklet";
import { UNREACHABLE_MESSAGE, callAction } from "@/lib/call-action";

type Result = BookletPlan & { url: string; fileName: string; pageCount: number };

// 今年度の概要集のあいさつ文。日程などは、先生が書き足す。
const DEFAULT_PREFACE = `横浜システム工学院専門学校学生のアクティビティの集大成と言える卒業制作発表会を開催いたします。

卒業制作にあたっては、各学科内でチームを作り、企画から制作までを行いました。
それぞれの学科で学んだことだけではなく、学生たちが自ら調べ、手を動かし、試行錯誤しながら進めていきました。
叱咤激励や質問などをいただければ学生たちの励みになります。
何卒よろしくお願いいたします。`;

// 生成の結果（PDF）は保存しない（decisions.md 2026-10-22）。受け取った PDF をブラウザの中の URL にして、開く・保存する。画面を離れると消える。
export function BookletGenerator({ occasionId, plan }: { occasionId: number; plan: BookletPlan }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [departments, setDepartments] = useState("");
  const [preface, setPreface] = useState(DEFAULT_PREFACE);

  // 作り直したときと、画面を離れたときに、前の URL を解放する。
  const url = result?.url;
  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  const canGenerate = plan.included.length > 0;

  // 書き直す前の PDF を配らないように、入力を変えたら前の結果を消す。
  function edit(setValue: (value: string) => void, value: string) {
    setValue(value);
    setResult(null);
  }

  function generate(skipConfirmed: boolean) {
    setError(null);
    startTransition(async () => {
      const res = await callAction(() => generateSummaryBookletAction(occasionId, { skipConfirmed, departments, preface }));
      if (!res) {
        setError(UNREACHABLE_MESSAGE);
        return;
      }
      if (!res.ok) {
        setResult(null);
        setError(bookletErrorMessage(res.code));
        // 一覧を見たあとに提出や発表順が変わったときのために、一覧を読み直す。
        router.refresh();
        return;
      }
      const { pdf, fileName, pageCount, included, skipped } = res.data;
      const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }));
      setResult({ url: blobUrl, fileName, pageCount, included, skipped });
      router.refresh();
    });
  }

  // スキップするチームがあるときだけ、確認を挟む（04 SC-11）。
  function handleGenerate() {
    if (plan.skipped.length > 0) setConfirmOpen(true);
    else generate(false);
  }

  const generateButton = (label: string, variant: "primary" | "secondary") => (
    <Button variant={variant} onClick={handleGenerate} disabled={!canGenerate || pending}>
      {pending ? "生成しています…" : label}
    </Button>
  );

  return (
    <div className="mt-4 flex flex-col gap-4">
      {error && <InlineNotice tone="danger">{error}</InlineNotice>}

      <Card>
        <SectionHeading>表紙とはじめに</SectionHeading>
        <p className="mb-3 text-xs text-slate-500">入力した内容は保存されません。画面を開き直すと元に戻ります。</p>
        <FormField label="表紙に載せる学科名" htmlFor="booklet-departments" hint="1行に1学科。空欄なら表紙に載せません。">
          <textarea id="booklet-departments" rows={2} className={fieldClassName} value={departments} disabled={pending} onChange={(e) => edit(setDepartments, e.target.value)} />
        </FormField>
        <FormField label="はじめに" htmlFor="booklet-preface" hint="日程などを書き足せます。空欄にすると、このページは作りません。">
          <textarea id="booklet-preface" rows={10} className={fieldClassName} value={preface} disabled={pending} onChange={(e) => edit(setPreface, e.target.value)} />
        </FormField>
      </Card>

      {result ? (
        <Card>
          <p className="text-sm font-semibold break-all text-slate-900">{result.fileName}</p>
          <p className="mt-1 text-xs text-slate-500">{result.pageCount} ページ</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={result.url} target="_blank" rel="noopener noreferrer" className={buttonClassName("primary")}>
              別タブで開く
            </a>
            <a href={result.url} download={result.fileName} className={buttonClassName("secondary")}>
              ダウンロード
            </a>
            {generateButton("作り直す", "secondary")}
          </div>
          <div className="mt-5">
            <SectionHeading>入ったチーム（{result.included.length}）</SectionHeading>
            <TeamList items={result.included} />
          </div>
          {result.skipped.length > 0 && (
            <div className="mt-5">
              <SectionHeading>スキップしたチーム（{result.skipped.length}）</SectionHeading>
              <SkippedList items={result.skipped} />
            </div>
          )}
        </Card>
      ) : (
        <>
          <Card>
            <SectionHeading>この順で束ねます</SectionHeading>
            {plan.included.length === 0 ? <p className="text-sm text-slate-500">入るチームがありません。</p> : <PlanList items={plan.included} />}
            {plan.skipped.length > 0 && (
              <div className="mt-5">
                <SectionHeading>スキップするチーム（{plan.skipped.length}）</SectionHeading>
                <SkippedList items={plan.skipped} />
              </div>
            )}
          </Card>
          <div className="flex flex-wrap items-center gap-3">
            {generateButton("概要集を生成する", "primary")}
            {!canGenerate && <span className="text-sm text-slate-500">概要の提出がありません</span>}
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => generate(true)}
        pending={pending}
        error={error}
        title={`${plan.skipped.length} チームをスキップして生成します`}
        description={`概要が未提出：${plan.skipped.map((t) => t.teamName).join("、")}`}
        confirmLabel="スキップして生成する"
      />
    </div>
  );
}

// 一覧の 1 行は「番号／チーム名／作品名」（04 SC-11）。作品名が未設定なら、薄い文字で出す。
function Row({ item, mark }: { item: BookletPlanItem; mark?: boolean }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 rounded-md bg-slate-50 px-3 py-2 text-sm">
      <span className="w-6 shrink-0 text-xs text-slate-500">{item.displayOrder ?? "–"}</span>
      <span className="font-medium text-slate-900">{item.teamName}</span>
      <span className={item.workTitle ? "text-slate-600" : "text-slate-400"}>{item.workTitle ?? "作品名が未設定"}</span>
      {mark && <Badge tone="amber">順番が未設定</Badge>}
    </li>
  );
}

// 順番が未設定のチームは、「入るチーム」の下に区切りを作って並べ、番号の代わりに「–」と「順番が未設定」の印を出す（04 SC-11）。
function PlanList({ items }: { items: BookletPlanItem[] }) {
  const ordered = items.filter((t) => t.displayOrder !== null);
  const unordered = items.filter((t) => t.displayOrder === null);
  return (
    <>
      {ordered.length > 0 && <TeamList items={ordered} />}
      {unordered.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-xs font-semibold text-slate-500">順番が未設定のチーム</h3>
          <ul className="flex flex-col gap-1.5">
            {unordered.map((t) => (
              <Row key={t.teamId} item={t} mark />
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function TeamList({ items }: { items: BookletPlanItem[] }) {
  return (
    <ol className="flex flex-col gap-1.5">
      {items.map((t) => (
        <Row key={t.teamId} item={t} />
      ))}
    </ol>
  );
}

// スキップするチームは、チーム名と「概要が未提出」を出す（04 SC-11）。
function SkippedList({ items }: { items: BookletPlanItem[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((t) => (
        <li key={t.teamId} className="flex flex-wrap items-baseline gap-x-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">
          <span className="font-semibold">{t.teamName}</span>
          <span>概要が未提出</span>
        </li>
      ))}
    </ul>
  );
}
