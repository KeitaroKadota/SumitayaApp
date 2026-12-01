import { fullName, requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import { STOCKTAKE_COUNT_URL, STOCKTAKE_STATUS_LABELS, listCountItems } from "@/utils/stocktake";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { BackLink } from "@/components/LinkButton";
import { StaffHeader } from "@/components/StaffHeader";
import { recordCountAction } from "./actions";
import { CountForm } from "./CountForm";

// G02 数える(スマホ。B-04 02 G02、03 EV-02)。帳簿の数は画面に渡さない(CH-03)
export default async function StocktakePage() {
  const me = await requireAccess("inventory", STOCKTAKE_COUNT_URL);
  let items: Awaited<ReturnType<typeof listCountItems>> | null = null;
  try {
    items = await listCountItems();
  } catch (e) {
    console.error("棚卸の対象を読めませんでした:", e instanceof Error ? e.message : e);
  }

  return (
    <>
      <StaffHeader name={fullName(me)} />
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
        <div>
          <BackLink href="/" label="ホームへ" />
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold">棚卸</h1>
          {items && <p className="text-sm text-ink-muted tabular-nums">残り {formatQuantity(items.planned.length)}品</p>}
        </div>
        {!items ? (
          <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
        ) : items.planned.length === 0 && items.done.length === 0 ? (
          <EmptyState message="数える商品はまだありません。" />
        ) : (
          <>
            {items.planned.length === 0 && <Alert tone="success">今週の分は全部数え終わりました。</Alert>}
            <ul className="flex flex-col gap-3">
              {items.planned.map((it) => (
                <li key={it.id} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
                  <div className="flex flex-col gap-1">
                    <p className="font-bold break-words">
                      {it.productName}（{it.productCode}）
                    </p>
                    <p className="text-xs text-ink-muted">{formatDateShort(it.roundStart)}の週</p>
                    {it.allocatedQuantity !== null && it.allocatedQuantity > 0 && (
                      <p className="text-sm">出荷待ち {formatQuantity(it.allocatedQuantity)}個を含めて数えてください</p>
                    )}
                    {it.stockStale && (
                      <p className="text-sm text-warning">
                        ⚠ 在庫は {it.stockSyncedAt ? `${formatDateTime(it.stockSyncedAt)} 時点` : "まだ取り込まれていない"}の値です
                      </p>
                    )}
                  </div>
                  <CountForm id={it.id} action={recordCountAction.bind(null, it.id)} />
                </li>
              ))}
            </ul>
            {items.done.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-bold text-ink-muted">済み</h2>
                <ul className="flex flex-col gap-1">
                  {items.done.map((it) => (
                    <li key={it.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 break-words">{it.productName}</span>
                      <Badge tone={it.status === "adjusted" ? "warning" : "success"}>{STOCKTAKE_STATUS_LABELS[it.status]}</Badge>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </>
  );
}
