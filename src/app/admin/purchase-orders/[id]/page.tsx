import { notFound } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity, formatYen } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { SEND_METHODS, calcPoTotals, canOperate, type PoStatus } from "@/utils/purchaseOrderRules";
import { currentRounding, getCompanySettings } from "@/utils/invoicesServer";
import { defaultExpectedDate, getPurchaseOrder, supplierContactWarning } from "@/utils/purchaseOrdersAdmin";
import { Alert } from "@/components/Alert";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { buttonClassName } from "@/components/Button";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { cancelDraftAction, closeOrderAction, markOrderedAction, saveDraftAction } from "../actions";
import { PoStatusBadge } from "../PoStatusBadge";
import { PoDraftForm, PoOrderForm } from "./PoForms";

const td = "px-3 py-2";

// 手順の帯(02 G06 の見直し)。done: 済んだ段階の数、current: 今の段階(複数のときもある)
const STEPS = ["下書きを直す", "発注書を印刷して送る", "発注したことを記録", "入荷（検収で数を入れる）"];
const stepState = (status: PoStatus): { done: number; current: number[] } | null =>
  status === "draft"
    ? { done: 0, current: [0, 1] }
    : status === "ordered" || status === "partially_received"
      ? { done: 3, current: [3] }
      : status === "received"
        ? { done: 4, current: [] }
        : null;

// 次にすることの説明
const NEXT_TEXT: Record<PoStatus, string> = {
  draft: "数・単価を直して保存し、発注書を印刷して仕入先へ送ってください。送ったら「発注したことを記録」を押します。",
  ordered: "届くのを待っています。届いたら、検収（C-02）で入荷した数を入れます。届かない分があれば「残りを打ち切る」を使います。",
  partially_received: "一部が届いています。残りが届いたら、検収（C-02）で数を入れます。届かない分があれば「残りを打ち切る」を使います。",
  received: "すべて届きました。することはありません。",
  closed: "残りを打ち切りました。することはありません。",
  cancelled: "取消しました。することはありません。",
};

