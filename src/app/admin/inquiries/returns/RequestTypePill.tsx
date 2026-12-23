// 依頼(返品・交換)の色の札(2026-12-23 G02・G03 の見直し 案1)。返品は問い合わせの「返品」と同じ紫、交換は藍
import { REQUEST_TYPES, type RequestType } from "@/utils/returnRules";

const PILL: Record<RequestType, string> = {
  return: "bg-[#F1EAF7] text-[#6B3FA0]",
  exchange: "bg-primary-soft text-primary",
};

export function RequestTypePill({ type }: { type: RequestType }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${PILL[type]}`}>{REQUEST_TYPES[type]}</span>;
}
