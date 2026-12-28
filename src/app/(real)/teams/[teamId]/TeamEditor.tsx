"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField, fieldClassName } from "@/components/ui/FormField";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { addMemberAction, linkMemberAction, renameMemberAction, setLeaderAction, setMemberEmailAction, unlinkMemberAction, updateTeamAction } from "@/lib/actions/teams";
import { useTeamAction } from "../use-team-action";

type Team = {
  id: number;
  name: string;
  workTitle: string;
  leaderMemberId: number | null;
  members: Member[];
};

type Member = { id: number; name: string; accountEmail: string | null; rosterEmail: string | null };
type Candidate = { id: number; name: string; email: string };

// 先生の編集。削除と他チームへの移動は作らない（H-41）。誤りは氏名の編集で直す。
// モックの 2 列の枠に合わせて、チーム情報（左の列）とメンバー（右の列）を別の部品にしてある。
export function MembersEditor({ team, candidates }: { team: Team; candidates: Candidate[] }) {
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold text-slate-900">メンバー</h2>
      {team.leaderMemberId === null && <InlineNotice tone="warning">リーダーが決まっていません。下で指定してください。</InlineNotice>}
      <ul className="mt-3 space-y-2">
        {team.members.map((m) => (
          <MemberRow key={m.id} member={m} teamId={team.id} isLeader={m.id === team.leaderMemberId} candidates={candidates} />
        ))}
      </ul>
      <AddMemberForm teamId={team.id} />
    </Card>
  );
}

export function TeamInfoForm({ team }: { team: Team }) {
  const { run, pending, error } = useTeamAction();
  const [name, setName] = useState(team.name);
  const [workTitle, setWorkTitle] = useState(team.workTitle);
  const [saved, setSaved] = useState(false);
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold text-slate-900">チーム情報</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          run(() => updateTeamAction(team.id, { name, workTitle }), () => setSaved(true));
        }}
      >
        <div className="grid gap-x-4 sm:grid-cols-2">
          <FormField label="チーム名" htmlFor="team-name" required>
            <input id="team-name" className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="作品名" htmlFor="work-title">
            <input id="work-title" className={fieldClassName} value={workTitle} onChange={(e) => setWorkTitle(e.target.value)} />
          </FormField>
        </div>
        {error && <InlineNotice tone="danger">{error}</InlineNotice>}
        {saved && !error && <InlineNotice tone="info">保存しました。</InlineNotice>}
        <div className="mt-3">
          <Button type="submit" variant="primary" disabled={pending}>
            保存
          </Button>
        </div>
      </form>
    </Card>
  );
}

