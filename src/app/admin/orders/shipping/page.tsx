import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import { toDateJST } from "@/utils/jst";
import { orderUrl } from "@/utils/orderExceptions";
import { SHIPMENT_STATUSES, SHIPPING_RULES, SLIP_TYPES, isShipmentStatus, type ShipmentStatus } from "@/utils/shippingRules";
import { PICKING_URL, SHIPPING_URL, countShipments, listShipments, type ShipmentView } from "@/utils/shipments";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { ShopLabel } from "../OrderBadges";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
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
      <ShopLabel shop={s.shop} />{" "}
      <Link href={orderUrl(s.orderId)} className="font-bold text-primary hover:underline">
        {s.shopOrderNo ?? s.crossmallOrderNo}
      </Link>
      <div className="text-xs text-ink-muted">注文 {formatDateShort(toDateJST(s.orderedAt))}</div>
    </>
  );
}

// G03 出荷指示(B-02 03 EV-12)。状態は URL の ?status= で持つ(既定は出荷待ち)。
// 2026-12-22 G03 の見直し(案2): タイル3つ、作業の順の帯(1 印刷 → 2 送り状 → 3 出荷済み)、藍の帯のカードに下線のタブと共通の表、選んだ注文の操作の帯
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

  const tabHref = (t: ShipmentStatus) => (t === "allocated" ? SHIPPING_URL : `${SHIPPING_URL}?status=${t}`);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">出荷指示</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form action={reallocateShipments}>
            <SubmitButton variant="secondary" pendingText="引き当てています…">
              引き当て直す
            </SubmitButton>
          </form>
          <LinkButton href="/admin/orders/exceptions">例外注文へ</LinkButton>
          <span className="text-xs text-ink-muted">
            受注・在庫を取り込んだときと毎朝、自動で引き当てます（例外の無い注文を、お届け希望日の近い順に。スクロール360の注文は除く）。確保はこのシステムの中の印で、CROSS MALL の在庫は変えません
          </span>
        </div>
      </div>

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

      {/* タイル(押すとそのタブへ) */}
      <div className="flex flex-wrap gap-3">
        <Stat href={tabHref("allocated")} label="出荷待ち" value={`${formatQuantity(counts.allocated)}件`} sub={`うち送り状のCSVを出力済み ${formatQuantity(counts.exportedWaiting)}`} />
        <Stat
          href={tabHref("short")}
          label="在庫が足りない"
          value={`${formatQuantity(counts.short)}件`}
          sub={counts.short > 0 ? `うち商品マスタに無い商品 ${formatQuantity(counts.shortNoMaster)}` : "ありません"}
          danger={counts.short > 0}
        />
        <Stat href={tabHref("shipped")} label="今日 出荷済みにした" value={`${formatQuantity(counts.shippedToday)}件`} sub={`直近7日 ${formatQuantity(counts.shipped7days)}件`} />
      </div>

      {/* 作業の順 */}
      <ol className="flex flex-wrap overflow-hidden rounded-lg border border-line bg-surface">
        {[
          { n: 1, t: "ピッキングリストを印刷", d: "出荷待ちの商品を棚から集める", action: <LinkButton href={PICKING_URL}>印刷する</LinkButton> },
          { n: 2, t: "送り状のCSVを出力", d: "下の表で選んで出力し、ロジデンEX に取り込む", action: null },
          { n: 3, t: "出荷済みにする", d: "下の表で選んで押す。CROSS MALL の出荷の処理は、いままでどおり CROSS MALL で", action: null },
        ].map((st, i) => (
          <li key={st.n} className={`flex min-w-[240px] flex-1 items-start gap-3 px-4 py-3.5 ${i ? "border-l border-line" : ""}`}>
            <span className="inline-flex size-7 flex-none items-center justify-center rounded-full bg-primary font-bold text-white">{st.n}</span>
            <span className="flex flex-col gap-1">
              <b>{st.t}</b>
              <span className="text-xs text-ink-muted">{st.d}</span>
              {st.action && <span className="mt-1">{st.action}</span>}
            </span>
          </li>
        ))}
      </ol>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>出荷指示</span>
          <span className="text-xs font-normal opacity-90">{status === "allocated" || status === "short" ? "お届け希望日の近い順" : "新しい順（直近7日）"}</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態">
          {TABS.map((t) => {
            const current = t === status;
            return (
              <Link
                key={t}
                href={tabHref(t)}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : t === "short" && counts.short > 0 ? "border-transparent text-danger" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {SHIPMENT_STATUSES[t]}
                <span className="text-xs font-normal">{countOf[t]}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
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
          <div className={TABLE_SCROLL_BOX}>
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr>
                  <th className={TABLE_HEAD_CELL}>選ぶ</th>
                  <th className={TABLE_HEAD_CELL}>希望日</th>
                  <th className={TABLE_HEAD_CELL}>販路・番号</th>
                  <th className={TABLE_HEAD_CELL}>届け先</th>
                  <th className={TABLE_HEAD_CELL}>商品</th>
                  <th className={TABLE_HEAD_CELL}>送り状</th>
                </tr>
              </thead>
              <tbody>
                {items.map((s) => {
                  const noAddress = !s.shipName.trim() || !s.shipPostalCode || !s.shipAddress1 || !s.shipPhone;
                  return (
                    <tr key={s.id} className={`${TABLE_BODY_ROW} align-top`}>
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
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-primary-soft px-4 py-3">
            <b className="text-primary">選んだ注文を</b>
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
            出荷済みにした分は、次に在庫のCSVを取り込むまで「確保済み」に数えます。
          </p>
        </form>
      ) : (
        <div className={TABLE_SCROLL_BOX}>
          <table className="w-full text-sm">
            <thead className="text-left">
              <tr>
                <th className={TABLE_HEAD_CELL}>{status === "short" ? "希望日" : "日時"}</th>
                <th className={TABLE_HEAD_CELL}>販路・番号</th>
                <th className={TABLE_HEAD_CELL}>注文者</th>
                <th className={TABLE_HEAD_CELL}>商品</th>
                <th className={TABLE_HEAD_CELL}>{status === "short" ? "理由" : status === "shipped" ? "出荷した人" : "理由"}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id} className={`${TABLE_BODY_ROW} align-top`}>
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
      </section>
    </div>
  );
}

// 数字のタイル(danger のときは赤。押すとそのタブへ)
function Stat({ label, value, sub, danger = false, href }: { label: string; value: string; sub: string; danger?: boolean; href: string }) {
  return (
    <Link
      href={href}
      className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        danger ? "border-danger bg-[#FCEDEA]" : "border-line bg-surface"
      }`}
    >
      <span className={`text-xs ${danger ? "font-bold text-danger" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${danger ? "text-danger" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </Link>
  );
}
