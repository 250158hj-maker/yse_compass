"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { setOccasionPublishedAction } from "@/lib/actions/slots";
import { slotErrorMessage } from "@/lib/slot-messages";
import { UNREACHABLE_MESSAGE, callAction } from "@/lib/call-action";

// 発表会の公開・公開解除（先生）。先生の明示操作で、確認のダイアログを経由する（ConfirmDialog の注記のとおり）。
// 切り替えは Server Action に任せ、成功したら画面を読み込み直す。画面では公開の可否を判定しない。
// 押す場所が 2 つ（広い画面のボタンと、狭い画面の管理メニュー）あるので、操作とダイアログをここにまとめる。
export function usePublishToggle(occasionId: number, isPublished: boolean) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  function toggle() {
    startTransition(async () => {
      const result = await callAction(() => setOccasionPublishedAction(occasionId, !isPublished));
      if (!result) {
        setError(UNREACHABLE_MESSAGE);
        return;
      }
      if (!result.ok) {
        setError(slotErrorMessage(result.code));
        return;
      }
      setError(null);
      router.refresh();
    });
  }

  return {
    label: isPublished ? "公開を解除する" : "公開する",
    pending,
    ask: () => setConfirming(true),
    notice: error && <InlineNotice tone="danger">{error}</InlineNotice>,
    dialog: (
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={toggle}
        title={isPublished ? "公開を解除しますか?" : "発表会を公開しますか?"}
        description={
          isPublished
            ? "公開を解除すると、聴く生徒からは資料が見えなくなります。"
            : "発表会単位で資料が一括公開され、聴く生徒が閲覧できるようになります。"
        }
        confirmLabel={isPublished ? "公開を解除する" : "公開する"}
        confirmVariant={isPublished ? "danger" : "primary"}
      />
    ),
  };
}

export function PublishToggle({ occasionId, isPublished }: { occasionId: number; isPublished: boolean }) {
  const publish = usePublishToggle(occasionId, isPublished);

  return (
    <div className="flex flex-col items-end gap-2">
      <Button variant={isPublished ? "secondary" : "primary"} disabled={publish.pending} onClick={publish.ask}>
        {publish.label}
      </Button>
      {publish.notice}
      {publish.dialog}
    </div>
  );
}
