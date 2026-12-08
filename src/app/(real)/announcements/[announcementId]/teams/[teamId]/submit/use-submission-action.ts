"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { SubmissionActionResult } from "@/lib/actions/submissions";
import { submissionErrorMessage } from "@/lib/submission-messages";
import { UNREACHABLE_MESSAGE, callAction } from "@/lib/call-action";

// Server Action を呼んで、失敗したら日本語のメッセージにする。成功したらサーバー側の表示を読み込み直す。
export function useSubmissionAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run<T>(action: () => Promise<SubmissionActionResult<T>>, onSuccess?: (data: T) => void) {
    startTransition(async () => {
      const result = await callAction(action);
      if (!result) {
        setError(UNREACHABLE_MESSAGE);
        return;
      }
      if (!result.ok) {
        setError(submissionErrorMessage(result.code));
        return;
      }
      setError(null);
      onSuccess?.(result.data);
      router.refresh();
    });
  }

  return { run, pending, error };
}
