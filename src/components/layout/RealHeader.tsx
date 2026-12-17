"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { signOutAction } from "@/lib/actions/auth";

// disabled: 本実装にまだ無い画面。押せないグレーで並べる（リンクにしない）。
export type HeaderLink = { href: string; label: string; disabled?: boolean };

const UNIMPLEMENTED_TITLE = "準備中（まだ使えません）";

// 鍵の印。横に並べるヘッダーで、「（準備中）」の文字の代わりに置く（文字だと幅が足りず、全画面でも 2 段になるため）。
function LockIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

// compact: 横に並べるヘッダー用。「（準備中）」を、鍵の印+ツールチップ+読み上げ用の文字にする。
// 縦に並べるスマホのメニューは幅に余裕があるので、これまでどおり文字で出す。
function NavItem({ link, className = "", compact = false }: { link: HeaderLink; className?: string; compact?: boolean }) {
  if (link.disabled) {
    return (
      <span aria-disabled="true" title={UNIMPLEMENTED_TITLE} className={`${className} cursor-not-allowed text-slate-400`}>
        {link.label}
        {/* 準備中は、色だけに頼らず、鍵の印・ツールチップ・文字（読み上げ・スマホ幅）で出す（#251 のレビュー・decisions.md 2026-11-09 の④） */}
        {compact ? (
          <>
            <LockIcon />
            <span className="sr-only">（準備中）</span>
          </>
        ) : (
          <span className="ml-1 text-xs">（準備中）</span>
        )}
      </span>
    );
  }
  return (
    <Link href={link.href} className={`${className} hover:text-brand-700`}>
      {link.label}
    </Link>
  );
}

