import { auth } from "@/auth";
import { renderPaper } from "@/app/(real)/announcements/[announcementId]/teams/[teamId]/paper-cache";
import { parseId } from "@/lib/ids";
import { prisma } from "@/lib/prisma";
import { getPresentationDetail } from "@/lib/data/presentation-detail";
import { SubmissionError, type SubmissionErrorCode } from "@/lib/data/submissions";
import { getSummaryImages } from "@/lib/data/summaries";
import { getTeam } from "@/lib/data/teams";

// 対応: docs/design/04-screen.md SC-12 の概要の紙面・Issue #513（発表詳細に PDF を埋め込むと応答が大きいので、別の URL から取れるようにする）。
// 見られる人は発表詳細と同じ。線引きの本体は getPresentationDetail と getSummaryImages にある（一次防衛線）。ここは HTTP の応答に直すだけの薄い層。
// 紙面の中身も、発表詳細の画面と同じ組み方にする。画面はまだこの URL を使っていない（画面側の切り替えは別に決める）。

const STATUS: Partial<Record<SubmissionErrorCode, number>> = {
  forbidden: 403,
  invalid_input: 400,
  occasion_not_found: 404,
};

export async function GET(_request: Request, { params }: { params: Promise<{ occasionId: string; teamId: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ code: "unauthenticated" }, { status: 401 });
  const actor = { userId: session.user.id, role: session.user.role };

  const p = await params;
  const occasionId = parseId(p.occasionId) ?? 0;
  const teamId = parseId(p.teamId) ?? 0;
  try {
    const detail = await getPresentationDetail(prisma, actor, teamId, occasionId);
    const team = await getTeam(prisma, actor, teamId);
    if (!team || !detail.summary) return Response.json({ code: "summary_not_found" }, { status: 404 });
    const images = await getSummaryImages(prisma, actor, teamId, occasionId);
    const { introduction, workOverview, techStack, closing, extraSections } = detail.summary;
    const pdf = await renderPaper({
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
    // 見られる人は公開の状態で変わるので、キャッシュさせない。
    return new Response(Buffer.from(pdf, "base64"), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="summary.pdf"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof SubmissionError) return Response.json({ code: e.code }, { status: STATUS[e.code] ?? 400 });
    throw e;
  }
}
