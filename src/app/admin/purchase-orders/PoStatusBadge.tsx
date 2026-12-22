import { PO_STATUSES, type PoStatus } from "@/utils/purchaseOrderRules";

// 発注の状態の札(A-03 02 G05 の見直し)。下書き 灰・発注済み 藍・一部入荷 黄・入荷済み 緑・打ち切り／取消 灰
const STYLE: Record<PoStatus, string> = {
  draft: "bg-[#F1F0EC] text-ink-muted",
  ordered: "bg-primary-soft text-primary",
  partially_received: "bg-warning-soft text-warning",
  received: "bg-success-soft text-success",
  closed: "bg-[#F1F0EC] text-ink-muted",
  cancelled: "bg-[#F1F0EC] text-ink-muted",
};

export function PoStatusBadge({ status }: { status: PoStatus }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${STYLE[status]}`}>{PO_STATUSES[status]}</span>;
}
