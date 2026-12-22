import Link from "next/link";
import { canAccess, requireAccess } from "@/utils/auth";
import { formatDate, formatDateTime, formatQuantity, formatYen } from "@/utils/format";
import { getOrderWithItems } from "@/utils/orders";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL } from "@/components/tableStyle";
import { OrderExceptionPanel } from "../exceptions/OrderExceptionPanel";
import { ShopLabel, StatusPill } from "../OrderBadges";

const PAYMENT_STATUS_LABELS = { paid: "支払済み", unpaid: "未払い", unknown: "支払の状態は不明" } as const;

// 郵便番号の表示(7桁なら 123-4567)
const postal = (code: string | null) => (code && /^\d{7}$/.test(code) ? `〒${code.slice(0, 3)}-${code.slice(3)}` : code ? `〒${code}` : "");

// G02 受注の詳細(B-01 EV-02)。この画面では注文を直せない(CROSS MALL 側で直して取り込み直す)
// 2026-12-22 管理画面の形の基準: 見出しに注文番号・販路・状態、左に注文の中身(藍の帯)と注文者・届け先、右に例外・支払と出荷
export default async function OrderDetailPage({ params }: PageProps<"/admin/orders/[id]">) {
  const { id } = await params;
  // 手順1
  const me = await requireAccess("orders", `/admin/orders/${id}`);
  // 0.6 追記: 「この商品を登録」は商品マスタの権限がある人にだけ出す
  const canRegisterProduct = canAccess(me.roles, "products");

  // 手順2
  const order = await getOrderWithItems(id);
  if (!order) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="error">
          この注文は見つかりません。<Link href="/admin/orders" className="font-bold underline">受注の一覧へ</Link>
        </Alert>
      </div>
    );
  }
  // 手順3: この注文の例外は、B-02 の例外の対応欄(OrderExceptionPanel。B-02 02 G02)で出す

  const rows: [string, React.ReactNode][] = [
    [
      "注文者",
      <>
        {order.customerName}
        {order.customerKana && <span className="text-ink-muted">（{order.customerKana}）</span>}
        <span className="block text-ink-muted tabular-nums">
          {[order.customerPhone, order.customerEmail].filter(Boolean).join("　") || "−"}
        </span>
      </>,
    ],
    [
      "届け先",
      <>
        {order.shipName}
        <span className="block text-ink-muted tabular-nums">
          {postal(order.shipPostalCode)} {order.shipPrefecture ?? ""}
          {order.shipAddress1 ?? ""} {order.shipAddress2 ?? ""}
        </span>
        {order.shipPhone && <span className="block text-ink-muted tabular-nums">{order.shipPhone}</span>}
      </>,
    ],
    ["希望日", order.requestedDeliveryDate ? formatDate(order.requestedDeliveryDate) : "−"],
    ["備考", <span key="note" className="whitespace-pre-wrap">{order.customerNote ?? "−"}</span>],
  ];
  const sums: [string, number][] = [
    ["商品", order.subtotal],
    ["送料", order.shippingFee],
    ["値引", order.discount],
    ["税", order.tax],
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* 見出し: 注文番号・販路・状態 */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold tabular-nums">受注 {order.shopOrderNo ?? order.crossmallOrderNo}</h1>
          <ShopLabel shop={order.shop} />
          <StatusPill status={order.crossmallStatus} cancelled={order.isCancelled} />
        </div>
        <p className="text-sm text-ink-muted tabular-nums">
          注文日時 {formatDateTime(order.orderedAt)}　CROSS MALL受注番号 {order.crossmallOrderNo}　最後の取り込み {formatDateTime(order.updatedAt)}
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        {/* 主役: 注文の中身 */}
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
              <span>注文の中身</span>
              <span className="text-xs font-normal opacity-90">{formatQuantity(order.items.length)}行</span>
            </h2>
            <div className="flex flex-col gap-3 p-5">
              <div className="overflow-x-auto rounded-lg border border-line bg-surface">
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>No</th>
                      <th className={TABLE_HEAD_CELL}>商品コード</th>
                      <th className={TABLE_HEAD_CELL}>商品名・選択項目</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>数量</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>単価（円）</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>金額（円）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((i) => (
                      <tr key={i.lineNo} className={`${TABLE_BODY_ROW} align-top`}>
                        <td className="px-3 py-2 text-right tabular-nums">{i.lineNo}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {i.productCode}
                          {/* 商品マスタに無い商品コード(CH-08) */}
                          {!i.productId && (
                            <span className="ml-1">
                              <Badge tone="warning">⚠未登録</Badge>
                            </span>
                          )}
                          {/* 0.6 追記: 商品コードと商品名を入れた状態で、商品の新規登録(CMN-02 G05)を開く */}
                          {!i.productId && canRegisterProduct && (
                            <Link
                              href={`/admin/products/new?${new URLSearchParams({ code: i.productCode, name: i.productName })}`}
                              className="mt-1 block text-xs font-bold text-primary underline"
                            >
                              この商品を登録
                            </Link>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {i.productName}
                          {i.optionText && <p className="text-ink-muted">{i.optionText}</p>}
                          {i.hasCustomization && (
                            <p className="mt-0.5">
                              <span className="inline-flex rounded border border-accent px-1.5 text-[11px] font-bold text-[#A8361F]">名入れ</span>{" "}
                              {i.customizationText ?? ""}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(i.quantity)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(i.unitPrice)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(i.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* 合計 */}
              <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1 text-sm tabular-nums">
                {sums.map(([label, v]) => (
                  <span key={label} className="text-ink-muted">
                    {label} {formatYen(v)}
                  </span>
                ))}
                <span className="text-lg font-bold">合計 {formatYen(order.total, "included")}</span>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-lg border border-line bg-surface text-sm">
            <h2 className="border-b border-line bg-canvas px-5 py-2.5 font-bold">注文者・届け先</h2>
            <dl className="px-5 py-1">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[6rem_1fr] gap-2 border-b border-line py-2 last:border-b-0">
                  <dt className="text-ink-muted">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <details className="rounded-lg border border-line bg-surface p-4 text-sm">
            <summary className="cursor-pointer font-bold">取り込んだ元のデータを見る</summary>
            <pre className="mt-2 overflow-x-auto text-xs whitespace-pre-wrap break-all">{JSON.stringify(order.rawRow, null, 2)}</pre>
          </details>
        </div>

        {/* 脇: 例外・支払と出荷・注意 */}
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <OrderExceptionPanel orderId={order.id} />
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">支払と出荷</h2>
            <dl className="flex flex-col gap-1.5">
              <div className="flex justify-between gap-2">
                <dt className="text-ink-muted">支払</dt>
                <dd className="text-right">
                  {order.paymentMethod ?? "−"}
                  <span className="block text-xs text-ink-muted">{PAYMENT_STATUS_LABELS[order.paymentStatus]}</span>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-ink-muted">出荷日</dt>
                <dd className="tabular-nums">{order.shippedOn ? formatDate(order.shippedOn) : "まだ出荷していません"}</dd>
              </div>
            </dl>
          </section>
          <p className="rounded-lg border border-line bg-canvas p-3 text-xs text-ink-muted">
            この画面では注文を直せません。CROSS MALL で直してから、取り込み直してください（自動、または受注CSVの取り込み）。
          </p>
        </aside>
      </div>
    </div>
  );
}
