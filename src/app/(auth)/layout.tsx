import { SessionProvider } from "@/context/SessionContext";

// サインインの画面だけを包む（#185）。ヘッダーとデモ用の時計は付けない。
// モックの人物ログインは外した（入口を閉じた）ので、この Provider は /login では使われない。
// モックの人物ログインを戻すときに要るので、いまは残してある。戻さないと決まったら外せる。
export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <SessionProvider>
      <main className="flex-1 px-6 py-8">{children}</main>
    </SessionProvider>
  );
}
