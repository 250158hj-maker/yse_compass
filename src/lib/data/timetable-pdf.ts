import type { PrismaClient } from "@/generated/prisma/client";
import { getTimetable, TimetableError } from "@/lib/data/timetable";
import type { Actor } from "@/lib/data/years";
import { isId } from "@/lib/ids";
import { renderTimetable, type TimetablePdfDay, type TimetablePdfItem } from "@/lib/pdf/timetable";

// 対応: docs/decisions.md 2026-12-18 のタイムテーブルの PDF の行・2026-12-20 の発表会の日とタイムテーブルの時刻の行・Issue #402。
// 先生だけ（認可の一次防衛線はここに置く）。アーカイブ済みの年度でも作れる（getTimetable と同じ）。
// 並びと時刻は getTimetable の結果をそのまま使う（画面と同じ並び・同じ計算：発表順の昇順で未設定は最後、時刻は日ごとの設定から）。ここで足すのは、作品名とメンバーの氏名だけ。
// 氏名は概要集と同じ規則（結びついた利用者がいればそのフルネーム、いなければメンバー行の名前。summaries.ts の toBookletTeam）。
// 生成のたびに作って返し、保存も、生成日時の記録もしない。
// 発表が 0 件でも、日は 1 つ以上あるので、見出しだけの PDF になる（断る理由を増やさない）。
// 日の無い発表（発表順が未設定で、日も決まっていない発表）は、日が 1 つだけなら、その日の最後に並べる。日が 2 つ以上なら、日付の無い節として最後に置く。

type Db = Parameters<typeof getTimetable>[0] & Pick<PrismaClient, "team" | "eventOccasion">;

// 日付が空の日を持つ発表会（日が 1 つ）では日付の見出しを出さない。DB の date は UTC の 0 時として読まれる。
const toDate = (d: Date | null) => (d ? { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() } : null);

export async function generateTimetablePdf(db: Db, actor: Actor, occasionId: number) {
  if (actor.role !== "teacher") throw new TimetableError("forbidden");
  if (!isId(occasionId)) throw new TimetableError("invalid_input");
  const timetable = await getTimetable(db, actor, occasionId);
  const occasion = await db.eventOccasion.findUniqueOrThrow({ where: { id: occasionId }, select: { kind: true, fiscalYear: { select: { year: true } } } });

  const teams = await db.team.findMany({
    where: { id: { in: timetable.rows.map((r) => r.teamId) } },
    select: { id: true, work: { select: { title: true } }, members: { orderBy: { id: "asc" }, select: { name: true, user: { select: { name: true } } } } },
  });
  const teamById = new Map(teams.map((t) => [t.id, t]));

  // 日ごとの位置（発表順の付いた発表を並べた何番目か）と、その日の休憩の差し込み位置。休憩は、その日の「何番目のあと」の位置の前に入る。
  const itemOf = (row: (typeof timetable.rows)[number], position: number | null): TimetablePdfItem => {
    const team = teamById.get(row.teamId)!;
    return {
      kind: "team",
      position,
      teamName: row.teamName,
      workTitle: team.work?.title ?? null,
      memberNames: team.members.map((m) => m.user?.name ?? m.name),
      startTime: row.startTime,
      endTime: row.endTime,
    };
  };

  let position = 0;
  const days: TimetablePdfDay[] = timetable.days.map((day) => {
    const rows = timetable.rows.filter((r) => r.dayId === day.id);
    const items: TimetablePdfItem[] = [];
    let inDay = 0;
    for (const row of rows) {
      const ordered = row.displayOrder !== null;
      if (ordered) {
        inDay++;
        position++;
      }
      items.push(itemOf(row, ordered ? position : null));
      const scheduled = ordered ? day.scheduledBreaks?.find((b) => b.afterPosition === inDay) : undefined;
      if (scheduled) items.push({ kind: "break", startTime: scheduled.startTime, endTime: scheduled.endTime });
    }
    return { date: toDate(day.eventDate), label: null, items };
  });

  const noDay = timetable.rows.filter((r) => r.dayId === null);
  if (noDay.length > 0) {
    const items = noDay.map((r) => itemOf(r, null));
    if (days.length === 1) days[0].items.push(...items);
    else days.push({ date: null, label: "日は未定", items });
  }

  const { pdf, pageCount } = await renderTimetable(days, { fiscalYear: occasion.fiscalYear.year, occasionName: `${occasion.kind}発表会` });
  // 名前は H-50 の仮置き（概要集の <年度>_<発表会名>_概要集.pdf に倣う。生成の日時を入れない）。
  return { pdf, pageCount, fileName: `${occasion.fiscalYear.year}_${occasion.kind}発表会_タイムテーブル.pdf` };
}
