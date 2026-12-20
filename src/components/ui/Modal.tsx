"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// 開いている間だけ描く（呼ぶ側が出し分ける）。Esc と、背景を押したときは onClose を呼ぶ。
// 下の余白は children が持つ（下に貼り付くボタンの行を、枠の下の端にそろえるため）。
export function Modal({
  onClose,
  title,
  describedBy,
  children,
}: {
  onClose: () => void;
  title: string;
  describedBy?: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // 親が毎回新しい onClose を渡しても、開いている間は effect をやり直さない（やり直すとフォーカスが飛ぶ）。
  const close = useEffectEvent(onClose);

  // 開いたら中へフォーカスを移し、開いている間は Tab を中だけで回し、閉じたら開く前の場所へ戻す。
  // 中のどこから始めるかは、`data-autofocus` を付けた要素（無ければ最初の操作できる要素）が決める。
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
    (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0] ?? dialog).focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        close();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const items = focusables();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        e.preventDefault();
        dialog.focus();
      } else if (!dialog.contains(document.activeElement) || (e.shiftKey && document.activeElement === first)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      // 開いた要素が画面から消えた・押せなくなったときは、本文（main）へ戻す。閉じた直後に非同期で消える場合は、ここでは拾えない。
      if (opener && opener !== document.body) {
        if (opener.isConnected && !opener.matches(":disabled") && (opener.checkVisibility?.() ?? true)) opener.focus(); // Safari 17.4 より前には checkVisibility が無い
        else {
          const main = document.querySelector<HTMLElement>("main");
          if (main) {
            main.tabIndex = -1;
            main.style.outline = "none"; // キーボード操作のあとに、本文全体へフォーカスの枠が出ないように
            main.focus({ preventScroll: true }); // 見ていた位置を動かさない
          }
        }
      }
    };
  }, []);

  // 呼び出した場所が画面の幅で隠れても消えないように、body の直下に出す。
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      // 背景を押しても、フォーカスを中に残す（処理中は、押しても閉じないため）。
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={describedBy}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-lg bg-white px-6 pt-6 shadow-xl outline-none"
      >
        <h2 className="mb-4 break-words text-lg font-semibold text-slate-900">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
