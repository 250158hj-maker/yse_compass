"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormField, fieldClassName } from "@/components/ui/FormField";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { deleteClassAction, updateYearAction } from "@/lib/actions/years";
import { MAX_CLASS_NAME_LENGTH } from "@/lib/year-rules";
import { useYearAction } from "./use-year-action";

type ClassRow = { key: number; id?: number; name: string; teamCount?: number };

// 年度の訂正（誤って登録したときの手当て）。年度の数字を直し、クラスの名前を直す・足す・消す。
// 年度の削除は持たない（運用の方針）。クラスの削除は、チームが 1 つも無く、最後の 1 クラスでないときだけ（decisions.md 2026-12-18）。
// クラスの削除は、【保存】とは別に、押した時点でサーバーへ送る（確認のダイアログを経る）。保存前の名前の直しは、そのまま残す。
// 保存できたら、onDone を呼ぶ（呼ぶ側が、フォームを閉じるのに使う）。
export function EditYearForm({ id, year, classes, onDone }: { id: number; year: number; classes: { id: number; name: string; teamCount: number }[]; onDone: () => void }) {
  const { run, pending, error } = useYearAction();
  const [yearText, setYearText] = useState(String(year));
  const [rows, setRows] = useState<ClassRow[]>(() => classes.map((c, i) => ({ key: i + 1, id: c.id, name: c.name, teamCount: c.teamCount })));
  const [nextKey, setNextKey] = useState(classes.length + 1);
  const [formError, setFormError] = useState<string | null>(null);
  // 確認に出す名前は、入力中の値ではなく、保存済みのもの。
  const [deleting, setDeleting] = useState<ClassRow | null>(null);
  // 最後の 1 クラスは消せない（0 件だと、その年度にチームを作れなくなる）。数えるのは、保存済みのクラスだけ。
  const savedCount = rows.filter((r) => r.id !== undefined).length;

  function validate(): string | null {
    const y = Number(yearText);
    if (yearText.trim() === "" || !Number.isInteger(y) || y < 1000 || y > 9999) return "年度は西暦 4 桁で入れてください。";
    const names = rows.map((r) => r.name.trim());
    if (names.some((n) => n === "")) return "空のクラス名があります。入れるか、足した行を消してください。";
    if (new Set(names).size !== names.length) return "同じクラス名が重なっています。";
    return null;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const message = validate();
    setFormError(message);
    if (message) return;
    run(() => updateYearAction(id, { year: Number(yearText), classes: rows.map((r) => ({ id: r.id, name: r.name.trim() })) }), onDone);
  }

  return (
    <form onSubmit={submit} className="mt-4 border-t border-slate-200 pt-4">
      <div className="max-w-xs">
        <FormField label="年度" htmlFor={`edit-year-${id}`} required hint="西暦 4 桁（例：2027）">
          <input
            id={`edit-year-${id}`}
            type="number"
            inputMode="numeric"
            className={fieldClassName}
            value={yearText}
            min={1000}
            max={9999}
            onChange={(e) => setYearText(e.target.value)}
          />
        </FormField>
      </div>

      <fieldset className="mb-4">
        <legend className="mb-1 text-sm font-medium text-slate-700">クラス</legend>
        <p className="mb-2 text-xs text-slate-400">名前を直したり、クラスを足したり、消したりできます。チームが登録されているクラスと、最後の 1 クラスは消せません。</p>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={r.key} className="flex items-center gap-2">
              <input
                aria-label={`クラス ${i + 1} の名前`}
                className={fieldClassName}
                maxLength={MAX_CLASS_NAME_LENGTH}
                value={r.name}
                onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))}
              />
              {r.id === undefined ? (
                <Button type="button" className="shrink-0 whitespace-nowrap" aria-label={`クラス ${i + 1} の行を消す`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                  この行を消す
                </Button>
              ) : r.teamCount ? (
                <span className="shrink-0 whitespace-nowrap text-xs text-slate-500">チーム {r.teamCount} 件あり・消せません</span>
              ) : savedCount <= 1 ? (
                <span className="shrink-0 whitespace-nowrap text-xs text-slate-500">最後の 1 クラスは消せません</span>
              ) : (
                <Button type="button" variant="danger" className="shrink-0 whitespace-nowrap" disabled={pending} aria-label={`クラス ${i + 1} を削除する`} onClick={() => setDeleting({ ...r, name: classes.find((c) => c.id === r.id)?.name ?? r.name })}>
                  削除
                </Button>
              )}
            </div>
          ))}
        </div>
        <Button
          type="button"
          className="mt-2"
          onClick={() => {
            setRows([...rows, { key: nextKey, name: "" }]);
            setNextKey(nextKey + 1);
          }}
        >
          クラスを足す
        </Button>
      </fieldset>

      {(formError ?? error) && <InlineNotice tone="danger">{formError ?? error}</InlineNotice>}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          const target = deleting;
          if (target?.id === undefined) return;
          const classId = target.id;
          run(() => deleteClassAction(id, classId), () => setRows((current) => current.filter((x) => x.key !== target.key)));
        }}
        pending={pending}
        error={error}
        title={`クラス「${deleting?.name ?? ""}」を削除しますか？`}
        description="元に戻せません。"
        confirmLabel="削除する"
        confirmVariant="danger"
      />
      <div className="mt-4 flex gap-2">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "保存中…" : "保存"}
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={onDone}>
          キャンセル
        </Button>
      </div>
    </form>
  );
}