// G06 発注の詳細(下書きの編集・発注の記録)(A-03 EV-09・EV-12〜EV-15。2026-12-22 に 02 の「G06 の見直し」の形にした)
export default async function PurchaseOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  await requireAccess("sales", `/admin/purchase-orders/${id}`);
  const po = await getPurchaseOrder(id);
  if (!po) notFound();
  const today = todayJST();
  const draft = po.status === "draft";
  const company = await getCompanySettings();
  // 税率ごとの小計と消費税(0.4。画面の表示)
  const totals = calcPoTotals(po.lines, currentRounding(company));
  const contactWarning = supplierContactWarning(po);
  const openQty = po.lines.reduce((s, l) => s + Math.max(0, l.quantity - l.receivedQty), 0);
  const zeroLines = po.lines.filter((l) => l.unitPrice === 0).map((l) => l.lineNo);
  const steps = stepState(po.status);

  // 記録の流れ(作成 → 発注 → 打ち切り／取消)
  const history = [
    `${formatDateTime(po.createdAt)} 作成（${po.createdByName ?? "−"}）`,
    ...(po.orderedAt ? [`${formatDateTime(po.orderedAt)} 発注（${po.orderedByName ?? "−"}）`] : []),
    ...(po.closedAt ? [`${formatDateTime(po.closedAt)} 打ち切り（${po.closedByName ?? "−"}）`] : []),
    ...(po.cancelledAt ? [`${formatDateTime(po.cancelledAt)} 取消（${po.cancelledByName ?? "−"}）`] : []),
  ];
  const flag = (k: string) => typeof sp[k] === "string";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">発注 {po.orderNo}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <PoStatusBadge status={po.status} />
        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-primary">{po.supplier.name}</span>
        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-primary">
          {po.source === "suggestion" ? `提案から作成${po.runCreatedAt ? `（${formatDateTime(po.runCreatedAt)} の計算）` : ""}` : "手で作成"}
        </span>
        {po.orderDate && (
          <span className="text-ink-muted">
            発注日 {formatDateShort(po.orderDate)}
            {po.sendMethod && `（${SEND_METHODS[po.sendMethod]}）`}
          </span>
        )}
        {po.expectedDate && <span className="text-ink-muted">入荷予定 {formatDateShort(po.expectedDate)}</span>}
      </div>

      {/* 手順の帯 */}
      {steps ? (
        <ol className="flex flex-wrap items-center gap-y-2 rounded-lg border border-line bg-surface px-4 py-3" aria-label="発注の手順">
          {STEPS.map((t, i) => {
            const done = i < steps.done;
            const on = steps.current.includes(i);
            return (
              <li key={t} className="flex min-w-[200px] flex-1 items-center gap-2" aria-current={on ? "step" : undefined}>
                <span
                  className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                    done ? "bg-success text-white" : on ? "bg-primary text-white" : "border-2 border-line bg-surface text-ink-muted"
                  }`}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span className={`text-sm ${on ? "font-bold text-primary" : done ? "text-success" : "text-ink-muted"}`}>{t}</span>
                {i < STEPS.length - 1 && <span className={`mx-2 h-0.5 flex-1 ${done ? "bg-success" : "bg-line"}`} aria-hidden="true" />}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-ink-muted">
          この発注は{po.status === "cancelled" ? "取消しました" : "残りを打ち切りました"}。
        </p>
      )}

      {flag("created") && <Alert tone="success">発注の下書きを作りました。</Alert>}
      {flag("ordered") && <Alert tone="success">発注したことを記録しました。</Alert>}
      {flag("cancelled") && <Alert tone="success">取消しました。</Alert>}
      {flag("closed") && <Alert tone="success">残りを打ち切りました。</Alert>}
      {flag("error") && <Alert tone="error">今の状態ではこの操作はできません。</Alert>}
      {zeroLines.length > 0 && draft && (
        <Alert tone="error">
          単価が0の行があります（{zeroLines.map((n) => `${n}行目`).join("・")}）。単価を入れて保存するまで「発注したことを記録」はできません。
        </Alert>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {/* 左: 明細 */}
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
              <span>明細</span>
              <span className="text-xs font-normal opacity-90">単価・金額は円・税抜</span>
            </h2>
            <div className="p-5">
              {draft ? (
                <PoDraftForm
                  action={saveDraftAction.bind(null, po.id)}
                  lines={po.lines}
                  initial={{ expected_date: po.expectedDate ?? "", note: po.note ?? "", internal_note: po.internalNote ?? "" }}
                />
              ) : (
                <div className="flex flex-col gap-3">
                  <div className={TABLE_SCROLL_BOX}>
                    <table className="w-full text-sm">
                      <thead className="text-left">
                        <tr>
                          <th className={`${TABLE_HEAD_CELL} text-right`}>行</th>
                          <th className={TABLE_HEAD_CELL}>コード</th>
                          <th className={TABLE_HEAD_CELL}>仕入先の品番</th>
                          <th className={TABLE_HEAD_CELL}>商品名</th>
                          <th className={`${TABLE_HEAD_CELL} text-right`}>発注数</th>
                          <th className={`${TABLE_HEAD_CELL} text-right`}>単価</th>
                          <th className={`${TABLE_HEAD_CELL} text-right`}>税率</th>
                          <th className={`${TABLE_HEAD_CELL} text-right`}>金額</th>
                          <th className={`${TABLE_HEAD_CELL} text-right`}>入荷済</th>
                        </tr>
                      </thead>
                      <tbody>
                        {po.lines.map((l) => (
                          <tr key={l.id} className={TABLE_BODY_ROW}>
                            <td className={`${td} text-right tabular-nums`}>{l.lineNo}</td>
                            <td className={`${td} tabular-nums`}>{l.productCode}</td>
                            <td className={td}>{l.supplierItemCode ?? "−"}</td>
                            <td className={td}>{l.productName}</td>
                            <td className={`${td} text-right tabular-nums`}>{formatQuantity(l.quantity)}</td>
                            <td className={`${td} text-right tabular-nums`}>{formatQuantity(l.unitPrice)}</td>
                            <td className={`${td} text-right tabular-nums`}>{l.taxRate}％</td>
                            <td className={`${td} text-right tabular-nums`}>{formatQuantity(l.amount)}</td>
                            <td className={`${td} text-right tabular-nums ${l.receivedQty >= l.quantity ? "text-success" : ""}`}>
                              {formatQuantity(l.receivedQty)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {po.note && <p className="text-sm">仕入先への連絡: {po.note}</p>}
                  {po.internalNote && <p className="text-sm text-ink-muted">社内のメモ: {po.internalNote}</p>}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* 右: 金額・次にすること・仕入先・記録 */}
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3 lg:max-w-[360px]">
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm tabular-nums">
            <h2 className="font-bold">金額</h2>
            <div className="flex justify-between">
              <span>小計（税抜）</span>
              <b>{formatYen(totals.subtotal)}</b>
            </div>
            <div className="flex justify-between text-ink-muted">
              <span>消費税{totals.byRate.length > 0 && `（${totals.byRate.map((r) => `${r.rate}％対象`).join("・")}）`}</span>
              <span>{formatYen(totals.tax)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-2 text-lg">
              <b>合計（税込）</b>
              <b>{formatYen(totals.total)}</b>
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-[#C9D5E8] border-l-4 border-l-primary bg-primary-soft p-4">
            <h2 className="font-bold text-primary">次にすること</h2>
            <p className="text-sm leading-relaxed">{NEXT_TEXT[po.status]}</p>
            {canOperate(po.status, "print") && (
              // EV-12 発注書は新しいタブで開く
              <a href={`/admin/purchase-orders/${po.id}/print`} target="_blank" rel="noopener" className={buttonClassName("secondary")}>
                発注書を印刷
              </a>
            )}
            {canOperate(po.status, "print") && contactWarning && <Alert tone="warning">{contactWarning}</Alert>}
            {canOperate(po.status, "order") && (
              <PoOrderForm
                action={markOrderedAction.bind(null, po.id)}
                disabled={zeroLines.length > 0}
                initial={{ order_date: today, expected_date: po.expectedDate ?? defaultExpectedDate(po, today), send_method: po.supplier.orderMethod ?? "fax" }}
              />
            )}
            {(canOperate(po.status, "cancel") || canOperate(po.status, "close")) && (
              <div className="border-t border-[#C9D5E8] pt-3">
                {canOperate(po.status, "cancel") && (
                  <form action={cancelDraftAction.bind(null, po.id)}>
                    <ConfirmSubmitButton pendingText="取消中…" confirmMessage={`${po.orderNo} を取消してよいですか？`}>
                      この下書きを取消
                    </ConfirmSubmitButton>
                  </form>
                )}
                {canOperate(po.status, "close") && (
                  <form action={closeOrderAction.bind(null, po.id)}>
                    <ConfirmSubmitButton pendingText="処理中…" confirmMessage={`まだ届いていない ${openQty}個を、届かないものとして扱います。よろしいですか？`}>
                      残りを打ち切る
                    </ConfirmSubmitButton>
                  </form>
                )}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="mb-1 font-bold">仕入先</h2>
            <b>{po.supplier.name}</b>
            {po.supplier.fax && <span>FAX {po.supplier.fax}</span>}
            {po.supplier.email && <span className="break-all">メール {po.supplier.email}</span>}
            {po.supplier.phone && <span>電話 {po.supplier.phone}</span>}
            <span className="text-ink-muted">
              リードタイム {po.supplier.leadTimeDays !== null ? `${po.supplier.leadTimeDays}日` : "未登録"}
              {po.supplier.orderMethod && po.supplier.orderMethod in SEND_METHODS
                ? `・${SEND_METHODS[po.supplier.orderMethod as keyof typeof SEND_METHODS]}で発注`
                : ""}
            </span>
          </section>

          <section className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4 text-xs text-ink-muted">
            <h2 className="mb-1 text-sm font-bold text-ink">記録</h2>
            {history.map((h) => (
              <span key={h}>{h}</span>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}
