import type { BookletActionResult } from "@/lib/actions/summary-booklet";

type BookletFailureCode = Extract<BookletActionResult<unknown>, { ok: false }>["code"];

// 概要集の生成（SC-11）で、失敗の理由を画面の文にする。理由の判定は関数が行う。
const MESSAGES: Record<BookletFailureCode, string> = {
  unauthenticated: "サインインし直してください。",
  forbidden: "この操作は先生のみ行えます。",
  invalid_input: "入力が正しくありません。画面を読み込み直してください。",
  occasion_not_found: "発表会が見つかりません。画面を読み込み直してください。",
  nothing_to_bundle: "概要の提出がありません。",
  skip_not_confirmed: "概要が未提出のチームがあります。下の一覧を確かめて、もう一度生成してください。",
};

export function bookletErrorMessage(code: BookletFailureCode): string {
  return MESSAGES[code];
}
