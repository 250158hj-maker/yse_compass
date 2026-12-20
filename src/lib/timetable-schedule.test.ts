import { describe, expect, it } from "vitest";
import { computeDaySchedule, isTimeOfDay } from "@/lib/timetable-schedule";

// 計算の例は、Issue #493 の例（開始 9:15・持ち時間 15 分・4 番目と 8 番目のあとに 10 分・11 チーム）。
const example = { startTime: "09:15", teamDurationMin: 15, breaks: [{ afterPosition: 4, durationMin: 10 }, { afterPosition: 8, durationMin: 10 }] };

describe("computeDaySchedule（decisions.md 2026-12-20 ④）", () => {
  it("進行表 1 枚分の時刻が、Issue の例と一致する", () => {
    const result = computeDaySchedule(example, 11);
    if (result.status !== "set") throw new Error("set のはず");
    expect(result.teams.map((t) => t.startTime)).toEqual(["09:15", "09:30", "09:45", "10:00", "10:25", "10:40", "10:55", "11:10", "11:35", "11:50", "12:05"]);
    expect(result.teams[3].endTime).toBe("10:15");
    expect(result.breaks).toEqual([
      { afterPosition: 4, startTime: "10:15", endTime: "10:25" },
      { afterPosition: 8, startTime: "11:25", endTime: "11:35" },
    ]);
    expect(result.endTime).toBe("12:20");
  });

  it("開始時刻か持ち時間が未設定なら、時刻を出さない", () => {
    expect(computeDaySchedule({ ...example, startTime: null }, 11)).toEqual({ status: "unset" });
    expect(computeDaySchedule({ ...example, teamDurationMin: null }, 11)).toEqual({ status: "unset" });
  });

  it("休憩が無ければ、持ち時間だけで並ぶ", () => {
    const result = computeDaySchedule({ startTime: "13:00", teamDurationMin: 10, breaks: [] }, 3);
    expect(result).toEqual({
      status: "set",
      teams: [
        { startTime: "13:00", endTime: "13:10" },
        { startTime: "13:10", endTime: "13:20" },
        { startTime: "13:20", endTime: "13:30" },
      ],
      breaks: [],
      endTime: "13:30",
    });
  });

  it("最後の発表のあとの休憩と、発表の数より先の位置の休憩は、出さず、何も遅らせない", () => {
    const result = computeDaySchedule({ startTime: "09:00", teamDurationMin: 10, breaks: [{ afterPosition: 2, durationMin: 5 }, { afterPosition: 3, durationMin: 30 }, { afterPosition: 9, durationMin: 30 }] }, 3);
    if (result.status !== "set") throw new Error("set のはず");
    expect(result.breaks).toEqual([{ afterPosition: 2, startTime: "09:20", endTime: "09:25" }]);
    expect(result.endTime).toBe("09:35");
  });

  it("発表が 0 件なら、開始時刻だけで、終わりも開始時刻", () => {
    expect(computeDaySchedule({ startTime: "09:00", teamDurationMin: 15, breaks: [{ afterPosition: 1, durationMin: 10 }] }, 0)).toEqual({ status: "set", teams: [], breaks: [], endTime: "09:00" });
  });

  it("24 時を超えたときは、時を 24 以上で返す", () => {
    const result = computeDaySchedule({ startTime: "23:50", teamDurationMin: 15, breaks: [] }, 2);
    if (result.status !== "set") throw new Error("set のはず");
    expect(result.teams[1]).toEqual({ startTime: "24:05", endTime: "24:20" });
  });
});

describe("isTimeOfDay", () => {
  it("00:00〜23:59 の \"HH:MM\" だけを通す", () => {
    for (const ok of ["00:00", "09:15", "23:59"]) expect(isTimeOfDay(ok)).toBe(true);
    for (const bad of ["24:00", "9:15", "09:60", "09:15:00", "", null, 915]) expect(isTimeOfDay(bad)).toBe(false);
  });
});
