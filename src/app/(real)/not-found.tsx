import Link from "next/link";
import { buttonClassName } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

// 無いページ・無い発表会やチームを開いたとき（Issue #429）。ヘッダーは (real) のレイアウトのものが残る。
export default function NotFound() {
  return (
    <div className="mx-auto max-w-6xl">
      <EmptyState
        message="ページが見つかりません。"
        action={
          <Link href="/" className={buttonClassName("primary")}>
            ホームへ
          </Link>
        }
      />
    </div>
  );
}
