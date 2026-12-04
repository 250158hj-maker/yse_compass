"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FormField, fieldClassName } from "@/components/ui/FormField";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { createTeamAction } from "@/lib/actions/teams";
import { decodeRosterBytes, parseRoster, type RosterEntry } from "@/lib/roster-csv";
import { RosterPicker } from "./RosterPicker";
import { useTeamAction } from "./use-team-action";

type YearOption = { id: number; year: number; classes: { id: number; name: string }[] };
// rosterId があるのは、名簿から選んだ行（氏名は直さず、そのまま使う）。無いのは、手で入れる行。
type MemberRow = { key: number; name: string; rosterId?: number; autoFocus?: boolean };

// 先生がチームを作る（#6）。名簿は 1 人ずつ入力（H-40 の先行方針）か、名簿の CSV を読み込んで選ぶ（H-40 の選択肢 C）。リーダーはこのフォームでは指定を必須にする（`decisions.md` 2026-10-20。データ層は省略できる）。
// どの年度のクラスに作るかが見えるように、年度を先頭に置く（H-54 の先行方針に対する水戸さんの条件）。
export function CreateTeamForm({ years, initialYearId }: { years: YearOption[]; initialYearId: number }) {
  const router = useRouter();
  const { run, pending, error } = useTeamAction({ refresh: false });
  const [yearId, setYearId] = useState(initialYearId);
  const year = years.find((y) => y.id === yearId) ?? years[0];
  const [classId, setClassId] = useState<number | null>(year.classes[0]?.id ?? null);
  const [name, setName] = useState("");
  const [workTitle, setWorkTitle] = useState("");
  const [members, setMembers] = useState<MemberRow[]>([{ key: 1, name: "" }]);
  const [nextKey, setNextKey] = useState(2);
  const [leaderKey, setLeaderKey] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);

  async function loadRoster(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    input.value = ""; // 同じファイルを選び直せるようにする。
    let entries: RosterEntry[] = [];
    try {
      entries = parseRoster(decodeRosterBytes(await file.arrayBuffer()));
    } catch {
      // 下の案内にまとめる。
    }
    if (entries.length === 0) return setRosterError("名簿を読み取れませんでした。3 列目に氏名がある CSV を選んでください。");
    setRosterError(null);
    setRoster(entries);
    // 読み込み直したら、前の名簿との対応は外して、手で入れた行と同じにする。空の行は残さない。
    setMembers((cur) => cur.filter((m) => m.name.trim() !== "").map(({ key, name }) => ({ key, name })));
  }

  function toggleRoster(entry: RosterEntry, checked: boolean) {
    if (!checked) return setMembers((cur) => cur.filter((m) => m.rosterId !== entry.id));
    setMembers((cur) => [...cur.filter((m) => m.name.trim() !== ""), { key: nextKey, name: entry.name, rosterId: entry.id }]);
    setNextKey(nextKey + 1);
  }

  function changeYear(id: number) {
    setYearId(id);
    setClassId(years.find((y) => y.id === id)?.classes[0]?.id ?? null);
  }

  // 氏名欄の Enter は、送信せず次の行へ移る（最後の行なら行を足して移る）。日本語入力の変換を確定する Enter は、そのままにする。
  function nextRowOnEnter(e: React.KeyboardEvent<HTMLInputElement>, index: number) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const next = members.slice(index + 1).find((m) => m.rosterId === undefined);
    if (next) {
      document.getElementById(`member-name-${next.key}`)?.focus();
      return;
    }
    if (members[index].name.trim() === "") return;
    setMembers([...members, { key: nextKey, name: "", autoFocus: true }]);
    setNextKey(nextKey + 1);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const filled = members.filter((m) => m.name.trim() !== "");
    if (classId === null) return setFormError("この年度にはクラスがありません。");
    if (name.trim() === "") return setFormError("チーム名を入れてください。");
    if (filled.length === 0) return setFormError("メンバーを 1 人以上入れてください。");
    const leaderIndex = filled.findIndex((m) => m.key === leaderKey);
    if (leaderIndex < 0) return setFormError("リーダーを選んでください。");
    setFormError(null);
    run(
      () => createTeamAction({ classId, name, workTitle, members: filled.map((m) => m.name), leaderIndex }),
      (team) => router.push(`/teams/${team.id}`),
    );
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold text-slate-900">チームを作る</h2>
      <form onSubmit={submit}>
        <InlineNotice tone="info">
          作成する年度：<strong>{year.year}年度</strong>
          {years.length > 1 && "（下で切り替えられます）"}
        </InlineNotice>
        <div className="mt-4 grid gap-x-4 sm:grid-cols-2">
          <FormField label="年度" htmlFor="year" required>
            <select id="year" className={fieldClassName} value={yearId} onChange={(e) => changeYear(Number(e.target.value))}>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.year}年度
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="クラス" htmlFor="class" required>
            <select
              id="class"
              className={fieldClassName}
              value={classId ?? ""}
              onChange={(e) => setClassId(Number(e.target.value))}
              disabled={year.classes.length === 0}
            >
              {year.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="チーム名" htmlFor="team-name" required>
            <input id="team-name" className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="作品名" htmlFor="work-title" hint="あとから入れても構いません。">
            <input id="work-title" className={fieldClassName} value={workTitle} onChange={(e) => setWorkTitle(e.target.value)} />
          </FormField>
        </div>

        <fieldset className="mb-4">
          <legend className="mb-1 text-sm font-medium text-slate-700">
            メンバー（氏名）<span className="ml-1 text-rose-600">*</span>
          </legend>
          <div className="mb-2">
            <label className="inline-block cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-brand-600">
              {roster ? "名簿 CSV を選び直す" : "名簿 CSV を読み込む"}
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={loadRoster} />
            </label>
          </div>
          {rosterError && <InlineNotice tone="danger">{rosterError}</InlineNotice>}
          {roster && (
            <>
              <RosterPicker
                roster={roster}
                selectedIds={new Set(members.flatMap((m) => (m.rosterId === undefined ? [] : [m.rosterId])))}
                onToggle={toggleRoster}
              />
              <p className="mb-1 text-sm text-slate-700">選んだメンバー（{members.filter((m) => m.name.trim() !== "").length} 人）</p>
            </>
          )}
          <div className="space-y-2">
            {members.map((m, i) => (
              <div key={m.key} className="flex items-center gap-2">
                {m.rosterId === undefined ? (
                  <input
                    id={`member-name-${m.key}`}
                    aria-label={`メンバー ${i + 1} の氏名`}
                    className={fieldClassName}
                    value={m.name}
                    autoFocus={m.autoFocus}
                    onKeyDown={(e) => nextRowOnEnter(e, i)}
                    onChange={(e) => setMembers(members.map((x) => (x.key === m.key ? { ...x, name: e.target.value } : x)))}
                  />
                ) : (
                  <span className="min-w-0 flex-1 text-sm text-slate-900">{m.name}</span>
                )}
                <label className="flex shrink-0 items-center gap-1 text-sm text-slate-600">
                  <input type="radio" name="leader" checked={leaderKey === m.key} onChange={() => setLeaderKey(m.key)} />
                  リーダー
                </label>
                <Button
                  type="button"
                  className="shrink-0 whitespace-nowrap"
                  // 手入力だけのときは、最後の 1 行は消さない。
                  disabled={!roster && members.length === 1}
                  aria-label={`メンバー ${i + 1} を外す`}
                  onClick={() => setMembers(members.filter((x) => x.key !== m.key))}
                >
                  外す
                </Button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            className="mt-2"
            onClick={() => {
              setMembers([...members, { key: nextKey, name: "" }]);
              setNextKey(nextKey + 1);
            }}
          >
            {roster ? "手入力で追加" : "メンバーを追加"}
          </Button>
        </fieldset>

        {(formError ?? error) && <InlineNotice tone="danger">{formError ?? error}</InlineNotice>}
        <div className="mt-4">
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "作成中…" : "作成する"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
