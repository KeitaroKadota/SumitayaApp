import { PRODUCTION_STATUSES, type ProductionSource, type ProductionStatus } from "@/utils/productionOrders";

// 製造指示の状態の札(A-04 02 G01 の見直し。発注の札と同じ色の決まり): 下書き 灰・指示済み 藍・完成 緑・取消 灰
const STATUS_STYLE: Record<ProductionStatus, string> = {
  draft: "bg-[#F1F0EC] text-ink-muted",
  issued: "bg-primary-soft text-primary",
  completed: "bg-success-soft text-success",
  cancelled: "bg-[#F1F0EC] text-ink-muted",
};

export function ProductionStatusBadge({ status }: { status: ProductionStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${STATUS_STYLE[status]}`}>{PRODUCTION_STATUSES[status]}</span>
  );
}

// 元の札: 候補(藍の枠)・特注(朱の枠)・手で作成(灰の枠)
const SOURCE_STYLE: Record<ProductionSource, { label: string; cls: string }> = {
  suggestion: { label: "候補", cls: "border-[#4F6FA8] text-primary" },
  custom_quote: { label: "特注", cls: "border-accent text-[#A8361F]" },
  manual: { label: "手で作成", cls: "border-line-strong text-ink-muted" },
};

export function ProductionSourceBadge({ source }: { source: ProductionSource }) {
  const s = SOURCE_STYLE[source];
  return <span className={`inline-flex rounded border px-2 py-px text-[11px] font-bold whitespace-nowrap ${s.cls}`}>{s.label}</span>;
}
