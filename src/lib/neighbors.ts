// 並びの中の、いまの 1 件の前と後ろ。先頭は前なし、末尾は後ろなし、いまの 1 件が並びに無いときは両方なし（index は -1）。
export function neighbors<T>(items: readonly T[], isCurrent: (item: T) => boolean): { index: number; prev: T | null; next: T | null } {
  const index = items.findIndex(isCurrent);
  if (index < 0) return { index, prev: null, next: null };
  return { index, prev: items[index - 1] ?? null, next: items[index + 1] ?? null };
}
