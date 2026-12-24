import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { isId } from "@/lib/ids";
import { SUMMARY_SLOT_TYPE } from "@/lib/data/slots";
import { isMemberOf, isReplacedAfterDeadline } from "@/lib/data/submissions";
import { bookletTeamSelect, toBookletTeam, toExtraSections } from "@/lib/data/summaries";
import { EVENT_KINDS, type Actor } from "@/lib/data/years";

// 対応: docs/requirements.md §3-7・§4・design/04-screen.md SC-15〜17。キーワード検索は入れていない（Issue #406 の 2026-12-20 のコメント）。
// 返すのは、アーカイブ済みの年度の、公開許可が「許可」の作品だけ。生徒にも先生にも同じ絞り込みをかける（decisions.md 2026-10-20 の H-45 の行）。
// 公開していない発表会の資料・概要・コメントは、「許可」の作品でも、先生と自チームの生徒にだけ返す（同行の ①）。
// コメントは読むだけ（H-76 の先行方針で、アーカイブ済みの年度には書き込めない）。
// 作品の説明は出さない（H-49）。一覧の使用技術は、どの発表会の概要から取るかが決まっていないので、まだ返さない（#160）。

type Db = Pick<PrismaClient, "fiscalYear" | "team" | "teamMember" | "presentation" | "submission" | "summary">;

export type ArchiveErrorCode = "forbidden" | "invalid_input" | "not_found";

export class ArchiveError extends Error {
  constructor(readonly code: ArchiveErrorCode) {
    super(code);
    this.name = "ArchiveError";
  }
}

function assertReader(actor: Actor) {
  if (actor.role !== "teacher" && actor.role !== "student") throw new ArchiveError("forbidden");
}

const approved = {
  class: { fiscalYear: { isArchived: true } },
  work: { is: { publicationConsent: "approved" } },
} satisfies Prisma.TeamWhereInput;

// SC-15 の年度一覧。
export async function listArchivedYears(db: Db, actor: Actor) {
  assertReader(actor);
  return db.fiscalYear.findMany({ where: { isArchived: true }, orderBy: { year: "desc" }, select: { id: true, year: true } });
}

// SC-16。アーカイブ済みでない年度は、無い年度と同じ結果にする。
export async function listArchivedWorks(db: Db, actor: Actor, fiscalYearId: number) {
  assertReader(actor);
  if (!isId(fiscalYearId)) throw new ArchiveError("invalid_input");
  const year = await db.fiscalYear.findFirst({ where: { id: fiscalYearId, isArchived: true }, select: { year: true } });
  if (!year) throw new ArchiveError("not_found");
  const teams = await db.team.findMany({
    where: { AND: [approved, { class: { fiscalYearId } }] },
    orderBy: [{ work: { title: "asc" } }, { id: "asc" }],
    select: { id: true, name: true, work: { select: { title: true } } },
  });
  return { year: year.year, works: teams.map((t) => ({ teamId: t.id, teamName: t.name, workTitle: t.work?.title ?? null })) };
}

// SC-17。許可でない作品は、無い作品と同じ結果にする。
export async function getArchivedWork(db: Db, actor: Actor, teamId: number) {
  assertReader(actor);
  if (!isId(teamId)) throw new ArchiveError("invalid_input");
  const team = await db.team.findFirst({
    where: { AND: [approved, { id: teamId }] },
    select: { ...bookletTeamSelect, class: { select: { name: true, fiscalYear: { select: { id: true, year: true } } } } },
  });
  if (!team) throw new ArchiveError("not_found");

  const seesUnpublished = actor.role === "teacher" || (await isMemberOf(db, actor, teamId));
  const presentations = await db.presentation.findMany({
    where: { teamId, ...(!seesUnpublished && { eventOccasion: { isPublished: true } }) },
    select: {
      eventOccasion: { select: { id: true, kind: true } },
      comments: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, parentCommentId: true, body: true, isDeleted: true, createdAt: true, editedAt: true, user: { select: { name: true } } },
      },
    },
  });
  const occasionIds = presentations.map((p) => p.eventOccasion.id);
  const submissions = await db.submission.findMany({
    where: { teamId, materialSlot: { eventOccasionId: { in: occasionIds }, NOT: { slotType: SUMMARY_SLOT_TYPE } } },
    orderBy: { materialSlotId: "asc" },
    select: { url: true, firstSubmittedAt: true, lastSubmittedAt: true, materialSlot: { select: { id: true, eventOccasionId: true, slotType: true, deadline: true } } },
  });
  const summaries = await db.summary.findMany({
    where: { teamId, eventOccasionId: { in: occasionIds } },
    select: {
      eventOccasionId: true,
      introduction: true,
      workOverview: true,
      techStack: true,
      closing: true,
      extraSections: true,
      images: { orderBy: { displayOrder: "asc" }, select: { imageData: true, x: true, y: true, width: true, height: true } },
    },
  });

  const kindOrder = (kind: string) => (EVENT_KINDS as readonly string[]).indexOf(kind);
  const occasions = presentations
    .toSorted((a, b) => kindOrder(a.eventOccasion.kind) - kindOrder(b.eventOccasion.kind) || a.eventOccasion.id - b.eventOccasion.id)
    .map(({ eventOccasion, comments }) => {
      const summary = summaries.find((s) => s.eventOccasionId === eventOccasion.id);
      const items = comments.map((c) => ({
        id: c.id,
        parentCommentId: c.parentCommentId,
        // 削除済みは、本文と投稿者名を返さない（comments.ts と同じ）。
        authorName: c.isDeleted ? null : c.user.name,
        body: c.isDeleted ? null : c.body,
        isDeleted: c.isDeleted,
        createdAt: c.createdAt,
        editedAt: c.isDeleted ? null : c.editedAt,
      }));
      return {
        occasionId: eventOccasion.id,
        kind: eventOccasion.kind,
        links: submissions
          .filter((x) => x.materialSlot.eventOccasionId === eventOccasion.id)
          .map((x) => ({
            slotId: x.materialSlot.id,
            slotType: x.materialSlot.slotType,
            url: x.url,
            firstSubmittedAt: x.firstSubmittedAt,
            lastUpdatedAt: isReplacedAfterDeadline(x.firstSubmittedAt, x.lastSubmittedAt, x.materialSlot.deadline) ? x.lastSubmittedAt : null,
          })),
        // 発表詳細・概要集と同じ紙面を組めるように、紙面の 1 チーム分の形で返す。
        paper: summary
          ? toBookletTeam(
              team,
              {
                introduction: summary.introduction,
                workOverview: summary.workOverview,
                techStack: summary.techStack,
                closing: summary.closing,
                extraSections: toExtraSections(summary.extraSections),
              },
              summary.images.map(({ imageData, ...placement }) => ({ data: imageData, ...placement })),
            )
          : null,
        comments: items.filter((c) => c.parentCommentId === null).map((c) => ({ ...c, replies: items.filter((r) => r.parentCommentId === c.id) })),
      };
    });

  return {
    year: team.class.fiscalYear,
    teamName: team.name,
    workTitle: team.work?.title ?? null,
    memberNames: team.members.map((m) => m.user?.name ?? m.name),
    occasions,
  };
}
