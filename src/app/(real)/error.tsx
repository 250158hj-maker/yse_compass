"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonClassName } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

// 画面の表示中にエラーが起きたとき（Issue #429）。原因は画面に出さず、ログに残す。
export default function ErrorPage({ error, unstable_retry }: { error: Error; unstable_retry: () => void }) {
  useEffect(() => console.error(error), [error]);

  return (
    <div className="mx-auto max-w-6xl">
      <EmptyState
        message="画面を表示できませんでした。時間をおいて、もう一度試してください。"
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => unstable_retry()}>
              もう一度読み込む
            </Button>
            <Link href="/" className={buttonClassName("secondary")}>
              ホームへ
            </Link>
          </div>
        }
      />
    </div>
  );
}
