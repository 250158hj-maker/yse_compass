"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { SubmissionActionResult } from "@/lib/actions/submissions";
import { summaryErrorMessage } from "@/lib/summary-messages";

// Server Action を呼んで、失敗したら日本語のメッセージにする。成功したらサーバー側の表示を読み込み直す。
export function useSummaryAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run<T>(action: () => Promise<SubmissionActionResult<T>>, onSuccess?: (data: T) => void) {
    startTransition(async () => {
      let result: SubmissionActionResult<T>;
      try {
        result = await action();
      } catch {
        // 通信やサーバーの側の失敗。受け止めないとエラーの画面に切り替わって、打った本文が消えるので、同じ画面で知らせる。
        setError("保存できませんでした。時間をおいて、もう一度試してください。");
        return;
      }
      if (!result.ok) {
        setError(summaryErrorMessage(result.code));
        return;
      }
      setError(null);
      onSuccess?.(result.data);
      router.refresh();
    });
  }

  // 入力が変わったら、前回のエラー表示を消す（直したのに赤いまま残らないようにする）。
  function clearError() {
    setError(null);
  }

  return { run, pending, error, clearError };
}
