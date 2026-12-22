// 売上の一覧(A-01 G01 の見直し。2026-12-22)のグラフの共通の定数と小さな関数。DBは読まない。
import type { SalesChannel } from "@/utils/csvImport/kinds/salesColumns";

// 販路の色(02 G01 の見直し)。販路ごとに固定し、絞り込みで塗り替えない。
// 色の見え方に差がある人でも隣どうしを見分けやすい並び(店舗 青・futureshop 橙・楽天 青緑・Yahoo! 黄・Amazon 桃・その他 緑)
export const CHANNEL_COLORS: Record<SalesChannel, string> = {
  store: "#257de0",
  futureshop: "#f47230",
  rakuten: "#00b894",
  yahoo: "#f2a600",
  amazon: "#ee7fac",
  other: "#008a17",
};

// グラフの目盛り・棒の横に書く短い金額(1億2,345万円 → 「1.2億」、1,234万円 → 「1,234万」。1万円未満は切り捨て)
export const shortYen = (n: number): string => {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(1).replace(/\.0$/, "")}億`;
  if (n >= 10_000) return `${Math.floor(n / 10_000).toLocaleString("ja-JP")}万`;
  return n.toLocaleString("ja-JP");
};

// 合計のタイルの金額(3億6,275万円。1万円未満は切り捨て。1万円未満ならそのまま)
export const tileYen = (n: number): string => {
  const oku = Math.floor(n / 100_000_000);
  const man = Math.floor((n % 100_000_000) / 10_000);
  if (oku > 0) return `${oku}億${man > 0 ? `${man.toLocaleString("ja-JP")}万` : ""}円`;
  if (man > 0) return `${man.toLocaleString("ja-JP")}万円`;
  return `${n.toLocaleString("ja-JP")}円`;
};

// 目盛りの上限をきりのよい数にする(1・2・2.5・5 × 10のべき)
export const niceMax = (v: number): number => {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const s of [1, 2, 2.5, 5, 10]) if (s * p >= v) return s * p;
  return 10 * p;
};

// 上の角だけ丸い四角(縦棒の一番上の区切り)・右の角だけ丸い四角(横棒の右端の区切り)。r は 4px
export const topRoundedPath = (x: number, y: number, w: number, h: number, r = 4): string => {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
};
export const rightRoundedPath = (x: number, y: number, w: number, h: number, r = 4): string => {
  const rr = Math.min(r, h / 2, w);
  return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`;
};
