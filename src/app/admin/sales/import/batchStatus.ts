// 売上の取り込みの記録の状態の札(02 G03。G02 の「最近の取り込み」でも使う。2026-12-22 に G03 から移した)。
// 確認中で1日たったものは「期限切れ」
import type { BadgeTone } from "@/components/Badge";
import type { SalesBatchSummary } from "@/utils/salesImport";

export const batchStatusOf = (b: Pick<SalesBatchSummary, "status" | "expired">): { label: string; tone: BadgeTone } => {
  if (b.status === "applied") return { label: "登録済み", tone: "success" };
  if (b.status === "cancelled") return { label: "取消", tone: "neutral" };
  if (b.status === "failed") return { label: "失敗", tone: "danger" };
  return b.expired ? { label: "期限切れ", tone: "neutral" } : { label: "確認中", tone: "warning" };
};
