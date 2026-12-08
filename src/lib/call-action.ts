export const UNREACHABLE_MESSAGE = "通信に失敗しました。時間をおいて、もう一度試してください。";

// Server Action は、通信やサーバーの側の失敗では例外になる。受け止めないとエラーの画面に切り替わって、打った内容が消えるので、null にして、呼ぶ側が同じ画面で知らせる。
export async function callAction<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch {
    return null;
  }
}
