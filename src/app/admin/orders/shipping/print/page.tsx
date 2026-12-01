import { requireAccess } from "@/utils/auth";
import { SHOP_LABELS } from "@/utils/crossmall/types";
import { formatDate, formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { SLIP_TYPES } from "@/utils/shippingRules";
import { PICKING_URL, SHIPPING_URL, getPickingList } from "@/utils/shipments";
import { InvoiceSheetStyle } from "@/components/InvoiceSheetStyle";
import { PrintButton } from "@/components/PrintButton";

// G04 ピッキングリスト(印刷用)(B-02 03 EV-13)。出荷待ちの注文の、商品ごとの合計と、注文ごとの明細。A4縦。
// 紙の見た目は請求書(E-05 G03)と同じ InvoiceSheetStyle を使う。管理画面の左メニューは出さない(/print で終わるパス)。
// 棚の場所は商品マスタに無いため出さない(商品コード順。【仮】B-02-仮-31)
export default async function PickingPrintPage() {
  await requireAccess("orders", PICKING_URL);
  const { shipments, totals } = await getPickingList();

  return (
    <main className="iv-root">
      <InvoiceSheetStyle />
      <div className="iv-toolbar print:hidden">
        <a href={SHIPPING_URL} className="text-sm font-bold text-primary hover:underline">
          ← 出荷指示へ戻る
        </a>
        <span className="text-xs text-ink-muted">ブラウザの印刷で「A4・縦」を選んでください。</span>
        <PrintButton />
      </div>
      {shipments.length === 0 ? (
        <p className="iv-empty">出荷待ちの注文はありません。</p>
      ) : (
        <section className="iv-paper">
          <div className="iv-head">
            <h1>ピッキングリスト</h1>
            <div className="iv-small">
              {formatDate(todayJST())}
              <br />
              出荷待ち {formatQuantity(shipments.length)}件
            </div>
          </div>

          <h2 className="iv-lead">商品ごとの合計（商品コード順）</h2>
          <table className="iv-table">
            <thead>
              <tr>
                <th>商品コード</th>
                <th>商品名</th>
                <th className="r">数</th>
                <th className="r">注文数</th>
                <th>確認</th>
              </tr>
            </thead>
            <tbody>
              {totals.map((t) => (
                <tr key={`${t.productCode}-${t.optionText ?? ""}`}>
                  <td className="nw">{t.productCode}</td>
                  <td>
                    {t.productName}
                    {t.optionText ? `（${t.optionText}）` : ""}
                  </td>
                  <td className="r">{formatQuantity(t.quantity)}</td>
                  <td className="r">{formatQuantity(t.orderCount)}</td>
                  <td>□</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className="iv-lead">注文ごと（お届け希望日の近い順）</h2>
          <table className="iv-table">
            <thead>
              <tr>
                <th>希望日</th>
                <th>販路・番号</th>
                <th>届け先</th>
                <th>商品</th>
                <th>送り状</th>
                <th>確認</th>
              </tr>
            </thead>
            <tbody>
              {shipments.map((s) => (
                <tr key={s.id}>
                  <td className="nw">{s.requestedDeliveryDate ? formatDateShort(s.requestedDeliveryDate) : "指定なし"}</td>
                  <td className="nw">
                    {SHOP_LABELS[s.shop]} {s.shopOrderNo ?? s.crossmallOrderNo}
                  </td>
                  <td>{s.shipName || s.customerName}</td>
                  <td>
                    {s.items.map((i) => (
                      <div key={i.lineNo}>
                        {i.productCode} {i.productName}
                        {i.optionText ? `（${i.optionText}）` : ""} ×{formatQuantity(i.quantity)}
                      </div>
                    ))}
                  </td>
                  <td className="nw">{SLIP_TYPES[s.slipType].label}</td>
                  <td>□</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}
