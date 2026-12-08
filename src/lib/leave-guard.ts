type Click = { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };
type Anchor = { href: string; target: string; download: boolean };

// このリンクのクリックで、今の画面が置き換わるか。別タブ・ダウンロード・同じ画面の中の移動では、打った内容は消えない。
export function isLeavingClick(e: Click, link: Anchor, currentHref: string): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (link.download || (link.target !== "" && link.target !== "_self")) return false;
  return link.href.split("#")[0] !== currentHref.split("#")[0];
}
