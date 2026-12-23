import Link from "next/link";
import { canAccess, requireAccess } from "@/utils/auth";
import { SHOP_LABELS } from "@/utils/crossmall/types";
import { formatDate, formatDateShort, formatDateTime, formatQuantity, formatYen } from "@/utils/format";
import { UUID_PATTERN } from "@/utils/inquiries";
import { toDateJST, todayJST } from "@/utils/jst";
import { getReturnRequest } from "@/utils/returnRequests";
import {
  RETURN_LIMITS,
  RETURN_REASONS,
  RETURN_STATUSES,
  SHIPPING_PAID_BY,
  canCancelReturn,
  type ReturnStatus,
} from "@/utils/returnRules";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { LinkButton } from "@/components/LinkButton";
import { NumberedBand } from "@/components/NumberedBand";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { cancelReturnAction } from "../actions";
import { RequestTypePill } from "../RequestTypePill";
import { RETURN_STATUS_TONES } from "../returnView";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v : "");
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const ERROR_MESSAGES: Record<string, string> = {
  status: "この返品は取消にできません。",
  reason: "取消の理由を入力してください。",
  reason_long: `取消の理由は${RETURN_LIMITS.cancelReason}文字以内で入力してください。`,
};

// 進み具合(受付 → 返送待ち → 到着)。お断り・取消のときは出さない(状態の札で分かる)
const STEPS = ["受付", "返送待ち", "到着"] as const;
const STEP_INDEX: Partial<Record<ReturnStatus, number>> = { waiting_item: 1, item_arrived: 2 };
function ReturnSteps({ status, waitDays }: { status: ReturnStatus; waitDays: number }) {
  const cur = STEP_INDEX[status];
  if (cur === undefined) return null;
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-sm" aria-label="進み具合">
      {STEPS.map((t, i) => (
        <li key={t} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-ink-muted" aria-hidden="true">→</span>}
          <span
            aria-current={i === cur ? "step" : undefined}
            className={`rounded-full px-3 py-1 ${
              i === cur ? "bg-primary font-bold text-white" : i < cur ? "bg-primary-soft text-primary" : "border border-line text-ink-muted"
            }`}
          >
            {t}
          </span>
        </li>
      ))}
      {status === "waiting_item" && <li className="ml-2 text-ink-muted">受付から{waitDays}日</li>}
    </ol>
  );
}