// 1 行 = 氏名と印、下にアカウントの結びつけの状態。右端の三本線を押すと、行の下に操作が開く（押すと ✕ に変わる）。
// 氏名を直すときだけ、その行が入力欄に変わる。書き換えて保存していない間は「未保存」の印を出す。
function MemberRow({ member, teamId, isLeader, candidates }: { member: Member; teamId: number; isLeader: boolean; candidates: Candidate[] }) {
  const { run, pending, error } = useTeamAction();
  const [name, setName] = useState(member.name);
  const [rosterEmail, setRosterEmail] = useState(member.rosterEmail ?? "");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);
  const [userId, setUserId] = useState("");
  const [confirmingUnlink, setConfirmingUnlink] = useState(false);
  const menuId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const unsaved = name.trim() !== member.name || rosterEmail.trim() !== (member.rosterEmail ?? "");

  // 直している間、三本線は隠れて押せず、フォーカスを受けない。先に画面へ反映してから、フォーカスを戻す。
  function closeAndFocusToggle() {
    flushSync(() => {
      setOpen(false);
      setEditing(false);
      setLinking(false);
    });
    toggleRef.current?.focus();
  }

  function closeAll() {
    setName(member.name);
    setRosterEmail(member.rosterEmail ?? "");
    closeAndFocusToggle();
  }

  return (
    <li
      className="rounded-md border border-slate-200 px-3 py-2"
      onKeyDown={(e) => {
        if (e.key === "Escape" && (open || editing || linking)) closeAll();
      }}
    >
      <div className="flex items-center gap-2">
        {editing ? (
          <form
            className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (unsaved) {
                run(
                  async () => {
                    // 変わった項目だけ送る（氏名だけ・メールだけの修正がある）。
                    if (name.trim() !== member.name) {
                      const renamed = await renameMemberAction(member.id, name);
                      if (!renamed.ok) return renamed;
                    }
                    return rosterEmail.trim() !== (member.rosterEmail ?? "") ? setMemberEmailAction(member.id, rosterEmail.trim() || null) : { ok: true as const, data: undefined };
                  },
                  closeAndFocusToggle,
                );
              }
            }}
          >
            <input
              autoFocus
              aria-label={`${member.name} の氏名`}
              className={`${fieldClassName} min-w-0 max-w-xs`}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              type="email"
              aria-label={`${member.name} のメールアドレス`}
              placeholder="メール（任意）"
              className={`${fieldClassName} min-w-0 max-w-xs`}
              value={rosterEmail}
              onChange={(e) => setRosterEmail(e.target.value)}
            />
            <Button type="submit" className="whitespace-nowrap" disabled={pending || !unsaved}>
              保存
            </Button>
            <Button type="button" className="whitespace-nowrap" disabled={pending} onClick={closeAll}>
              やめる
            </Button>
            {unsaved && <span className="text-xs text-amber-700">未保存</span>}
          </form>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-slate-900">{member.name}</span>
              <span className="block truncate text-xs text-slate-500">{member.accountEmail ?? (member.rosterEmail ? `未結びつけ（名簿のメール：${member.rosterEmail}）` : "アカウント未結びつけ")}</span>
            </span>
            {isLeader && <Badge tone="amber">リーダー</Badge>}
          </>
        )}
        <button
          ref={toggleRef}
          type="button"
          aria-label={`${member.name} のメニュー`}
          aria-expanded={open}
          aria-controls={menuId}
          disabled={editing}
          onClick={() => setOpen((v) => !v)}
          // 直している間は押せないので、隠して欄に幅を回す（閉じるのは「やめる」と Esc）。
          className={`relative h-9 w-9 shrink-0 rounded-md text-brand-600 hover:bg-slate-50 ${editing ? "hidden" : ""}`}
        >
          <span aria-hidden="true" className={`absolute left-2 top-[11px] h-0.5 w-5 bg-current transition-transform duration-300 motion-reduce:transition-none ${open ? "translate-y-[7px] rotate-45" : ""}`} />
          <span aria-hidden="true" className={`absolute left-2 top-[18px] h-0.5 w-5 bg-current transition-opacity duration-200 motion-reduce:transition-none ${open ? "opacity-0" : ""}`} />
          <span aria-hidden="true" className={`absolute left-2 top-[25px] h-0.5 w-5 bg-current transition-transform duration-300 motion-reduce:transition-none ${open ? "-translate-y-[7px] -rotate-45" : ""}`} />
        </button>
      </div>
      <div
        id={menuId}
        className={`grid transition-[grid-template-rows] duration-300 motion-reduce:transition-none ${open && !editing ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
        inert={!open || editing}
      >
        <div className="overflow-hidden">
          <ul className="mt-2 divide-y divide-slate-200 rounded-md bg-sky-50 text-sm">
            <li>
              <button type="button" className="w-full px-3 py-2.5 text-left text-slate-700 hover:bg-sky-100" onClick={() => setEditing(true)}>
                名前・メールを直す
              </button>
            </li>
            {!isLeader && (
              <li>
                <button
                  type="button"
                  disabled={pending}
                  className="w-full px-3 py-2.5 text-left text-slate-700 hover:bg-sky-100 disabled:text-slate-300"
                  onClick={() =>
                    run(
                      () => setLeaderAction(teamId, member.id),
                      () => {
                        setOpen(false);
                        toggleRef.current?.focus();
                      },
                    )
                  }
                >
                  リーダーにする
                </button>
              </li>
            )}
            <li>
              <button
                type="button"
                disabled={pending}
                className="w-full px-3 py-2.5 text-left text-slate-700 hover:bg-sky-100 disabled:text-slate-300"
                onClick={() => {
                  setOpen(false);
                  if (member.accountEmail) {
                    // ダイアログは閉じたとき開く前の場所へ戻す。このボタンはメニューと一緒に操作できなくなるので、先に三本線へ移す。
                    toggleRef.current?.focus();
                    setConfirmingUnlink(true);
                  } else setLinking(true);
                }}
              >
                {member.accountEmail ? "結びつけを解除する" : "アカウントを結ぶ"}
              </button>
            </li>
          </ul>
        </div>
      </div>
      {linking && !member.accountEmail && (
        <form
          className="mt-2 space-y-2 rounded-md bg-sky-50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => linkMemberAction(member.id, Number(userId)),
              () => {
                setLinking(false);
                setUserId("");
                toggleRef.current?.focus();
              },
            );
          }}
        >
          {candidates.length === 0 ? (
            <p className="text-sm text-slate-600">結べるアカウントがありません。本人に一度サインインしてもらってください。</p>
          ) : (
            <select autoFocus aria-label={`${member.name} に結ぶアカウント`} className={fieldClassName} value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">生徒を選ぶ</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}（{c.email}）
                </option>
              ))}
            </select>
          )}
          <div className="flex flex-wrap gap-2">
            {candidates.length > 0 && (
              <Button type="submit" className="whitespace-nowrap" disabled={pending || userId === ""}>
                結ぶ
              </Button>
            )}
            <Button type="button" className="whitespace-nowrap" disabled={pending} onClick={closeAll}>
              やめる
            </Button>
          </div>
        </form>
      )}
      <ConfirmDialog
        open={confirmingUnlink}
        onClose={() => setConfirmingUnlink(false)}
        onConfirm={() => run(() => unlinkMemberAction(member.id))}
        pending={pending}
        error={error}
        title={`${member.name}さんのアカウントの結びつけを解除しますか？`}
        description={`${member.accountEmail} では、このチームの提出ができなくなります。あとで結び直せます。`}
        confirmLabel="結びつけを解除する"
      />
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </li>
  );
}

function AddMemberForm({ teamId }: { teamId: number }) {
  const { run, pending, error } = useTeamAction();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <form
      className="mt-4 border-t border-slate-200 pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        // 続けて次の人を入れられるように、成功したら入力欄へフォーカスを戻す（押した「足す」は空の欄で無効になる）。
        run(() => addMemberAction(teamId, name, email.trim() || null), () => {
          setName("");
          setEmail("");
          inputRef.current?.focus();
        });
      }}
    >
      <FormField label="メンバーを足す" htmlFor="new-member" hint="足したメンバーは、削除もほかのチームへの移動もできません。">
        {/* チーム詳細では右の列に入って幅が狭いので、縦に並べる（横に並べると、メール欄の案内が切れる）。 */}
        <div className="flex flex-col gap-2">
          <input id="new-member" ref={inputRef} className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} />
          <input type="email" aria-label="足すメンバーのメールアドレス" placeholder="メール（任意）" className={fieldClassName} value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" className="self-start whitespace-nowrap" disabled={pending || name.trim() === ""}>
            足す
          </Button>
        </div>
      </FormField>
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </form>
  );
}
