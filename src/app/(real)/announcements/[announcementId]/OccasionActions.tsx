"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { buttonClassName } from "@/components/ui/Button";
import { usePublishToggle } from "./PublishToggle";

// 発表会詳細（SC-04）の導線。生徒に出すのはタイムテーブルだけ。
// 4 つのカードが 1 段に並ぶ幅（sm 以上）ではカードにし、それより狭い幅では「管理メニュー」にまとめる（どちらの幅でも 2 段にしない）。

const icons: Record<string, ReactNode> = {
  timetable: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </>
  ),
  submissions: (
    <>
      <path d="M4 7l2 2 3-3M4 16l2 2 3-3" />
      <path d="M13 8h7M13 17h7" />
    </>
  ),
  "summary-booklet": (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M10 12h5M10 16h5" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13 7l4 4" />
    </>
  ),
};

const destinations = [
  { path: "timetable", label: "タイムテーブル" },
  { path: "submissions", label: "提出状況一覧" },
  { path: "summary-booklet", label: "概要集生成" },
  { path: "edit", label: "発表会編集" },
];

// 狭い幅の 2 つのボタン（タイムテーブル・管理メニュー）で、同じ見た目にする。
const narrowButtonClassName = buttonClassName("secondary", "whitespace-nowrap max-sm:px-3 max-[359px]:px-2 max-[359px]:text-xs");

export function OccasionCards({ occasionId, isTeacher }: { occasionId: number; isTeacher: boolean }) {
  const shown = isTeacher ? destinations : destinations.filter((d) => d.path === "timetable");

  return (
    // 生徒は 1 枚だけなので、幅で切り替えず、同じ大きさで左に置く。
    <nav aria-label="この発表会の画面" className={isTeacher ? "hidden grid-cols-4 gap-3 sm:grid" : "grid w-56"}>
      {shown.map((d) => (
        <Link
          key={d.path}
          href={`/announcements/${occasionId}/${d.path}`}
          className="flex flex-col items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-4 text-sm font-medium text-slate-700 transition hover:border-brand-300 hover:text-brand-700"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 text-brand-600" aria-hidden>
            {icons[d.path]}
          </svg>
          {d.label}
        </Link>
      ))}
    </nav>
  );
}

// 狭い幅の先生向けの行。カードと同じ場所に置き、幅を変えても位置が飛ばないようにする。
export function OccasionNarrowActions({ occasionId, isPublished }: { occasionId: number; isPublished: boolean }) {
  const timetable = destinations.find((d) => d.path === "timetable")!;
  return (
    // 公開の切り替えに失敗した文は、ボタンの下の段に折り返して出す。
    <div className="flex flex-wrap items-center gap-2 sm:hidden">
      <Link href={`/announcements/${occasionId}/${timetable.path}`} className={narrowButtonClassName}>
        {timetable.label}
      </Link>
      <OccasionMenu occasionId={occasionId} isPublished={isPublished} />
    </div>
  );
}

function OccasionMenu({ occasionId, isPublished }: { occasionId: number; isPublished: boolean }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const publish = usePublishToggle(occasionId, isPublished);

  // メニューの外を押したら閉じる。
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const item = "block w-full whitespace-nowrap px-4 py-2.5 text-left text-sm hover:bg-slate-50";

  return (
    <>
      <div
        ref={rootRef}
        className="relative"
        // Tab などでフォーカスがメニューの外の部品に移ったら閉じる。移り先が無いとき（Safari のクリックなど）は閉じない。
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            setOpen(false);
            toggleRef.current?.focus();
          }
        }}
      >
        <button
          ref={toggleRef}
          type="button"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((v) => !v)}
          className={narrowButtonClassName}
        >
          管理メニュー
          <span aria-hidden>▾</span>
        </button>
        <ul id={menuId} hidden={!open} className="absolute right-0 z-10 mt-1 min-w-48 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          {destinations
            .filter((d) => d.path !== "timetable")
            .map((d) => (
              <li key={d.path}>
                <Link href={`/announcements/${occasionId}/${d.path}`} className={`${item} text-slate-700`}>
                  {d.label}
                </Link>
              </li>
            ))}
          <li className="mt-1 border-t border-slate-100 pt-1">
            <button
              type="button"
              disabled={publish.pending}
              onClick={() => {
                setOpen(false);
                // 押した項目はメニューと一緒に隠れるので、フォーカスをメニューのボタンに戻してから確認を出す。
                toggleRef.current?.focus();
                publish.ask();
              }}
              className={`${item} ${isPublished ? "text-rose-600" : "text-slate-700"} disabled:text-slate-300`}
            >
              {publish.label}
            </button>
          </li>
        </ul>
      </div>
      {publish.notice && <div className="w-full">{publish.notice}</div>}
      {publish.dialog}
    </>
  );
}