// 本実装の画面のヘッダー。見た目はモックの Header（components/layout/Header.tsx）と同じで、人物は Auth.js のセッション（サーバー側）から受け取る。
// 本実装に置き換わった画面へのリンクは押せる。まだ置き換わっていない画面（モックのまま）へのリンクは、押すとログイン画面に戻されるので、
// disabled にして押せないグレーで並べる（隠さない：どの機能がまだ無いかが見える）。
// どのリンクを出すかの判断（先生だけの管理リンクなど）は、呼ぶ側（(real)/layout.tsx）が持つ。ここは表示だけ。
// 画面の上に固定する。ログアウトは押し間違いを防ぐため、名前（狭い幅ではハンバーガーメニュー）を開いた中に置き、確認のダイアログを経由する。
// どちらのメニューも、本文を押し下げず上に重ねて出し、外を押す・Esc・リンクを押すと閉じる。
export function RealHeader({
  userName,
  roleLabel,
  navLinks,
  adminLinks,
}: {
  userName: string;
  roleLabel: string;
  navLinks: HeaderLink[];
  adminLinks: HeaderLink[];
}) {
  const pathname = usePathname();
  // 開いたメニューと、その時点のパスを覚える。パスが変わったら自動で閉じた扱いにする（effect で setState しない）
  const [opened, setOpened] = useState<{ menu: "account" | "nav"; path: string } | null>(null);
  const openMenu = opened?.path === pathname ? opened.menu : null;
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const menusRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const navButtonRef = useRef<HTMLButtonElement>(null);

  // 横並びに切り替える幅。ナビが 2 段にならない幅にする。先生はリンクが多いので広い（クラス名は、Tailwind が拾えるよう全体を書く）。
  const wide =
    adminLinks.length > 0
      ? { nav: "xl:flex", account: "xl:block", narrow: "xl:hidden" }
      : { nav: "min-[900px]:flex", account: "min-[900px]:block", narrow: "min-[900px]:hidden" };

  const toggle = (menu: "account" | "nav") => setOpened(openMenu === menu ? null : { menu, path: pathname });
  const focusOpener = () => (openMenu === "account" ? accountButtonRef : navButtonRef).current?.focus();

  // メニューの外を押すか、Esc で閉じる。Esc は、押してもボタンにフォーカスが移らないブラウザ（Safari）でも効くように、document で受ける。
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menusRef.current?.contains(e.target as Node)) setOpened(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      (openMenu === "account" ? accountButtonRef : navButtonRef).current?.focus();
      setOpened(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  function askSignOut() {
    // ダイアログは閉じたとき開く前の場所へ戻す。押した項目はメニューと一緒に消えるので、先にメニューのボタンへ移す。
    focusOpener();
    setOpened(null);
    setConfirming(true);
  }

  // サインアウトのあとは、Action が自前のログイン画面（/login）へ送る。
  function handleSignOut() {
    startTransition(async () => {
      await signOutAction();
    });
  }

  const signOutButton = (className: string) => (
    <button type="button" onClick={askSignOut} disabled={pending} className={`w-full text-left text-rose-600 hover:bg-rose-50 disabled:opacity-60 ${className}`}>
      ログアウト
    </button>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-x-4 px-6 py-3">
        {/* ロゴは、ホーム（/）への入口（decisions.md 2026-11-17。モックのヘッダーも同じ）。 */}
        {/* 読み上げの名前で行き先を示す（ナビから「ホーム」が消え、入口がこのリンクだけになったため。見える文字を先頭に含める：WCAG 2.5.3。#303 のレビューの推奨） */}
        <Link href="/" aria-label="YSE Compass（ホームへ）" className="shrink-0 whitespace-nowrap text-lg font-bold text-brand-700">
          YSE Compass
        </Link>

        <nav className={`hidden flex-1 flex-wrap items-center gap-x-4 gap-y-1 whitespace-nowrap text-sm text-slate-600 ${wide.nav}`}>
          {navLinks.map((link) => (
            <NavItem key={link.href} link={link} compact />
          ))}
          {adminLinks.length > 0 && (
            <span className="flex items-center gap-x-4 border-l border-slate-200 pl-4">
              {adminLinks.map((link) => (
                <NavItem key={link.href} link={link} compact />
              ))}
            </span>
          )}
        </nav>

        <div
          ref={menusRef}
          className="relative flex min-w-0 items-center"
          // Tab などでフォーカスがメニューの外の部品に移ったら閉じる。移り先が無いとき（Safari のクリックなど）は閉じない。
          onBlur={(e) => {
            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpened(null);
          }}
        >
          <div className={`hidden min-w-0 ${wide.account}`}>
            <button
              ref={accountButtonRef}
              type="button"
              onClick={() => toggle("account")}
              disabled={pending}
              aria-expanded={openMenu === "account"}
              aria-controls="account-menu"
              className="flex max-w-60 items-center gap-1 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <span className="min-w-0 truncate">{userName}</span>
              <span className="shrink-0 text-xs text-slate-400">({roleLabel})</span>
              <span aria-hidden="true">▾</span>
            </button>
            {openMenu === "account" && (
              <div id="account-menu" className="absolute right-0 top-full mt-1 min-w-40 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
                {signOutButton("px-4 py-2.5 text-sm")}
              </div>
            )}
          </div>

          <button
            ref={navButtonRef}
            type="button"
            onClick={() => toggle("nav")}
            aria-label={openMenu === "nav" ? "メニューを閉じる" : "メニューを開く"}
            aria-expanded={openMenu === "nav"}
            aria-controls="header-menu"
            className={`shrink-0 rounded-md border border-slate-300 p-2 text-slate-600 hover:bg-slate-50 ${wide.narrow}`}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {openMenu === "nav" ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M3 5h14M3 10h14M3 15h14" />}
            </svg>
          </button>
          {openMenu === "nav" && (
            <nav
              id="header-menu"
              // 今いる画面へのリンクはパスが変わらないので、リンクを押したら閉じる。
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a")) setOpened(null);
              }}
              className={`absolute right-0 top-full mt-2 max-h-[calc(100dvh-6rem)] w-64 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm text-slate-600 shadow-lg ${wide.narrow}`}
            >
              <p className="break-words border-b border-slate-200 px-4 py-2 font-medium text-slate-700">
                {userName}（{roleLabel}）
              </p>
              <ul className="flex flex-col px-4">
                {navLinks.map((link) => (
                  <li key={link.href}>
                    <NavItem link={link} className="block py-2" />
                  </li>
                ))}
              </ul>
              {adminLinks.length > 0 && (
                <ul className="mt-1 flex flex-col border-t border-slate-200 px-4 pt-1">
                  {adminLinks.map((link) => (
                    <li key={link.href}>
                      <NavItem link={link} className="block py-2" />
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-1 border-t border-slate-200 pt-1">{signOutButton("px-4 py-2")}</div>
            </nav>
          )}
        </div>
      </div>
      <div className="h-[3px] w-full bg-gradient-to-r from-brand-500 via-brand-400 to-brand-200" />
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleSignOut}
        title="ログアウトしますか？"
        description="もう一度使うには、サインインが必要です。"
        confirmLabel="ログアウト"
        confirmVariant="danger"
      />
    </header>
  );
}
