import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { SHOP_LABELS } from "@/utils/crossmall/types";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import { toDateJST } from "@/utils/jst";
import { orderUrl } from "@/utils/orderExceptions";
import { SHIPMENT_STATUSES, SHIPPING_RULES, SLIP_TYPES, isShipmentStatus, type ShipmentStatus } from "@/utils/shippingRules";
import { PICKING_URL, SHIPPING_URL, countShipments, listShipments, type ShipmentView } from "@/utils/shipments";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { BackLink, LinkButton } from "@/components/LinkButton";
import { SubmitButton } from "@/components/SubmitButton";
import { reallocateShipments } from "./actions";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

const TABS: ShipmentStatus[] = ["allocated", "short", "shipped", "cancelled"];
const TIME_LABELS: Record<string, string> = { "0812": "午前中", "1416": "14〜16時", "1618": "16〜18時", "1820": "18〜20時", "1921": "19〜21時" };
const SUBMIT_URL = `${SHIPPING_URL}/submit`;

function Items({ s, showStock }: { s: ShipmentView; showStock: boolean }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {s.items.map((i) => (
        <li key={i.lineNo}>
          <span className="tabular-nums">{i.productCode}</span> {i.productName}
          {i.optionText && <span className="text-ink-muted">（{i.optionText}）</span>}
          <span className="font-bold tabular-nums"> ×{formatQuantity(i.quantity)}</span>
          {showStock && (
            <span className="ml-2 text-xs text-ink-muted tabular-nums">
              {i.stock === null
                ? "在庫の記録なし"
                : i.stock >= SHIPPING_RULES.unmanagedStockMin
                  ? "在庫を管理していない商品"
                  : `在庫 ${formatQuantity(i.stock)}・売れる在庫 ${formatQuantity(i.sellable ?? 0)}`}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function OrderCell({ s }: { s: ShipmentView }) {
  return (
    <>
      {SHOP_LABELS[s.shop]}{" "}
      <Link href={orderUrl(s.orderId)} className="font-bold text-primary hover:underline">
        {s.shopOrderNo ?? s.crossmallOrderNo}
      </Link>
      <div className="text-xs text-ink-muted">注文 {formatDateShort(toDateJST(s.orderedAt))}</div>
    </>
  );
}

// G03 出荷指示(B-02 03 EV-12)。状態は URL の ?status= で持つ(既定は出荷待ち)。
// 引当は「このシステムの中で確保した数」を持つだけで、CROSS MALL の在庫・注文は変えない(B-02 01 10章)
export default async function ShippingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // 手順1
  await requireAccess("orders", SHIPPING_URL);
  const params = await searchParams;
  const statusParam = str(params.status);
  const status: ShipmentStatus = isShipmentStatus(statusParam) ? statusParam : "allocated";

  // 手順2
  const [counts, items] = await Promise.all([countShipments(), listShipments(status)]);

  // 結果のメッセージ
  const allocated = str(params.allocated);
  const [nAlloc, nShort, nReleased] = allocated.split(",").map(Number);
  const shipped = str(params.shipped);
  const error = str(params.error);

  const countOf: Record<ShipmentStatus, string> = {
    allocated: `${formatQuantity(counts.allocated)}件`,
    short: `${formatQuantity(counts.short)}件`,
    shipped: `今日 ${formatQuantity(counts.shippedToday)}件`,
    cancelled: "直近7日",
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <BackLink href="/admin/orders" label="受注の一覧へ" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">出荷指示</h1>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={PICKING_URL}>ピッキングリストを印刷</LinkButton>
          <form action={reallocateShipments}>
            <SubmitButton variant="secondary" pendingText="引き当てています…">
              引き当て直す
            </SubmitButton>
          </form>
        </div>
      </div>
      <p className="text-sm text-ink-muted">
        例外の無い注文（例外を対応済みにした注文を含む。スクロール360から出す注文は除く）の在庫を、お届け希望日の近い順に確保し、出荷指示を作ります。
        受注・在庫のCSVを取り込んだときと毎朝、自動で行います。確保は「このシステムの中の印」で、CROSS MALL の在庫は変えません。
        出荷済みにした分は、次に在庫のCSVを取り込むまで「確保済み」に数えます。
      </p>

      {allocated && allocated !== "failed" && Number.isFinite(nAlloc) && (
        <Alert tone="success">
          新しく{formatQuantity(nAlloc)}件を確保しました（在庫不足 {formatQuantity(nShort || 0)}件・引当を解いた {formatQuantity(nReleased || 0)}件）。
        </Alert>
      )}
      {allocated === "failed" && <Alert tone="error">引き当てられませんでした。時間をおいてもう一度お試しください。</Alert>}
      {shipped && <Alert tone="success">{formatQuantity(Number(shipped) || 0)}件を出荷済みにしました。</Alert>}
      {error === "none_selected" && <Alert tone="error">出荷待ちの注文を1件以上選んでください。</Alert>}
      {error === "address" && (
        <Alert tone="error">
          届け先（名前・郵便番号・住所・電話）がそろっていない注文が {formatQuantity(Number(str(params.n)) || 0)}件あるため、送り状のCSVを出力できません。
          その注文の選択を外すか、CROSS MALL の受注CSVに届け先の列を含めて取り込み直してください。
        </Alert>
      )}
      {error === "bad_request" && <Alert tone="error">もう一度操作してください。</Alert>}

      <nav className="flex flex-wrap gap-2" aria-label="状態">
        {TABS.map((t) => (
          <Link
            key={t}
            href={t === "allocated" ? SHIPPING_URL : `${SHIPPING_URL}?status=${t}`}
            aria-current={t === status ? "page" : undefined}
            className={buttonClassName(t === status ? "primary" : "secondary")}
          >
            {SHIPMENT_STATUSES[t]}（{countOf[t]}）
          </Link>
        ))}
      </nav>

      {items.length === 0 ? (
        <EmptyState
          message={
            status === "allocated"
              ? "出荷待ちの注文はありません。"
              : status === "short"
                ? "在庫が足りない注文はありません。"
                : "直近7日の記録はありません。"
          }
        />
      ) : status === "allocated" ? (
        <form method="post" action={SUBMIT_URL} className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left">
                <tr>
                  <th className="px-3 py-2">選ぶ</th>
                  <th className="px-3 py-2">希望日</th>
                  <th className="px-3 py-2">販路・番号</th>
                  <th className="px-3 py-2">届け先</th>
                  <th className="px-3 py-2">商品</th>
                  <th className="px-3 py-2">送り状</th>
                </tr>
              </thead>
              <tbody>
                {items.map((s) => {
                  const noAddress = !s.shipName.trim() || !s.shipPostalCode || !s.shipAddress1 || !s.shipPhone;
                  return (
                    <tr key={s.id} className="border-b border-line align-top last:border-b-0 hover:bg-canvas">
                      <td className="px-3 py-2">
                        <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            name="shipment_id"
                            value={s.id}
                            defaultChecked
                            className="size-5 accent-primary"
                            aria-label={`${s.shopOrderNo ?? s.crossmallOrderNo} を選ぶ`}
                          />
                        </label>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                        {s.requestedDeliveryDate ? formatDateShort(s.requestedDeliveryDate) : "指定なし"}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        <OrderCell s={s} />
                      </td>
                      <td className="px-3 py-2">
                        {s.shipName || s.customerName}
                        {noAddress && (
                          <div>
                            <Badge tone="warning">届け先がそろっていません</Badge>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Items s={s} showStock={false} />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {SLIP_TYPES[s.slipType].label}
                        {s.deliveryTimeCode && <div className="text-xs">{TIME_LABELS[s.deliveryTimeCode] ?? s.deliveryTimeCode}</div>}
                        {s.csvExportedAt && (
                          <div>
                            <Badge tone="success">CSV出力済み（{formatQuantity(s.csvExportCount)}回）</Badge>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" name="intent" value="csv" className={buttonClassName("primary")}>
              送り状のCSVを出力する
            </button>
            <ConfirmSubmitButton
              name="intent"
              value="shipped"
              variant="secondary"
              pendingText="保存しています…"
              confirmMessage="選んだ注文を出荷済みにします。よろしいですか？（CROSS MALL の出荷の処理は、いままでどおり CROSS MALL で行ってください）"
            >
              出荷済みにする
            </ConfirmSubmitButton>
          </div>
          <p className="text-xs text-ink-muted">
            送り状のCSVはロジデンEX に取り込む形（Shift_JIS）で出力します。出力した後、この画面を読み込み直すと「CSV出力済み」が付きます。
            列の並びは仮の形です（ロジデンEX の取り込みの見本で直します）。
          </p>
        </form>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-canvas text-left">
              <tr>
                <th className="px-3 py-2">{status === "short" ? "希望日" : "日時"}</th>
                <th className="px-3 py-2">販路・番号</th>
                <th className="px-3 py-2">注文者</th>
                <th className="px-3 py-2">商品</th>
                <th className="px-3 py-2">{status === "short" ? "理由" : status === "shipped" ? "出荷した人" : "理由"}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id} className="border-b border-line align-top last:border-b-0 hover:bg-canvas">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    {status === "short"
                      ? s.requestedDeliveryDate
                        ? formatDateShort(s.requestedDeliveryDate)
                        : "指定なし"
                      : formatDateTime((s.shippedAt ?? s.cancelledAt)!)}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    <OrderCell s={s} />
                  </td>
                  <td className="px-3 py-2">{s.customerName}</td>
                  <td className="px-3 py-2">
                    <Items s={s} showStock={status === "short"} />
                  </td>
                  <td className="px-3 py-2">
                    {status === "short" && (
                      <>
                        <Badge tone="danger">在庫不足</Badge> {s.shortReason}
                      </>
                    )}
                    {status === "shipped" && (s.shippedByName ?? "CROSS MALL で出荷済み")}
                    {status === "cancelled" && s.cancelReason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.length >= SHIPPING_RULES.listLimit && (
        <p className="text-sm text-ink-muted">先頭の{formatQuantity(SHIPPING_RULES.listLimit)}件だけを表示しています。</p>
      )}
    </div>
  );
}
