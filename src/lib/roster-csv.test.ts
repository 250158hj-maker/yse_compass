import { describe, expect, it } from "vitest";
import { decodeRosterBytes, parseRoster } from "./roster-csv";

// 氏名・番号・アドレスは、すべて架空。
describe("parseRoster", () => {
  it("3 列目を氏名、1 列目を学籍番号にして、メールアドレスは返さない", () => {
    expect(parseRoster("000001,a@example.com,山田 太郎\r\n000002,b@example.com,TARO TEST\r\n")).toEqual([
      { id: 0, studentNumber: "000001", name: "山田 太郎" },
      { id: 1, studentNumber: "000002", name: "TARO TEST" },
    ]);
  });

  it("BOM・引用符の欄・空行・氏名の無い行を扱い、連続した空白を 1 つにまとめる", () => {
    const text = '﻿"000001","a@example.com"," 山田　　太郎 "\n\n000002,b@example.com\n000003,c@example.com,"TEST, ""JR"""';
    expect(parseRoster(text).map((r) => r.name)).toEqual(["山田 太郎", 'TEST, "JR"']);
  });
});

describe("parseRoster の読めない入力", () => {
  it("氏名の欄に @ がある行があれば、1 人も返さない", () => {
    expect(parseRoster("000001,a@example.com,山田 太郎\n000002,鈴木 花子,b@example.com\n")).toEqual([]);
  });

  it("列の足りない行と氏名の空の行は、行の番号を返す（すべて空の行は数えない）", () => {
    const roster = parseRoster("000001,a@example.com,山田 太郎\n000002,b@example.com\n\n,,\n000003,c@example.com, \n");
    expect(roster.map((r) => r.name)).toEqual(["山田 太郎"]);
    expect(roster.skippedLines).toEqual([2, 5]);
  });

  it("閉じていない引用符は、読み込み失敗にする", () => {
    expect(() => parseRoster('000001,a@example.com,"山田 太郎\n000002,b@example.com,TARO TEST\n')).toThrow();
  });
});

describe("decodeRosterBytes", () => {
  it("UTF-8 でなければ Shift_JIS として読む", () => {
    // 「山田」の Shift_JIS
    expect(decodeRosterBytes(new Uint8Array([0x8e, 0x52, 0x93, 0x63]).buffer)).toBe("山田");
    expect(decodeRosterBytes(new TextEncoder().encode("山田").buffer)).toBe("山田");
  });
});
