import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { isId } from "@/lib/ids";
import type { Actor } from "@/lib/data/years";
import { computeDaySchedule, isTimeOfDay, MAX_BREAK_DURATION_MIN, MAX_TEAM_DURATION_MIN, MIN_BREAK_DURATION_MIN, MIN_TEAM_DURATION_MIN } from "@/lib/timetable-schedule";

// 対応: docs/decisions.md 2026-12-20 の発表会の日とタイムテーブルの時刻の行（① 日・③ 日ごとの設定）・design/06-data.md の event_days・event_day_breaks。
// 開催日は日が持つ。日の追加・日付の変更・削除と、日ごとの設定の保存は、先生だけ。認可の一次防衛線はここに置く（画面や Server Action が先に弾いても、ここでも必ず確かめる）。
// 年度のアーカイブ済みかどうかでは塞がない（日程の編集と同じ扱い：decisions.md 2026-10-23・H-62 の決着）。
// 同じ発表会の日の変更は、発表会の行を FOR UPDATE でロックしたトランザクションの中で行う（同時の追加・日付の変更・発表順の保存で、検査から更新までの間に状態が変わらないように。timetable.ts と同じ）。
// 発表の入っている日・最後の 1 つの日は消せない。日が 2 つ以上のときは、どの日にも日付を入れ、同じ日付は置かない。早い日の発表は、遅い日の発表より前の順にする（timetable.ts の setDisplayOrders と同じ検査）。

// 発表会の開催日（日）を読むときの選び方。日付の早い順に並べ、日付が空の日は最後に置く（日が 1 つなら日付は空でもよい。2 つ以上なら、どの日にも日付がある：同行 ①）。
export const EVENT_DAYS_SELECT = {
  orderBy: [{ eventDate: { sort: "asc", nulls: "last" } }, { id: "asc" }],
  select: { id: true, eventDate: true },
} satisfies Prisma.EventOccasion$eventDaysArgs;

type Db = Pick<PrismaClient, "eventOccasion" | "eventDay" | "eventDayBreak" | "presentation" | "$queryRaw"> & Partial<Pick<PrismaClient, "$transaction">>;

export type EventDayErrorCode =
  | "forbidden"
  | "invalid_input"
  | "occasion_not_found"
  | "day_not_found"
  | "date_required"
  | "duplicate_date"
  | "day_has_presentations"
  | "schedule_past_midnight"
  | "last_day"
  | "day_order_conflict";

export class EventDayError extends Error {
  constructor(readonly code: EventDayErrorCode) {
    super(code);
    this.name = "EventDayError";
  }
}

function assertTeacher(actor: Actor) {
  if (actor.role !== "teacher") throw new EventDayError("forbidden");
}

function inTransaction<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  return db.$transaction ? db.$transaction((tx) => fn(tx)) : fn(db);
}

