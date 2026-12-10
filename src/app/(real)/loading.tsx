// 画面を移る間の表示（Issue #429）。
export default function Loading() {
  return (
    <p role="status" className="mx-auto max-w-6xl text-sm text-slate-500">
      読み込み中…
    </p>
  );
}
