import { notFound } from "next/navigation";
import { PhaseBadge } from "@/components/ui/Badge";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { PageHeader } from "@/components/ui/PageHeader";
import { requireSessionUser } from "@/lib/auth/session";
import { getOccasion } from "@/lib/data/occasions";
import { BookletError, getSummaryBookletPlan } from "@/lib/data/summary-booklet";
import { parseId } from "@/lib/ids";
import { prisma } from "@/lib/prisma";
import type { AnnouncementPhase } from "@/lib/types";
import { BookletGenerator } from "./BookletGenerator";

// 対応: docs/design/04-screen.md SC-11（概要集生成・T）／docs/requirements.md §3-3。
// データは data 層（getOccasion・getSummaryBookletPlan）、生成は Server Action（generateSummaryBookletAction）。画面で権限や、入るチーム・並びの判定をしない。
// 生成の前に「この順で束ねます」の一覧、生成のあとに結果の欄（ファイル名・ページ数・入ったチーム・スキップしたチーム）を出す。結果の欄と PDF は同じ 1 回の生成から。
// 含めない: 画面の中のプレビュー（decisions.md 2026-10-26・H-51 (a)）、生成の日時と「生成済み」の表示（H-7・H-8）、「発表順が確定していない」の警告（H-47 ③）、次の工程への案内（H-47）。
// 先生だけの画面。権限は画面で判定せず、一覧の読み込みが forbidden を返した人には、案内だけを出す。
export default async function SummaryBookletPage({ params }: { params: Promise<{ announcementId: string }> }) {
  const { announcementId } = await params;
  const user = await requireSessionUser(`/announcements/${announcementId}/summary-booklet`);
  // URL の ID は、形と integer の範囲を確かめてから DB に渡す（範囲外を渡すと Prisma が例外を投げ、500 になる）。
  const id = parseId(announcementId);
  const actor = { userId: user.id, role: user.role };
  const occasion = id !== null ? await getOccasion(prisma, actor, id) : null;
  if (!occasion) notFound();
  const title = `${occasion.kind}発表会`;

  let plan = null;
  try {
    plan = await getSummaryBookletPlan(prisma, actor, occasion.id);
  } catch (e) {
    if (!(e instanceof BookletError)) throw e;
    if (e.code === "occasion_not_found") notFound();
    // forbidden は plan を null のままにして、下の案内を出す。
    if (e.code !== "forbidden") throw e;
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Breadcrumbs
        items={[
          { label: "ホーム", href: "/" },
          { label: "発表会一覧", href: "/announcements" },
          { label: title, href: `/announcements/${occasion.id}` },
          { label: "概要集生成" },
        ]}
      />
      <PageHeader eyebrow={title} title="概要集生成" meta={<PhaseBadge phase={occasion.kind as AnnouncementPhase} />} />

      {plan ? (
        <BookletGenerator occasionId={occasion.id} plan={plan} />
      ) : (
        <div className="mt-6">
          <InlineNotice tone="warning">この画面は先生のみ使えます。</InlineNotice>
        </div>
      )}
    </div>
  );
}
