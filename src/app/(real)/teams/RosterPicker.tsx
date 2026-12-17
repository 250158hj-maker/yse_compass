"use client";

import { useState } from "react";
import { fieldClassName } from "@/components/ui/FormField";
import { InlineNotice } from "@/components/ui/InlineNotice";
import type { Roster, RosterEntry } from "@/lib/roster-csv";

// 読み込んだ名簿から、氏名を検索してチェックで選ぶ。名簿はこの画面の中だけで持ち、保存も送信もしない。
export function RosterPicker({
  roster,
  selectedIds,
  onToggle,
}: {
  roster: Roster;
  selectedIds: Set<number>;
  onToggle: (entry: RosterEntry, checked: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  // 空白の有無で外れないように、空白を除いて比べる。
  const key = (s: string) => s.replace(/\s/g, "").toLowerCase();
  const shown = roster.filter((r) => key(r.name).includes(key(query)));
  // 学籍番号は、同じ氏名が名簿に 2 人以上いるときだけ出す。
  const duplicated = new Set(roster.filter((r) => roster.some((o) => o.id !== r.id && o.name === r.name)).map((r) => r.id));

  return (
    <div className="mb-3">
      <input
        type="search"
        aria-label="名簿を氏名で検索"
        placeholder="氏名で検索"
        className={fieldClassName}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // 検索欄の Enter で、チームを作らない。
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
      <ul className="mt-2 max-h-56 overflow-y-auto rounded-md border border-slate-200 px-3 py-1">
        {shown.map((r) => (
          <li key={r.id}>
            <label className="flex items-center gap-2 py-1 text-sm text-slate-700">
              <input type="checkbox" checked={selectedIds.has(r.id)} onChange={(e) => onToggle(r, e.target.checked)} />
              {r.name}
              {duplicated.has(r.id) && <span className="text-xs text-slate-400">（学籍番号 {r.studentNumber}）</span>}
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="py-1 text-sm text-slate-500">当てはまる氏名がありません。</li>}
      </ul>
      <p className="mt-1 text-xs text-slate-500">名簿は {roster.length} 人。この画面の中だけで使い、保存しません。</p>
      {roster.skippedLines && (
        <div role="alert" className="mt-2">
          <InlineNotice tone="warning">
            氏名を読めなかった行が {roster.skippedLines.length} 行あります（{roster.skippedLines.join("、")} 行目）。
          </InlineNotice>
        </div>
      )}
    </div>
  );
}
