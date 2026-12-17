"use client";

import { useEffect, useRef } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button, type ButtonVariant } from "@/components/ui/Button";

// 「先生の明示操作」原則の対象となる状態遷移(公開/公開解除/年度開始/年度アーカイブ等)は
// すべてこのダイアログを経由させ、取り返しのつく操作ではないことを視覚的に強調する。
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "実行する",
  confirmVariant = "primary",
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: ButtonVariant;
}) {
  const buttonsRef = useRef<HTMLDivElement>(null);

  // 開いたら「キャンセル」にフォーカスを移し（後ろの画面をキーで操作しないように）、閉じたら開く前の場所に戻す。
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    buttonsRef.current?.querySelector("button")?.focus();
    return () => before?.focus();
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="mb-5 text-sm text-slate-600">{description}</p>
      <div ref={buttonsRef} className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          キャンセル
        </Button>
        <Button
          variant={confirmVariant}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
