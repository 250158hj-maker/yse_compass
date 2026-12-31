import type { PrismaClient } from "@/generated/prisma/client";
import { isId } from "@/lib/ids";
import { SUMMARY_SLOT_TYPE } from "@/lib/data/slots";
import { isMemberOf, isReplacedAfterDeadline, SubmissionError } from "@/lib/data/submissions";
import { toExtraSections } from "@/lib/data/summaries";
import type { Actor } from "@/lib/data/years";

// 対応: docs/requirements.md §3-5（発表資料閲覧）・design/04-screen.md SC-12（チーム × 発表会）。
// 公開前の発表会の資料（概要を含む）は、先生と自チームの生徒にだけ返し、聴く生徒には返さない（decisions.md 2026-10-20 の H-45 の行の①）。
// 先生は全年度を読める。生徒は未アーカイブの年度だけで、外れたときは「無い」と同じ occasion_not_found にする（open-questions.md H-60 の先行方針。決着したら変わるのはここだけ）。
// 公開か否かは event_occasions.is_published で判定する（列は足さない）。聴く生徒に返さないときは forbidden（正典に返し方の定めは無い）。
// 概要は、getOwnSummary と同じ項目（はじめに・作品概要・使用技術・終わりに・自由な欄と、初回・最終の提出日時）を返す（Issue #184・SC-12 の依頼）。公開前に聴く生徒へ返さない線引き（forbidden）は、本文も同じ関数の中なので同じ。作品の説明は出さない（H-49 の先行方針）。
// 概要の本文の項目（introduction・workOverview・closing・extraSections）は、06 の確定の範囲の外の列で、H-37 の先行方針（L2）で足したもの。H-37 が決着して項目が変わったら、この戻り値も変わる（getOwnSummary と同時に直す）。
// エラーは submissions.ts の SubmissionError を使う（この層で出すのは forbidden・invalid_input・occasion_not_found）。

type Db = Pick<PrismaClient, "eventOccasion" | "team" | "teamMember" | "summary" | "submission">;

// SC-12: そのチームの、ある発表会の発表詳細。資料のリンクは、提出済みのものだけを返す（概要の行は出さない）。
export async function getPresentationDetail(db: Db, actor: Actor, teamId: number, occasionId: number) {
  if (actor.role !== "teacher" && actor.role !== "student") throw new SubmissionError("forbidden");
  if (!isId(teamId) || !isId(occasionId)) throw new SubmissionError("invalid_input");

  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { id: true, name: true, class: { select: { fiscalYearId: true } }, work: { select: { title: true } }, members: { orderBy: { id: "asc" }, select: { name: true, user: { select: { name: true } } } } },
  });
  const occasion = await db.eventOccasion.findUnique({ where: { id: occasionId }, select: { fiscalYearId: true, isPublished: true, fiscalYear: { select: { isArchived: true } } } });
  // 発表会やチームが無い、または年度が違う組み合わせは、無いのと同じ結果にする。
  if (!team || !occasion || occasion.fiscalYearId !== team.class.fiscalYearId) throw new SubmissionError("occasion_not_found");
  // 生徒はアーカイブ済みの年度を読めない。公開許可のない作品の内容が、ID の差し替えで取れてしまうため（H-60 の先行方針と同じ線引き。getOccasion と同じ）。
  if (actor.role === "student" && occasion.fiscalYear.isArchived) throw new SubmissionError("occasion_not_found");
  if (!occasion.isPublished && actor.role === "student" && !(await isMemberOf(db, actor, teamId))) throw new SubmissionError("forbidden");

  const submissions = await db.submission.findMany({
    where: { teamId, materialSlot: { eventOccasionId: occasionId, NOT: { slotType: SUMMARY_SLOT_TYPE } } },
    orderBy: { materialSlotId: "asc" },
    select: { url: true, firstSubmittedAt: true, lastSubmittedAt: true, materialSlot: { select: { id: true, slotType: true, deadline: true } } },
  });
  const summary = await db.summary.findUnique({
    where: { teamId_eventOccasionId: { teamId, eventOccasionId: occasionId } },
    select: { introduction: true, workOverview: true, techStack: true, closing: true, extraSections: true, firstSubmittedAt: true, lastSubmittedAt: true },
  });

  return {
    team: { id: team.id, name: team.name },
    workTitle: team.work?.title ?? null,
    members: team.members.map((m) => m.user?.name ?? m.name),
    links: submissions.map((x) => ({
      slotId: x.materialSlot.id,
      slotType: x.materialSlot.slotType,
      url: x.url,
      firstSubmittedAt: x.firstSubmittedAt,
      // 締切後に差し替えがあったときだけ最終更新日時を添える（§3-5）。
      lastUpdatedAt: isReplacedAfterDeadline(x.firstSubmittedAt, x.lastSubmittedAt, x.materialSlot.deadline) ? x.lastSubmittedAt : null,
    })),
    summary: summary && { ...summary, extraSections: toExtraSections(summary.extraSections) },
  };
}
