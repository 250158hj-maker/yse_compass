// タイムテーブルの時刻の計算（decisions.md 2026-12-20 の発表会の日とタイムテーブルの時刻の行 ③④）。DB も React も使わない純粋な関数で、
// SC-07・SC-08 の画面と、タイムテーブルの PDF（#402）が同じ結果を使う。
// 入力は、日ごとの設定（最初の発表の開始時刻・1 チームの持ち時間・休憩）と、その日の発表の数だけ。
// 計算した時刻は保存しない。発表順・日・設定が変われば、そのたびに計算し直す。
// 時刻は日本時間の "HH:MM"。日付は持たない（日をまたぐ設定は、保存のときに断る前提：data 層）。24 時を超えたときは "24:05" のように、時を 24 以上で返す。

// 設定できる値の範囲。決定の行は「実装の PR で決める」としている。いまの値は仮置きで、持ち時間はモックの範囲に合わせた（#494 で確認中）。
export const MIN_TEAM_DURATION_MIN = 1;
export const MAX_TEAM_DURATION_MIN = 180;
export const MIN_BREAK_DURATION_MIN = 1;
export const MAX_BREAK_DURATION_MIN = 120;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isTimeOfDay(value: unknown): value is string {
  return typeof value === "string" && TIME_PATTERN.test(value);
}

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function toTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// 日の設定。未設定は null。
export type DayScheduleInput = {
  startTime: string | null;
  teamDurationMin: number | null;
  // その日の何番目の発表のあとに、何分。「何番目」は並べたときの位置で、発表順の数字ではない。
  breaks: { afterPosition: number; durationMin: number }[];
};

export type DaySchedule =
  // 開始時刻か持ち時間が未設定。時刻は出さない（発表順だけを出す）。
  | { status: "unset" }
  | {
      status: "set";
      // 1 番目から並べたときの位置の順。
      teams: { startTime: string; endTime: string }[];
      breaks: { afterPosition: number; startTime: string; endTime: string }[];
      // その日の最後の発表の終わり。
      endTime: string;
    };

// 次の発表の始まり = 前の発表の始まり + 持ち時間 + 間にある休憩の長さ。
// 発表が 0 件の日の endTime は、開始時刻と同じ（何も始まらないので、終わりも始まりと同じ）。
// 最後の発表のあとの休憩（afterPosition が発表の数以上）は、何も遅らせないので、breaks に出さない。発表の数より先の位置の休憩も同じ。
export function computeDaySchedule(input: DayScheduleInput, teamCount: number): DaySchedule {
  if (input.startTime === null || input.teamDurationMin === null) return { status: "unset" };
  const duration = input.teamDurationMin;
  const breakAfter = new Map(input.breaks.map((b) => [b.afterPosition, b.durationMin]));

  let cursor = toMinutes(input.startTime);
  let endTime = toTime(cursor);
  const teams: { startTime: string; endTime: string }[] = [];
  const breaks: { afterPosition: number; startTime: string; endTime: string }[] = [];
  for (let position = 1; position <= teamCount; position++) {
    const start = cursor;
    cursor += duration;
    endTime = toTime(cursor);
    teams.push({ startTime: toTime(start), endTime });
    const breakMin = breakAfter.get(position);
    if (breakMin !== undefined && position < teamCount) {
      breaks.push({ afterPosition: position, startTime: toTime(cursor), endTime: toTime(cursor + breakMin) });
      cursor += breakMin;
    }
  }
  return { status: "set", teams, breaks, endTime };
}
