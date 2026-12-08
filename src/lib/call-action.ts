export const UNREACHABLE_MESSAGE = "通信に失敗しました。時間をおいて、もう一度試してください。";

// Server Action は、通信やサーバーの側の失敗では例外になる。受け止めないとエラーの画面に切り替わって、打った内容が消えるので、null にして、呼ぶ側が同じ画面で知らせる。
export async function callAction<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch {
    return null;
  }
}

// 通信できないまま router.refresh() を呼ぶと、Next.js はページ全体の再読み込みに切り替え、画面がブラウザのエラー表示になる。
// サーバーに届くことを確かめてから読み込み直す。
export async function refreshIfReachable(refresh: () => void): Promise<void> {
  const response = await fetch("/api/health/db", { cache: "no-store" }).catch(() => null);
  if (response?.ok) refresh();
}
