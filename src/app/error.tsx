"use client";

import ErrorPage from "./(real)/error";

// ログイン画面や、(real) のレイアウト自体で起きたエラー。ヘッダーが無いので、余白だけ付ける。
export default function RootError(props: { error: Error; unstable_retry: () => void }) {
  return (
    <main className="flex-1 px-6 py-8">
      <ErrorPage {...props} />
    </main>
  );
}
