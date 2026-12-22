// 取り込みの画面の「最近の取り込み」(B-01 G03・G04・G06。2026-12-22 管理画面の形の基準)
import { formatDateTime, formatQuantity } from "@/utils/format";
import type { RecentImport } from "@/utils/orders";
import { Badge } from "@/components/Badge";

// 最近の取り込み(登録・失敗。新しい順5件)。自動(CROSS MALL の API)と CSV の両方を出し、印で分ける
export function RecentImportsCard({ items, unit = "件" }: { items: RecentImport[] | null; unit?: string }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-4">
      <h2 className="font-bold">最近の取り込み</h2>
      {items === null ? (
        <p className="text-sm text-ink-muted">読み込めませんでした。</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-muted">まだありません。</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {items.map((b) => (
            <li key={b.at.toISOString()} className="flex items-start justify-between gap-2">
              <span className="flex min-w-0 flex-col">
                <span className="tabular-nums">
                  <span className="mr-1.5 inline-flex rounded border border-line-strong px-1.5 text-[11px] font-bold text-ink-muted">
                    {b.source === "api" ? "自動" : "CSV"}
                  </span>
                  {formatDateTime(b.at)}
                  {b.byName && <span className="text-ink-muted">（{b.byName}）</span>}
                </span>
                {b.status === "applied" && (
                  <span className="text-xs text-ink-muted tabular-nums">
                    新規{formatQuantity(b.addCount)}{unit}・更新{formatQuantity(b.changeCount)}{unit}
                    {b.deleteCount > 0 && `・0にする${formatQuantity(b.deleteCount)}${unit}`}
                  </span>
                )}
              </span>
              {b.status === "applied" ? <Badge tone="success">登録</Badge> : <Badge tone="danger">失敗</Badge>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