async function lockOccasion(tx: Db, occasionId: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM event_occasions WHERE id = ${occasionId} FOR UPDATE`;
  if (rows.length === 0) throw new EventDayError("occasion_not_found");
}

// 開催日は日付だけを持つ（タイムゾーンを持たない）ので、"YYYY-MM-DD" の文字列で受け、UTC の 0 時の Date にする。形が違う・実在しない日付は null。
// 年は西暦 4 桁で 1000 以上（年度と同じ。0000 年は PostgreSQL が拒む）。2026-02-30 のような日付は、Date が繰り上げるので、書き戻して一致を確かめる。
export function parseDateOnly(value: unknown): Date | null {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

// 早い日の発表は、遅い日の発表より前の順にする（decisions.md 2026-12-20 ②）。発表順に並べて、日付が前より遅れていく（同じ日は続けてよい）かを確かめる。
// 日付が空の日は、日が 1 つのときだけ（比べる相手が無い）なので、比べない。
export function isDayOrderValid(dayDates: Map<number, Date | null>, placed: { displayOrder: number; dayId: number }[]): boolean {
  let previous: number | null = null;
  for (const p of placed.toSorted((a, b) => a.displayOrder - b.displayOrder)) {
    const date = dayDates.get(p.dayId) ?? null;
    if (date === null) continue;
    if (previous !== null && date.getTime() < previous) return false;
    previous = date.getTime();
  }
  return true;
}

// 発表順が設定されていて、日に入っている発表。日の順の検査に使う。
async function placedPresentations(tx: Db, occasionId: number) {
  const rows = await tx.presentation.findMany({ where: { eventOccasionId: occasionId, displayOrder: { not: null }, dayId: { not: null } }, select: { displayOrder: true, dayId: true } });
  return rows.map((r) => ({ displayOrder: r.displayOrder!, dayId: r.dayId! }));
}

// 日を足す。足すと日が 2 つ以上になるので、日付は必須で、いまある日にも日付が要る（日付の空の日があるときは、先にそちらへ日付を入れる）。
export async function addEventDay(db: Db, actor: Actor, occasionId: number, input: { eventDate: string }) {
  assertTeacher(actor);
  if (!isId(occasionId) || typeof input !== "object" || input === null) throw new EventDayError("invalid_input");
  const date = parseDateOnly(input.eventDate);
  if (date === null) throw new EventDayError("invalid_input");

  return inTransaction(db, async (tx) => {
    await lockOccasion(tx, occasionId);
    const days = await tx.eventDay.findMany({ where: { eventOccasionId: occasionId }, select: { eventDate: true } });
    if (days.some((d) => d.eventDate === null)) throw new EventDayError("date_required");
    if (days.some((d) => d.eventDate!.getTime() === date.getTime())) throw new EventDayError("duplicate_date");
    return tx.eventDay.create({ data: { eventOccasionId: occasionId, eventDate: date }, select: { id: true, eventOccasionId: true, eventDate: true } });
  });
}

// 日付を変える。日が 1 つのときだけ、null（未設定）に戻せる。変えた結果、早い日の発表が遅い日の発表より後ろになるときは断る（day_order_conflict）。
export async function updateEventDay(db: Db, actor: Actor, dayId: number, input: { eventDate: string | null }) {
  assertTeacher(actor);
  if (!isId(dayId) || typeof input !== "object" || input === null) throw new EventDayError("invalid_input");
  const date = input.eventDate === null ? null : parseDateOnly(input.eventDate);
  if (input.eventDate !== null && date === null) throw new EventDayError("invalid_input");

  return inTransaction(db, async (tx) => {
    const found = await tx.eventDay.findUnique({ where: { id: dayId }, select: { eventOccasionId: true } });
    if (!found) throw new EventDayError("day_not_found");
    const occasionId = found.eventOccasionId;
    await lockOccasion(tx, occasionId);

    const days = await tx.eventDay.findMany({ where: { eventOccasionId: occasionId }, select: { id: true, eventDate: true } });
    if (!days.some((d) => d.id === dayId)) throw new EventDayError("day_not_found");
    if (days.length >= 2 && date === null) throw new EventDayError("date_required");
    if (date !== null && days.some((d) => d.id !== dayId && d.eventDate?.getTime() === date.getTime())) throw new EventDayError("duplicate_date");

    const dayDates = new Map(days.map((d) => [d.id, d.id === dayId ? date : d.eventDate]));
    if (!isDayOrderValid(dayDates, await placedPresentations(tx, occasionId))) throw new EventDayError("day_order_conflict");
    return tx.eventDay.update({ where: { id: dayId }, data: { eventDate: date }, select: { id: true, eventOccasionId: true, eventDate: true } });
  });
}

// 日を消す。発表が入っている日（発表順は未設定で、日だけ決まっている発表を含む）と、最後の 1 つの日は消せない。日の休憩は、日と一緒に消える。
export async function deleteEventDay(db: Db, actor: Actor, dayId: number) {
  assertTeacher(actor);
  if (!isId(dayId)) throw new EventDayError("invalid_input");

  return inTransaction(db, async (tx) => {
    const found = await tx.eventDay.findUnique({ where: { id: dayId }, select: { eventOccasionId: true } });
    if (!found) throw new EventDayError("day_not_found");
    await lockOccasion(tx, found.eventOccasionId);

    if ((await tx.eventDay.count({ where: { id: dayId } })) === 0) throw new EventDayError("day_not_found");
    if ((await tx.eventDay.count({ where: { eventOccasionId: found.eventOccasionId } })) <= 1) throw new EventDayError("last_day");
    if ((await tx.presentation.count({ where: { dayId } })) > 0) throw new EventDayError("day_has_presentations");
    await tx.eventDay.delete({ where: { id: dayId } });
    return { id: dayId };
  });
}

export type DayScheduleSettings = {
  // 最初の発表の開始時刻。日本時間の "HH:MM"。null で未設定。
  startTime: string | null;
  // 1 チームの持ち時間（分）。その日の全チームで同じ。null で未設定。
  teamDurationMin: number | null;
  // その日の何番目の発表のあとに、何分。0 個以上。「何番目」は並べたときの位置で、発表順の数字ではない。
  breaks: { afterPosition: number; durationMin: number }[];
};

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isValidSettings(s: unknown): s is DayScheduleSettings {
  if (typeof s !== "object" || s === null) return false;
  const v = s as Record<string, unknown>;
  if (v.startTime !== null && !isTimeOfDay(v.startTime)) return false;
  if (v.teamDurationMin !== null && !isIntInRange(v.teamDurationMin, MIN_TEAM_DURATION_MIN, MAX_TEAM_DURATION_MIN)) return false;
  if (!Array.isArray(v.breaks)) return false;
  const positions = new Set<number>();
  for (const b of v.breaks) {
    if (typeof b !== "object" || b === null) return false;
    const { afterPosition, durationMin } = b as Record<string, unknown>;
    if (!isIntInRange(afterPosition, 1, Number.MAX_SAFE_INTEGER) || !isIntInRange(durationMin, MIN_BREAK_DURATION_MIN, MAX_BREAK_DURATION_MIN)) return false;
    if (positions.has(afterPosition)) return false;
    positions.add(afterPosition);
  }
  return true;
}

// 日ごとの設定（開始時刻・持ち時間・休憩）を保存する。休憩は、渡したもので入れ替える。「発表中」のあいだも保存できる（decisions.md 2026-10-26・H-48 ④：時刻の設定は使える）。
export async function setDaySchedule(db: Db, actor: Actor, dayId: number, settings: DayScheduleSettings) {
  assertTeacher(actor);
  if (!isId(dayId) || !isValidSettings(settings)) throw new EventDayError("invalid_input");

  return inTransaction(db, async (tx) => {
    const found = await tx.eventDay.findUnique({ where: { id: dayId }, select: { eventOccasionId: true } });
    if (!found) throw new EventDayError("day_not_found");
    await lockOccasion(tx, found.eventOccasionId);

    if ((await tx.eventDay.count({ where: { id: dayId } })) === 0) throw new EventDayError("day_not_found");
    // 24:00 を超える設定は、保存のときだけ断る（水戸の答え：#494）。そのあとで、発表順を付けて超えても、発表順の保存は断らず、時刻の計算は 24:10 のように続ける。
    // 当日の入れ替えが、時刻の設定のせいで止まらないようにするため。「何チーム」は、発表順の付いた発表だけを数える（computeDaySchedule の teamCount と同じ）。
    const teamCount = await tx.presentation.count({ where: { dayId, displayOrder: { not: null } } });
    const schedule = computeDaySchedule(settings, teamCount);
    if (schedule.status === "set") {
      const [h, m] = schedule.endTime.split(":").map(Number);
      if (h * 60 + m > 24 * 60) throw new EventDayError("schedule_past_midnight");
    }
    // 時刻だけの列（time）は、Prisma では 1970-01-01 の UTC の Date で扱う。
    await tx.eventDay.update({
      where: { id: dayId },
      data: { startTime: settings.startTime === null ? null : new Date(`1970-01-01T${settings.startTime}:00Z`), teamDurationMin: settings.teamDurationMin },
    });
    await tx.eventDayBreak.deleteMany({ where: { eventDayId: dayId } });
    if (settings.breaks.length > 0) {
      await tx.eventDayBreak.createMany({ data: settings.breaks.map((b) => ({ eventDayId: dayId, afterPosition: b.afterPosition, durationMin: b.durationMin })) });
    }
    return { id: dayId };
  });
}
