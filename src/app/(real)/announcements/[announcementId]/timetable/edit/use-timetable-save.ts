"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setDisplayOrdersAction, type TimetableActionResult } from "@/lib/actions/timetable";
import type { DisplayOrderUpdate } from "@/lib/data/timetable";
import { timetableErrorMessage } from "@/lib/timetable-messages";
import { UNREACHABLE_MESSAGE, callAction, refreshIfReachable } from "@/lib/call-action";

// 04 の SC-08：サーバーが並び替えの保存を拒否したときの文言（「発表中」が設定されている間は、並び替えを保存できない）。
const LOCKED_MESSAGE = "発表中のため、並び替えを保存できませんでした。当日の入れ替えは「タイムテーブル」の画面で行ってください。";

// 発表順を保存する Server Action を呼んで、失敗したら日本語のメッセージにする。成功しても失敗しても、サーバー側の表示を読み込み直す（通信に失敗したときは、サーバーに届くときだけ）。
export function useTimetableSave(occasionId: number) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save(updates: DisplayOrderUpdate[], onSuccess: () => void, onFailure: () => void) {
    startTransition(async () => {
      const result: TimetableActionResult<unknown> | null = await callAction(() => setDisplayOrdersAction(occasionId, updates));
      if (!result) {
        setError(UNREACHABLE_MESSAGE);
        onFailure();
        await refreshIfReachable(() => router.refresh());
        return;
      }
      if (!result.ok) {
        setError(result.code === "presentation_locked" ? LOCKED_MESSAGE : timetableErrorMessage(result.code));
        onFailure();
      } else {
        setError(null);
        onSuccess();
      }
      router.refresh();
    });
  }

  return { save, pending, error, clearError: () => setError(null) };
}
