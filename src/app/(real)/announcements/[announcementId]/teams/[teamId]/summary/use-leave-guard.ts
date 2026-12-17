"use client";

import { useEffect } from "react";
import { isLeavingClick } from "@/lib/leave-guard";

const MESSAGE = "保存していない内容があります。このまま移動すると消えます。移動しますか？";

// 書きかけが 2 か所あると（資料の枠が 2 つ、コメント欄と資料など）、同じクリックに 2 回聞いてしまうので、聞いたクリックは覚えておく。
const asked = new WeakSet<Event>();

// 保存していない内容があるときに、画面を離れる前に確かめる。タブを閉じる・読み込み直すと、画面内のリンクの 2 通り。
// ブラウザの「戻る」は、止める手段が App Router に無いので、対象にしていない。
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement)) return;
      const anchor = { href: link.href, target: link.target, download: link.hasAttribute("download") };
      // next/link は、先に取り消されたクリックでは移動しない。window の捕捉の段で取り消す。
      if (asked.has(e) || !isLeavingClick(e, anchor, window.location.href)) return;
      asked.add(e);
      if (!window.confirm(MESSAGE)) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}
