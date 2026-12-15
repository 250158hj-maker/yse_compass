import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Badge, PhaseBadge } from "@/components/ui/Badge";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { buttonClassName } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { MaterialLink } from "@/components/ui/MaterialLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { requireSessionUser } from "@/lib/auth/session";
import { CommentError, listPresentationComments } from "@/lib/data/comments";
import { getOccasion } from "@/lib/data/occasions";
import { getOwnTeam } from "@/lib/data/own-team";
import { getPresentationDetail } from "@/lib/data/presentation-detail";
import { listOccasionPresentations } from "@/lib/data/presentation-list";
import { getSummaryImages } from "@/lib/data/summaries";
import { SubmissionError } from "@/lib/data/submissions";
import { getTeam } from "@/lib/data/teams";
import { formatDateTime } from "@/lib/format";
import { parseId } from "@/lib/ids";
import { neighbors } from "@/lib/neighbors";
import { renderSummaryPreview } from "@/lib/pdf/summary-booklet";
import { prisma } from "@/lib/prisma";
import type { AnnouncementPhase } from "@/lib/types";
import { isValidUrl } from "@/lib/url";
import { CommentSection } from "./CommentSection";
import { PresentationLikeButton } from "./LikeButtons";
import { SummaryPaperView } from "./SummaryPaperView";

// 対応: docs/design/04-screen.md SC-12（発表詳細・チーム × 発表会）／docs/requirements.md §3-5。Issue #184（モックの画面を本番仕様にする）。第 1 段階に、第 2 段階（概要の本文）を足した。
// 見た目はモックのまま、データは data 層（getOccasion・getTeam・getPresentationDetail）、ユーザーは requireSessionUser から読む。画面で権限や公開の判定をしない。
// 公開前の資料を聴く生徒に返さない線引きは関数が持つ（forbidden）。拒否されたときは、案内だけを出す。
// 出すもの: 見出し（発表会・チーム名・作品名・クラス・リーダー・メンバー）、提出済みの資料のリンク（初回提出日時。締切後に差し替えがあれば最終更新日時。別タブで開く）、概要（概要集と同じ紙面。画像と、本文が空の自由な欄の見出しも出る。文字だけの表示は「文字で読む」に畳む。初回提出日時）、自チームの生徒には、資料と概要の枠のすぐ上に「資料を編集」「概要を編集」のリンク。
// 含めない（関数がまだ無い、または列が無い）:
//   - 作品の説明：DB に列が無い（H-49 の先行方針）。
//   - 資料の「未提出」の行：関数は、提出済みのリンクだけを返す（04 の SC-12 のとおり）。
// 概要の項目は、H-37 の先行方針（L2）のとおり（getPresentationDetail の戻り値は、H-37 が決着して項目が変わったら変わる）。並びは概要集の節の並び（05 の 5-2-3）。
//   日時は「初回提出」だけ出す（資料の行と同じ基準。「最終更新」を出す条件〔締切後の差し替え〕は、概要については関数が返さない）。
// 前・次のチームへの移動は、listOccasionPresentations の並び（タイムテーブルと同じ発表順）で隣を出す。一覧が返らない人（公開前の生徒）には出さない。
// コメント・返信・編集と削除・いいね（発表とコメント）は、データ層（listPresentationComments）が返す canPost・canReply・canEdit・canDelete・canLike に従って出す。画面で権限の判定をしない。
// モックの 3 状態（閲覧不可・閲覧＋コメント・投稿＋返信）のうち、閲覧不可は案内だけ、あとの 2 つは canReply の有無で分かれる。ラベルは付けない（decisions.md 2026-11-05）。返信の「先生」の印は、データ層が返信者のロールを返さないので出さない。

// 概要の項目を、表示する順に並べる。入力のない項目は出さない。並びは概要集の節の並び（はじめに・作品概要・自由な欄・開発環境・終わりに）。
function summarySections(s: {
  introduction: string | null;
  workOverview: string | null;
  techStack: string | null;
  closing: string | null;
  extraSections: { heading: string; body: string }[];
}): { heading: string; body: string }[] {
  return [
    { heading: "はじめに", body: s.introduction ?? "" },
    { heading: "作品概要", body: s.workOverview ?? "" },
    ...s.extraSections,
    { heading: "開発環境", body: s.techStack ?? "" },
    { heading: "終わりに", body: s.closing ?? "" },
  ]
    // 紙面の画像をよけるための空き（本文の末尾の改行と幅の無い文字）は、文字の表示では出さない。
    .map((x) => ({ ...x, body: x.body.replace(/\n*\u200b[\n\u200b]*$/, "") }))
    .filter((x) => x.body.trim() !== "");
}

