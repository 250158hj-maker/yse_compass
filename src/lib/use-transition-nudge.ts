"use client";

import { useEffect, useReducer } from "react";

// Next.js 16.2 の本番ビルドでは、router.refresh() で読み込み直した画面が届いても反映されず、次に何かを描き直すまで
// useTransition の pending が true のまま止まることがある（vercel/next.js#96243）。待っている間だけ描き直して、反映を進める。
// 直った版の Next.js に上げたら、外してよい。
export function useTransitionNudge(pending: boolean) {
  const [, nudge] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(nudge, 200);
    return () => clearInterval(timer);
  }, [pending]);
}
