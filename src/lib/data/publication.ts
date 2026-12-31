import type { PrismaClient } from "@/generated/prisma/client";
import { isId, parseId } from "@/lib/ids";
import type { Actor } from "@/lib/data/years";

// 対応: docs/requirements.md §3-7・§4・decisions.md 2026-09-11（3 値と設定者）・2026-09-21（「許可」は作品名が必須）・2026-09-26（リーダー限定操作）・2026-12-20（設定できる時期）。
// 認可の一次防衛線はここに置く。設定できるのは、そのチームのリーダーのメンバー行に結びついた生徒と、先生だけ。時期の条件は、先生の代理設定と訂正にもかける。
// 「未設定」へ戻せるのは先生だけ（生徒が選ぶのは「許可」か「拒否」）。生徒は、アーカイブ済みの年度のチームを無いものとして扱う（H-60 の先行方針）。

type Db = Pick<PrismaClient, "team" | "work" | "eventOccasion">;

export type PublicationConsent = "unset" | "approved" | "rejected";

export type PublicationErrorCode = "forbidden" | "invalid_input" | "team_not_found" | "not_open_yet" | "title_required";

export class PublicationError extends Error {
  constructor(readonly code: PublicationErrorCode) {
    super(code);
    this.name = "PublicationError";
  }
}

// 「全発表会終了後」は、最終発表会のいちばん遅い開催日の当日（日本時間）から。開催日が 1 つも無い最終発表会があれば、まだ開かない。
export async function isConsentOpen(db: Pick<PrismaClient, "eventOccasion">, fiscalYearId: number, now = new Date()) {
  const finals = await db.eventOccasion.findMany({ where: { fiscalYearId, kind: "最終" }, select: { eventDays: { select: { eventDate: true } } } });
  const dates = finals.map((o) => o.eventDays.flatMap((d) => (d.eventDate ? [d.eventDate.toISOString().slice(0, 10)] : [])));
  if (dates.length === 0 || dates.some((d) => d.length === 0)) return false;
  const today = new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return today >= dates.flat().sort().at(-1)!;
}

// 設定してよい主体かを確かめて、設定者として記録する利用者の id と、チームの年度を返す。
async function authorize(db: Db, actor: Actor, teamId: number) {
  if (actor.role !== "teacher" && actor.role !== "student") throw new PublicationError("forbidden");
  if (!isId(teamId)) throw new PublicationError("invalid_input");
  const userId = parseId(actor.userId);
  if (userId === null) throw new PublicationError("forbidden");

  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { leaderMemberId: true, class: { select: { fiscalYearId: true, fiscalYear: { select: { isArchived: true } } } }, members: { where: { userId }, select: { id: true } } },
  });
  if (!team || (actor.role === "student" && team.class.fiscalYear.isArchived)) throw new PublicationError("team_not_found");
  if (actor.role === "student" && !team.members.some((m) => m.id === team.leaderMemberId)) throw new PublicationError("forbidden");
  return { userId, fiscalYearId: team.class.fiscalYearId };
}

// SC-14 の公開許可のパネル。読めるのも、設定してよい主体だけ。
export async function getPublicationConsent(db: Db, actor: Actor, teamId: number, now?: Date) {
  const { fiscalYearId } = await authorize(db, actor, teamId);
  const work = await db.work.findUnique({ where: { teamId }, select: { title: true, publicationConsent: true } });
  if (!work) throw new PublicationError("team_not_found");
  return { workTitle: work.title, consent: work.publicationConsent as PublicationConsent, open: await isConsentOpen(db, fiscalYearId, now) };
}

export async function setPublicationConsent(db: Db, actor: Actor, teamId: number, consent: PublicationConsent, now?: Date) {
  const { userId, fiscalYearId } = await authorize(db, actor, teamId);
  const allowed: PublicationConsent[] = actor.role === "teacher" ? ["unset", "approved", "rejected"] : ["approved", "rejected"];
  if (!allowed.includes(consent)) throw new PublicationError("invalid_input");
  if (!(await isConsentOpen(db, fiscalYearId, now))) throw new PublicationError("not_open_yet");

  // 作品名の条件は、更新の条件に入れる。先に読んで確かめると、確かめた後に作品名が空にされる。
  const { count } = await db.work.updateMany({
    where: { teamId, ...(consent === "approved" && { title: { not: null } }) },
    data: { publicationConsent: consent, consentSetBy: consent === "unset" ? null : userId },
  });
  if (count === 0) throw new PublicationError(consent === "approved" ? "title_required" : "team_not_found");
}

// SC-18 の一覧（先生専用）。見るだけなら、時期の条件は要らない。
export async function listPublicationConsents(db: Db, actor: Actor, fiscalYearId: number, now?: Date) {
  if (actor.role !== "teacher") throw new PublicationError("forbidden");
  if (!isId(fiscalYearId)) throw new PublicationError("invalid_input");
  const teams = await db.team.findMany({
    where: { class: { fiscalYearId } },
    orderBy: [{ class: { name: "asc" } }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      leaderMemberId: true,
      class: { select: { name: true } },
      members: { select: { id: true, name: true, user: { select: { name: true } } } },
      work: { select: { title: true, publicationConsent: true, consentSetByUser: { select: { name: true } } } },
    },
  });
  return {
    open: await isConsentOpen(db, fiscalYearId, now),
    teams: teams.map((t) => {
      const leader = t.members.find((m) => m.id === t.leaderMemberId);
      return {
        teamId: t.id,
        teamName: t.name,
        className: t.class.name,
        leaderName: leader ? (leader.user?.name ?? leader.name) : null,
        workTitle: t.work?.title ?? null,
        consent: (t.work?.publicationConsent ?? "unset") as PublicationConsent,
        setByName: t.work?.consentSetByUser?.name ?? null,
      };
    }),
  };
}
