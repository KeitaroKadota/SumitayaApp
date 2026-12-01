// B-04 循環棚卸の「数える商品の選び方」の計算(B-04 01 5.1・10章)。DBを読まない計算だけのファイル(試しやすくするため)。
// 計画書「理論在庫と実地在庫の乖離履歴、商品特性、出荷頻度を分析し、差異が出やすいSKUを自動抽出」を、決まった計算で行う。
// 【仮】点の配分・件数・日数はここの定数に1か所でまとめる(画面からは変えない。00_仮決め一覧 B-04-仮-01〜03・06・07)。
import type { AbcRank } from "@/utils/abc";

export const STOCKTAKE_RULES = {
  // 1回(1週)に選ぶ品数と、選ぶ曜日(1 = 月曜)。期限はその週の金曜(週の始まり + 4日)
  itemsPerRound: 10,
  runWeekday: 1,
  dueOffsetDays: 4,
  // ② 直近◯日以内に数えた商品は外す
  recentCountedDays: 28,
  // ① 在庫0で、直近◯日に出荷が無い商品は外す
  idleDays: 90,
  // ③ ずれやすさ: 過去◯回の差の割合の平均。この割合以上で満点
  historyRounds: 5,
  diffRatioFull: 0.2,
  // ④ 動きの多さ: 直近◯日の出荷の回数
  movementDays: 30,
  // 点の配分(③ずれやすさ・④動き・⑤大事さ・⑥久しぶり)
  maxDiff: 40,
  maxMovement: 25,
  rankPoints: { A: 20, B: 10, C: 0, none: 5 } as Record<AbcRank | "none", number>,
  maxIdle: 15,
  idleFullDays: 365,
  // CH-06 差が大きいときの確認(割合・個数)
  largeDiffRatio: 0.5,
  largeDiffQty: 20,
} as const;

export type StocktakeCandidate = {
  productId: string;
  productCode: string;
  abcRank: AbcRank | null;
  // 過去の棚卸の「帳簿の数・数えた数」(新しい順、最大 historyRounds 回)
  history: { book: number; counted: number }[];
  // 直近 movementDays 日の出荷の回数(注文の数)
  orderCount: number;
  // 最後に数えてからの日数(一度も数えていなければ null)
  daysSinceCounted: number | null;
};

export type ScoreDetail = {
  diff: number;
  movement: number;
  rank: number;
  idle: number;
  // 元になった値(画面の説明に使う)
  diffRatio: number | null;
  orderCount: number;
  abcRank: AbcRank | null;
  daysSinceCounted: number | null;
};

export type ScoredCandidate = { productId: string; productCode: string; score: number; detail: ScoreDetail };

const round1 = (n: number) => Math.round(n * 10) / 10;

// 差の割合 ＝｜数えた数−帳簿の数｜÷ 帳簿の数(帳簿が0以下なら1として計算)
export const diffRatioOf = (book: number, counted: number): number => Math.abs(counted - book) / (book > 0 ? book : 1);

// 全候補に点を付ける。④は候補の中での順位で 0〜25点(出荷0回は0点)
export const scoreCandidates = (candidates: readonly StocktakeCandidate[], r = STOCKTAKE_RULES): ScoredCandidate[] => {
  const counts = candidates.map((c) => c.orderCount).filter((n) => n > 0).sort((a, b) => a - b);
  const movementPoints = (n: number): number => {
    if (n <= 0 || counts.length === 0) return 0;
    if (counts.length === 1) return r.maxMovement;
    // n より少ない候補の数 ÷(出荷のある候補の数 − 1)
    const below = counts.findIndex((x) => x >= n);
    return (Math.max(0, below) / (counts.length - 1)) * r.maxMovement;
  };
  return candidates.map((c) => {
    // ③ ずれやすさ
    const hist = c.history.slice(0, r.historyRounds);
    const diffRatio = hist.length > 0 ? hist.reduce((s, h) => s + diffRatioOf(h.book, h.counted), 0) / hist.length : null;
    const diff = diffRatio === null ? 0 : Math.min(diffRatio / r.diffRatioFull, 1) * r.maxDiff;
    // ④ 動きの多さ
    const movement = movementPoints(c.orderCount);
    // ⑤ 大事さ
    const rank = r.rankPoints[c.abcRank ?? "none"];
    // ⑥ 久しぶり(一度も数えていなければ満点)
    const idle = c.daysSinceCounted === null ? r.maxIdle : Math.min(c.daysSinceCounted / r.idleFullDays, 1) * r.maxIdle;
    const detail: ScoreDetail = {
      diff: round1(diff),
      movement: round1(movement),
      rank,
      idle: round1(idle),
      diffRatio: diffRatio === null ? null : Math.round(diffRatio * 1000) / 1000,
      orderCount: c.orderCount,
      abcRank: c.abcRank,
      daysSinceCounted: c.daysSinceCounted,
    };
    return { productId: c.productId, productCode: c.productCode, score: Math.round(diff + movement + rank + idle), detail };
  });
};

// ⑧ 合計の高い順に選ぶ。同点なら商品コード順
export const pickTop = (scored: readonly ScoredCandidate[], n: number = STOCKTAKE_RULES.itemsPerRound): ScoredCandidate[] =>
  [...scored].sort((a, b) => b.score - a.score || (a.productCode < b.productCode ? -1 : a.productCode > b.productCode ? 1 : 0)).slice(0, n);

// 「選ばれた理由」の短い文(G01)
export const scoreReasonText = (d: ScoreDetail): string =>
  [
    d.diff > 0 ? `ずれやすさ${Math.round(d.diff)}（過去の差の割合 ${Math.round((d.diffRatio ?? 0) * 100)}%）` : null,
    d.movement > 0 ? `動き${Math.round(d.movement)}（30日で${d.orderCount}回出荷）` : null,
    `${d.abcRank ? `${d.abcRank}区分` : "区分なし"}${d.rank}`,
    d.idle > 0 ? `久しぶり${Math.round(d.idle)}（${d.daysSinceCounted === null ? "まだ数えていない" : `${d.daysSinceCounted}日前に数えた`}）` : null,
  ]
    .filter(Boolean)
    .join("　");

// CH-06 差が大きいか(帳簿が0以下なら差の数そのもので比べる)
export const isLargeDifference = (book: number, counted: number, r = STOCKTAKE_RULES): boolean => {
  const diff = Math.abs(counted - book);
  if (diff >= r.largeDiffQty) return true;
  return book > 0 ? diff / book >= r.largeDiffRatio : diff >= r.largeDiffQty;
};
