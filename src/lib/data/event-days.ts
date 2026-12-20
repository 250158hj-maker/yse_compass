import type { Prisma } from "@/generated/prisma/client";

// 発表会の開催日（日）を読むときの選び方。開催日は日が持つ（decisions.md 2026-12-20 の発表会の日とタイムテーブルの時刻の行・design/06-data.md の event_days）。
// 日付の早い順に並べ、日付が空の日は最後に置く（日が 1 つなら日付は空でもよい。2 つ以上なら、どの日にも日付がある：同行 ①）。
export const EVENT_DAYS_SELECT = {
  orderBy: [{ eventDate: { sort: "asc", nulls: "last" } }, { id: "asc" }],
  select: { id: true, eventDate: true },
} satisfies Prisma.EventOccasion$eventDaysArgs;
