// 受注の画面の札(B-01 G01・G02。2026-12-22 管理画面の形の基準)
import { CHANNEL_COLORS } from "@/app/admin/sales/salesChart";
import { SHOP_LABELS, type Shop } from "@/utils/crossmall/types";

// 販路(色の四角は売上と同じ)
export function ShopLabel({ shop }: { shop: Shop }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: CHANNEL_COLORS[shop] }} aria-hidden="true" />
      {SHOP_LABELS[shop]}
    </span>
  );
}

// CROSS MALL の状態の札。完了 緑・キャンセル 灰・入金待ち 黄・それ以外(発送待ち・出荷準備中など) 藍
export function StatusPill({ status, cancelled }: { status: string | null; cancelled: boolean }) {
  const text = cancelled && !(status ?? "").includes("キャンセル") ? `${status ?? "−"}（キャンセル）` : (status ?? "−");
  const cls =
    cancelled || text.includes("キャンセル")
      ? "bg-[#F1F0EC] text-ink-muted"
      : text === "完了"
        ? "bg-success-soft text-success"
        : text.includes("入金待ち")
          ? "bg-warning-soft text-warning"
          : "bg-primary-soft text-primary";
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${cls}`}>{text}</span>;
}

// 未対応の例外(朱の枠)
export function ExceptionTag() {
  return <span className="inline-flex rounded border border-accent px-2 py-px text-[11px] font-bold whitespace-nowrap text-[#A8361F]">例外</span>;
}
