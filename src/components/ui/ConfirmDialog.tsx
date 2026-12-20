"use client";

import { useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { InlineNotice } from "@/components/ui/InlineNotice";
import { Modal } from "@/components/ui/Modal";
import { useTransitionNudge } from "@/lib/use-transition-nudge";

type Props = {
  open: boolean;
  onClose: () => void;
  // 実行するだけで、閉じない。閉じるのは、pending が終わって error が無いとき（このダイアログが onClose を呼ぶ）。
  onConfirm: () => void;
  pending: boolean;
  error: string | null;
  title: string;
  // 「何が起きるか」と「戻せるか」だけを書く。題とボタンで足りるときは渡さない。
  description?: string;
  // 何をするかまで書く（「解除する」ではなく「登録を解除する」）。
  confirmLabel: string;
  // danger は、消したら戻せない操作だけ。
  confirmVariant?: "primary" | "danger";
};

// 確認を出すのは、消す操作・ほかの人に影響する操作・年度の開始・設計書が確認を出すと決めた操作。
// すぐ元に戻せて、ほかの人の作業を止めない操作（ログアウト・年度のアーカイブの解除）には出さない。
export function ConfirmDialog({ open, ...props }: Props) {
  // 開いている間だけ描く。閉じるたびに、押したかどうかの記録が消える。
  return open ? <OpenConfirmDialog {...props} /> : null;
}

function OpenConfirmDialog({ onClose, onConfirm, pending, error, title, description, confirmLabel, confirmVariant = "primary" }: Omit<Props, "open">) {
  const descriptionId = useId();
  // 呼ぶ側の error には、別の操作の失敗が残っていることがある。ここで押したあとの失敗だけを出す。
  const [sent, setSent] = useState(false);
  const wasPending = useRef(false);
  useTransitionNudge(pending); // 終わっても閉じられないままになるのを防ぐ

  const finish = useEffectEvent(() => {
    if (sent && !error) onClose();
  });
  // 描く前に閉じる。読み込み直したあとの値で、題や説明が一瞬変わって見えないように。
  useLayoutEffect(() => {
    if (wasPending.current && !pending) finish();
    wasPending.current = pending;
  }, [pending]);

  function cancel() {
    if (!pending) onClose();
  }
  function confirm() {
    if (pending) return;
    setSent(true);
    onConfirm();
  }

  // 処理中も disabled にしない（押したボタンからフォーカスが外れるため）。aria-disabled で示し、押しても何もしない。
  const buttonClassName = "whitespace-nowrap aria-disabled:cursor-not-allowed aria-disabled:opacity-60";

  return (
    <Modal onClose={cancel} title={title} describedBy={description ? descriptionId : undefined}>
      {description && (
        <p id={descriptionId} className="break-words text-sm text-slate-600">
          {description}
        </p>
      )}
      {/* 長い文を動かして読む間も、失敗の理由とボタンは下に見えたままにする。 */}
      <div
        className={`sticky bottom-0 bg-white pb-6 ${description ? "pt-5" : "pt-1"}`}
        // 開くボタンで Enter を押し続けたとき、移ったフォーカスの先のボタンが続けて押されるのを防ぐ。
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.repeat) e.preventDefault();
        }}
      >
        {sent && !pending && error && (
          <div role="alert" className="mb-4">
            <InlineNotice tone="danger">{error}</InlineNotice>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {/* 最初に選ばれるのは、消したら戻せない操作ではキャンセル、ほかは実行のボタン。 */}
          <Button variant="secondary" className={buttonClassName} aria-disabled={pending} onClick={cancel} data-autofocus={confirmVariant === "danger" || undefined}>
            キャンセル
          </Button>
          <Button variant={confirmVariant} className={buttonClassName} aria-disabled={pending} onClick={confirm} data-autofocus={confirmVariant !== "danger" || undefined}>
            {pending ? "処理中…" : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
