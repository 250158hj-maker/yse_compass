import NotFound from "./(real)/not-found";

// どのルートにも当たらない URL など、(real) のレイアウトを通らないとき。ヘッダーが無いので、余白だけ付ける。
export default function RootNotFound() {
  return (
    <main className="flex-1 px-6 py-8">
      <NotFound />
    </main>
  );
}
