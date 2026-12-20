import { auth } from "@/auth";
import { parseId } from "@/lib/ids";
import { prisma } from "@/lib/prisma";
import { TimetableError } from "@/lib/data/timetable";
import { generateTimetablePdf } from "@/lib/data/timetable-pdf";

// 対応: docs/decisions.md 2026-12-18 のタイムテーブルの PDF の行・Issue #402。規則と認可の本体は lib/data/timetable-pdf.ts にある（一次防衛線）。
// ここは、サインイン済みのロールを取り出して渡し、結果を HTTP の応答に直すだけの薄い層（概要集の api/summary-booklet と同じ形）。Server Action は作らない（Issue #402）。
// PDF は 1 回の生成ごとに作って返し、保存しない。GET だが、毎回作り直すのでキャッシュさせない。
//   ?download=1    ダウンロードにする（無ければ別タブで開く形）。
// ファイル名は H-50 の仮置き（<年度>_<発表会名>_タイムテーブル.pdf）。日本語は filename*=UTF-8''（RFC 5987）で渡す。

const STATUS: Record<string, number> = {
  forbidden: 403,
  invalid_input: 400,
  occasion_not_found: 404,
};

export async function GET(request: Request, { params }: { params: Promise<{ occasionId: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ code: "unauthenticated" }, { status: 401 });

  const { occasionId } = await params;
  const query = new URL(request.url).searchParams;
  try {
    const { pdf, fileName } = await generateTimetablePdf(prisma, { userId: session.user.id, role: session.user.role }, parseId(occasionId) ?? 0);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${query.get("download") === "1" ? "attachment" : "inline"}; filename="timetable.pdf"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof TimetableError) return Response.json({ code: e.code }, { status: STATUS[e.code] ?? 400 });
    throw e;
  }
}