// D-06 G03 返品の詳細(03 EV-07・EV-10)
export default async function ReturnRequestDetailPage({ params, searchParams }: PageProps<"/admin/inquiries/returns/[id]">) {
  const { id } = await params;
  const me = await requireAccess("inquiries", `/admin/inquiries/returns/${id}`);
  const query = await searchParams;

  // EV-07 手順2: 返品・明細・注文・元の問い合わせ・記録
  const request = UUID_PATTERN.test(id) ? await getReturnRequest(id) : null;
  if (!request) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <LinkButton href="/admin/inquiries/returns">返品の一覧へ</LinkButton>
        </div>
        <Alert tone="error">この返品は見つかりません。</Alert>
      </div>
    );
  }
  const error = ERROR_MESSAGES[str(query.error)];
  const canSeeOrders = canAccess(me.roles, "orders");
  const canMove = canAccess(me.roles, "inventory");
  const waitDays = daysBetween(toDateJST(request.createdAt), todayJST());
  const rowClass = "grid grid-cols-[7.5rem_1fr] gap-x-3 border-b border-line py-2 last:border-b-0";

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G03 の見直し(案1): 進み具合。左に ① 受付の内容 ② 商品、右の脇にこのあとの流れとメモ・記録。取消は下に固定 */}
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold break-words">
            {request.returnNumber} {request.customerName ? `${request.customerName} 様` : ""}
          </h1>
          <RequestTypePill type={request.requestType} />
          <Badge tone={RETURN_STATUS_TONES[request.status]}>{RETURN_STATUSES[request.status]}</Badge>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2">
          <LinkButton href="/admin/inquiries/returns">返品の一覧へ</LinkButton>
          <LinkButton href={`/admin/inquiries/${request.inquiryId}`}>元の問い合わせを開く</LinkButton>
          {canSeeOrders && request.orderId && <LinkButton href={`/admin/orders/${request.orderId}`}>注文を開く</LinkButton>}
        </div>
      </div>
      <ReturnSteps status={request.status} waitDays={waitDays} />

      {str(query.done) === "cancelled" && <Alert tone="success">取消にしました。</Alert>}
      {error && <Alert tone="error">{error}</Alert>}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <NumberedBand n={1} title="受付の内容">
            <div className="text-sm">
              <div className={rowClass}>
                <span className="text-ink-muted">元の問い合わせ</span>
                <span>
                  {formatDate(request.inquiry.receivedAt)} {request.inquiry.customerName ? `${request.inquiry.customerName} 様` : ""}「
                  {request.inquiry.subject ?? "（件名なし）"}」
                </span>
              </div>
              <div className={rowClass}>
                <span className="text-ink-muted">注文</span>
                <span>
                  {request.order
                    ? `${SHOP_LABELS[request.order.shop]} ${request.order.orderNo}（${formatDateShort(request.order.orderedAt)} 注文）`
                    : `${request.orderNumber ?? "−"}（注文データに無し）`}
                </span>
              </div>
              <div className={rowClass}>
                <span className="text-ink-muted">販路</span>
                <span>{request.channel ? SHOP_LABELS[request.channel] : "−"}</span>
              </div>
              <div className={rowClass}>
                <span className="text-ink-muted">理由</span>
                <span>
                  {RETURN_REASONS[request.reason]}
                  {request.reasonNote && `（${request.reasonNote}）`}
                </span>
              </div>
              <div className={rowClass}>
                <span className="text-ink-muted">送料</span>
                <span>{SHIPPING_PAID_BY[request.shippingPaidBy]}</span>
              </div>
              {request.itemArrivedAt && (
                <div className={rowClass}>
                  <span className="text-ink-muted">到着</span>
                  <span>{formatDateTime(request.itemArrivedAt)}</span>
                </div>
              )}
            </div>
          </NumberedBand>

          <NumberedBand n={2} title="商品" right={`${formatQuantity(request.items.length)}点`}>
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={TABLE_HEAD_CELL}>商品</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>数</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>単価（税込）</th>
                    <th className={TABLE_HEAD_CELL}>交換先</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>届いた数</th>
                  </tr>
                </thead>
                <tbody>
                  {request.items.map((i) => (
                    <tr key={i.id} className={TABLE_BODY_ROW}>
                      <td className="px-3 py-2">{i.productName}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(i.quantity)}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{i.unitPrice !== null ? formatYen(i.unitPrice, "included") : "−"}</td>
                      <td className="px-3 py-2">{i.exchangeName ?? "−"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(i.receivedQty ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </NumberedBand>
        </div>

        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 lg:max-w-[360px]">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">このあとの流れ</h2>
            <ul className="flex list-disc flex-col gap-1.5 p-4 pl-8 text-sm leading-relaxed">
              <li>返金・交換の処理そのものは、モール・CROSS MALL の画面で行ってください。</li>
              <li>
                商品が届いたら、スマホの
                {canMove ? (
                  <Link href="/inventory/movements/new" className="font-bold text-primary hover:underline">
                    在庫の増減
                  </Link>
                ) : (
                  <b>在庫の増減</b>
                )}
                の「返品依頼から届いた返品」で受け入れます。状態が<b>到着</b>になり、在庫の数に足されます。
              </li>
            </ul>
          </section>
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">メモ・記録</h2>
            <div className="flex flex-col gap-2 p-4 text-sm">
              <p className="whitespace-pre-wrap break-words">{request.memo ?? "（メモなし）"}</p>
              <p className="border-t border-line pt-2 text-ink-muted">
                {formatDateShort(request.createdAt)} 受付（{request.createdByName ?? "−"}）
                {request.updatedAt.getTime() !== request.createdAt.getTime() &&
                  ` ／ ${formatDateTime(request.updatedAt)} 更新（${request.updatedByName ?? "−"}）`}
              </p>
            </div>
          </section>
        </aside>
      </div>

      {/* EV-10 取消(理由は必須。CH-06)。下に固定の帯 */}
      {canCancelReturn(request.status) && (
        <form
          action={cancelReturnAction.bind(null, request.id)}
          className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-line-strong bg-surface px-4 py-3 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]"
        >
          <label htmlFor="reason" className="text-sm font-bold">
            取消にする
          </label>
          <TextInput
            id="reason"
            name="reason"
            required
            maxLength={RETURN_LIMITS.cancelReason}
            placeholder={`取消の理由（必須・${RETURN_LIMITS.cancelReason}文字まで。メモに残します）`}
            className="w-96 max-w-full"
          />
          <ConfirmSubmitButton confirmMessage="この返品を取消にしてよいですか？元に戻せません。" pendingText="保存中…">
            取消にする
          </ConfirmSubmitButton>
          <span className="ml-auto text-xs text-ink-muted">取消は元に戻せません</span>
        </form>
      )}
    </div>
  );
}
