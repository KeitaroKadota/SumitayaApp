import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import {
  MOVEMENT_ADMIN_URL,
  MOVEMENT_NEW_URL,
  MOVEMENT_RULES,
  MOVEMENT_TYPES,
  listMovements,
  parseMovementFilter,
  type MovementRow,
} from "@/utils/inventoryMovements";
import { Alert } from "@/components/Alert";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Select } from "@/components/Select";
import { TextInput } from "@/components/TextInput";
import { cancelMovementAction } from "./actions";
import { CancelForm } from "./CancelForm";

// 数の表示(＋5・−1。戻せない返品は記録だけ)
const quantityText = (m: MovementRow): string =>
  m.type === "return_damaged"
    ? `(${formatQuantity(m.noteQuantity ?? 0)})`
    : m.quantity > 0
      ? `+${formatQuantity(m.quantity)}`
      : formatQuantity(m.quantity);

// G02 増減の履歴(PC。B-03 02 G02、03 EV-05・EV-07)。条件は URL の ?from=&to=&type=&q= で持つ
export default async function MovementsPage({ searchParams }: PageProps<"/admin/inventory/movements">) {
  await requireAccess("inventory", MOVEMENT_ADMIN_URL);
  const filter = parseMovementFilter(await searchParams);
  let rows: MovementRow[] | null = null;
  try {
    rows = await listMovements(filter);
  } catch (e) {
    console.error("在庫の増減の履歴を読めませんでした:", e instanceof Error ? e.message : e);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">在庫の増減</h1>
        <LinkButton href={MOVEMENT_NEW_URL} variant="primary">
          増減を登録する
        </LinkButton>
      </div>
      <p className="text-sm text-ink-muted">
        仕入れの入荷（検収）・完成品の受け入れ・返品の入荷・手での調整の記録です。登録すると、アプリの在庫の数（
        <Link href="/admin/inventory" className="font-bold text-primary hover:underline">
          在庫
        </Link>
        ）に足し引きします。在庫の正は CROSS MALL で、次に在庫CSVを取り込むと CROSS MALL の数に置き換わります。CROSS MALL
        の在庫は今までどおり CROSS MALL の画面で入力してください。
      </p>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-4">
        <Field id="from" label="期間（から）">
          <TextInput id="from" name="from" type="date" defaultValue={filter.from} className="w-44" />
        </Field>
        <Field id="to" label="期間（まで）">
          <TextInput id="to" name="to" type="date" defaultValue={filter.to} className="w-44" />
        </Field>
        <Field id="type" label="種類">
          <Select id="type" name="type" defaultValue={filter.type} className="w-48">
            <option value="">すべて</option>
            {Object.entries(MOVEMENT_TYPES).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="q" label="商品">
          <TextInput id="q" name="q" defaultValue={filter.q} placeholder="商品コード・商品名" className="w-60" />
        </Field>
        <button type="submit" className={buttonClassName("secondary")}>
          検索
        </button>
      </form>

      {!rows ? (
        <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : rows.length === 0 ? (
        <EmptyState message="条件に合う記録はありません。" />
      ) : (
        <>
          {rows.length >= MOVEMENT_RULES.listLimit && (
            <p className="text-sm text-ink-muted">新しい順に{MOVEMENT_RULES.listLimit}件を出しています。期間を絞ってください。</p>
          )}
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left">
                <tr>
                  <th className="px-3 py-2">日付</th>
                  <th className="px-3 py-2">商品</th>
                  <th className="px-3 py-2">種類</th>
                  <th className="px-3 py-2 text-right">数</th>
                  <th className="px-3 py-2">元・理由</th>
                  <th className="px-3 py-2">登録者・日時</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id} className={`border-b border-line align-top last:border-b-0 ${m.cancelledAt ? "text-ink-muted" : ""}`}>
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(m.occurredOn)}</td>
                    <td className="px-3 py-2">
                      {m.productName}
                      <div className="font-mono text-xs text-ink-muted">{m.productCode}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{MOVEMENT_TYPES[m.type]}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${m.cancelledAt ? "line-through" : ""}`}>{quantityText(m)}</td>
                    <td className="px-3 py-2 text-xs">
                      {m.sourceLabel && <div>{m.sourceLabel}</div>}
                      {m.reason && <div className="break-words">{m.reason}</div>}
                      {!m.levelApplied && m.type !== "return_damaged" && !m.cancelledAt && (
                        <div className="text-ink-muted">在庫が未取り込みの商品のため、在庫の数には足していません</div>
                      )}
                      {m.cancelledAt && (
                        <div>
                          取消 {formatDateTime(m.cancelledAt)}：{m.cancelReason}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {m.createdByName ?? (m.sourceType === "delivery_slip" ? "（自動の検収）" : "−")}
                      <div className="text-ink-muted tabular-nums">{formatDateTime(m.createdAt)}</div>
                    </td>
                    <td className="px-3 py-2">
                      {m.cancellable && (
                        <CancelForm id={m.id} action={cancelMovementAction.bind(null, m.id)} reasonMax={MOVEMENT_RULES.reasonMax} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-muted">
            ※ 仕入れの入荷は検収の画面で取消してください。取消できるのは登録から{MOVEMENT_RULES.cancelDays}日以内です（それより前は手での調整で直します）。
          </p>
        </>
      )}
    </div>
  );
}