export default async function PresentationDetailPage({ params }: { params: Promise<{ announcementId: string; teamId: string }> }) {
  const { announcementId, teamId } = await params;
  const user = await requireSessionUser(`/announcements/${announcementId}/teams/${teamId}`);
  // URL の ID は、形と integer の範囲を確かめてから DB に渡す（範囲外を渡すと Prisma が例外を投げ、500 になる）。
  const occasionId = parseId(announcementId);
  const teamIdNum = parseId(teamId);
  const actor = { userId: user.id, role: user.role };
  const occasion = occasionId !== null ? await getOccasion(prisma, actor, occasionId) : null;
  const team = teamIdNum !== null ? await getTeam(prisma, actor, teamIdNum) : null;
  if (!occasion || !team || teamIdNum === null) notFound();
  const title = `${occasion.kind}発表会`;
  const leader = team.members.find((m) => m.id === team.leaderMemberId);

  const breadcrumbs = (
    <Breadcrumbs
      items={[
        { label: "ホーム", href: "/" },
        { label: "発表会一覧", href: "/announcements" },
        { label: title, href: `/announcements/${occasion.id}` },
        { label: team.name },
      ]}
    />
  );
  const header = (workTitle: string | null, actions?: ReactNode) => (
    <PageHeader
      actions={actions}
      eyebrow={title}
      title={workTitle ? `${team.name}(${workTitle})` : team.name}
      meta={
        <>
          <PhaseBadge phase={occasion.kind as AnnouncementPhase} />
          <Badge tone="slate">{team.class.name}</Badge>
          {leader && <span>リーダー: {leader.name}</span>}
        </>
      }
    />
  );

  // 公開前に聴く生徒が開いたときは、関数が forbidden で拒む。発表会とチームの組み合わせが合わないときは notFound にする。
  let detail;
  try {
    detail = await getPresentationDetail(prisma, actor, teamIdNum, occasion.id);
  } catch (e) {
    if (e instanceof SubmissionError && e.code === "forbidden") {
      return (
        <div className="mx-auto max-w-4xl">
          {breadcrumbs}
          {header(team.work?.title ?? null)}
          <div className="mt-6">
            <InlineNotice tone="info">資料は先生の公開操作後に閲覧できます。</InlineNotice>
          </div>
        </div>
      );
    }
    if (e instanceof SubmissionError && e.code === "occasion_not_found") notFound();
    throw e;
  }

  // 発表を見られることは、上の getPresentationDetail が確かめている。コメントといいねは、同じ線引きで読む。
  // 上の getPresentationDetail は、発表（presentations の行）の有無までは見ない。行が無いとき、また 2 つの呼び出しの間に年度がアーカイブされたときは、occasion_not_found になる。
  // 上の SubmissionError の扱いと揃えて、見つからない画面にする（資料と概要を含めた画面全体をエラーにしない）。
  let comments;
  try {
    comments = await listPresentationComments(prisma, actor, teamIdNum, occasion.id);
  } catch (e) {
    if (e instanceof CommentError && e.code === "occasion_not_found") notFound();
    throw e;
  }

  // 発表順で隣のチーム。先頭と末尾では、無いほうを出さない。
  // 2 つの呼び出しの間に年度がアーカイブされたときは、上のコメントの読み込みと同じく、見つからない画面にする。
  let list;
  try {
    list = await listOccasionPresentations(prisma, actor, occasion.id);
  } catch (e) {
    if (e instanceof SubmissionError && e.code === "occasion_not_found") notFound();
    throw e;
  }
  const teams = list.kind === "list" ? list.presentations : [];
  const { index, prev, next } = neighbors(teams, (p) => p.teamId === teamIdNum);
  // 見た目はチーム名の長さで変わらないようにする。行き先の名前は、マウスを乗せたときと読み上げで分かるようにする。
  // 端では、無いほうの場所を空けて、番号が真ん中から動かないようにする。
  const neighbor = (target: (typeof teams)[number] | null, label: string, spoken: string) => {
    const className = buttonClassName("secondary", "whitespace-nowrap");
    if (!target) return <span className={`invisible ${className}`} aria-hidden>{label}</span>;
    return (
      <Link href={`/announcements/${occasion.id}/teams/${target.teamId}`} className={className} title={target.teamName} aria-label={`${spoken}：${target.teamName}`}>
        {label}
      </Link>
    );
  };

  // 自分のチームの発表かどうか（編集へのリンクを出すか）。
  const own = await getOwnTeam(prisma, actor);
  const isOwnTeam = own.kind === "member" && own.team.id === teamIdNum;

  // 自チームの生徒に、枠のすぐ上（右寄せ）に出す編集へのリンク。
  const editLink = (page: "submit" | "summary", label: string) => (
    <div className="mb-2 text-right">
      <Link href={`/announcements/${occasion.id}/teams/${teamIdNum}/${page}`} className="text-sm text-brand-600 underline underline-offset-4">
        {label}
      </Link>
    </div>
  );

  // 概要の紙面。画像を見られる人の線引きは、getSummaryImages が持つ。組めなかったときは、文字だけの表示にする。
  let paper: string | null = null;
  if (detail.summary) {
    try {
      const images = await getSummaryImages(prisma, actor, teamIdNum, occasion.id);
      const { introduction, workOverview, techStack, closing, extraSections } = detail.summary;
      const pdf = await renderSummaryPreview({
        className: team.class.name,
        teamName: team.name,
        memberNames: detail.members,
        workTitle: detail.workTitle,
        introduction,
        workOverview,
        techStack,
        closing,
        extraSections,
        images: images.map((i) => ({ x: i.x, y: i.y, width: i.width, height: i.height, data: i.imageData })),
      });
      paper = pdf.toString("base64");
    } catch (e) {
      console.error(e);
    }
  }
  const summaryText = detail.summary && (
    <div className="flex flex-col gap-4">
      {summarySections(detail.summary).map((s, i) => (
        <div key={i}>
          <h3 className="text-sm font-medium text-slate-900">{s.heading}</h3>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{s.body}</p>
        </div>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl">
      {breadcrumbs}
      {header(
        detail.workTitle,
        <PresentationLikeButton
          teamId={teamIdNum}
          occasionId={occasion.id}
          liked={comments.presentation.likedByMe}
          count={comments.presentation.likeCount}
          canLike={comments.presentation.canLike}
        />,
      )}
      {detail.members.length > 0 && <p className="mt-3 text-sm text-slate-600">メンバー：{detail.members.join("、")}</p>}

      {(prev || next) && (
        <nav aria-label="前後のチーム" className="mt-4 flex items-center justify-center gap-4">
          {neighbor(prev, "← 前", "前のチーム")}
          <span className="text-sm text-slate-500">
            {index + 1} / {teams.length}
          </span>
          {neighbor(next, "次 →", "次のチーム")}
        </nav>
      )}

      <section className="mt-6">
        <SectionHeading>資料</SectionHeading>
        {isOwnTeam && editLink("submit", "資料を編集")}
        {detail.links.length === 0 ? (
          <EmptyState message="まだ資料が提出されていません。" />
        ) : (
          <div className="flex flex-col gap-2">
            {detail.links.map((l) => (
              <div
                key={l.slotId}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/5"
              >
                <div className="flex flex-col">
                  <span className="font-medium text-slate-900">{l.slotType}</span>
                  <span className="text-xs text-slate-400">
                    初回提出 {formatDateTime(l.firstSubmittedAt.toISOString())}
                    {l.lastUpdatedAt && `・最終更新 ${formatDateTime(l.lastUpdatedAt.toISOString())}`}
                  </span>
                </div>
                {/* 提出のときに https の URL だけを受けている（submissions.ts）が、リンクにする前にもう一度確かめる。 */}
                {isValidUrl(l.url) ? (
                  <MaterialLink href={l.url} className="text-sm text-brand-600 hover:underline">
                    資料を開く →
                  </MaterialLink>
                ) : (
                  <span className="text-xs text-slate-400">リンクを開けません</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {(detail.summary || isOwnTeam) && (
        <section id="summary" className="mt-8 scroll-mt-20">
          <SectionHeading>概要</SectionHeading>
          {isOwnTeam && editLink("summary", "概要を編集")}
          {!detail.summary ? (
            <EmptyState message="まだ概要が提出されていません。" />
          ) : (
          <Card>
            {paper ? (
              <>
                <SummaryPaperView data={paper} label={`${team.name}の概要の紙面`} />
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm text-brand-600">文字で読む</summary>
                  <div className="mt-3">{summaryText}</div>
                </details>
              </>
            ) : (
              summaryText
            )}
            <p className="mt-4 text-xs text-slate-400">初回提出 {formatDateTime(detail.summary.firstSubmittedAt.toISOString())}</p>
          </Card>
          )}
        </section>
      )}

      <CommentSection teamId={teamIdNum} occasionId={occasion.id} data={comments} />
    </div>
  );
}
