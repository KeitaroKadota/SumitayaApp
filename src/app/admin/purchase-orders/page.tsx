import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity, formatYen } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { PO_STATUSES, type PoStatus } from "@/utils/purchaseOrderRules";
import { PO_PAGE_SIZE, getPoListSummary, listPurchaseOrders, listSupplierOptions, parsePoListFilter } from "@/utils/purchaseOrdersAdmin";
import { Alert } from "@/components/Alert";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Modal } from "@/components/Modal";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { createManualAction } from "./actions";
import { PoStatusBadge } from "./PoStatusBadge";

const LIST = "/admin/purchase-orders";

// 状態のタブ(02 G05 の見直し)
type StatusTab = "open" | "all" | PoStatus;
const STATUS_TABS: { key: StatusTab; label: string }[] = [
  { key: "open", label: "まだ終わっていない" },
  ...(Object.keys(PO_STATUSES) as PoStatus[]).map((k) => ({ key: k as StatusTab, label: PO_STATUSES[k] })),
  { key: "all", label: "すべて" },
];

// G05 発注の一覧(A-03 EV-16・EV-08。2026-12-22 に 02 の「G05 の見直し」の形にした)
export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // 手順1
  await requireAccess("sales", LIST);
  // 手順2 条件(状態・仕入先・期間)で、新しい順に50件ずつ
  const filter = parsePoListFilter(params);
  const today = todayJST();
  const [{ total, rows }, suppliers, summary] = [await listPurchaseOrders(filter), await listSupplierOptions(), await getPoListSummary(today)];
  const hrefOf = (status: StatusTab, page = 1) =>
    `${LIST}?${new URLSearchParams({ status, supplier: filter.supplierId, from: filter.from, to: filter.to, page: String(page) })}`;
  const query = (page: number) => hrefOf(filter.status, page);
  const created = typeof params.created === "string" ? params.created : null;
  const b = summary.byStatus;
  const countOf = (k: StatusTab) =>
    k === "all"
      ? Object.values(b).reduce((s, x) => s + x.count, 0)
      : k === "open"
        ? b.draft.count + b.ordered.count + b.partially_received.count
        : b[k].count;
  const waiting = { count: b.ordered.count + b.partially_received.count, amount: b.ordered.amount + b.partially_received.amount };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">発注</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={`${LIST}?new=1`} variant="primary">
            手で発注を作る
          </LinkButton>
          <LinkButton href="/admin/forecast">予測と発注の提案へ</LinkButton>
        </div>
      </div>
      {created && <Alert tone="success">発注の下書きを {formatQuantity(Number(created))}件作りました。</Alert>}

      {/* タイル: 下書き・届くのを待っている・入荷予定が過ぎた */}
      <div className="flex flex-wrap gap-3">
        <Stat label="下書き（まだ送っていない）" value={`${formatQuantity(b.draft.count)}件`} sub={formatYen(b.draft.amount, "excluded")} />
        <Stat label="届くのを待っている" value={`${formatQuantity(waiting.count)}件`} sub={`${formatYen(waiting.amount, "excluded")}（発注済み・一部入荷）`} />
        <Stat
          label="入荷予定が過ぎた"
          value={`${formatQuantity(summary.overdue.count)}件`}
          sub={summary.overdue.first ? `${summary.overdue.first.supplierName} ${summary.overdue.first.orderNo} など` : "ありません"}
          warn={summary.overdue.count > 0}
        />
      </div>

      {/* 主役のカード: 発注 */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>発注</span>
          <span className="text-xs font-normal opacity-90">新しい順</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態で絞り込む">
          {STATUS_TABS.map((t) => {
            const current = filter.status === t.key;
            return (
              <Link
                key={t.key}
                href={hrefOf(t.key)}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}（{formatQuantity(countOf(t.key))}）
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="status" value={filter.status} />
            <Field id="supplier" label="仕入先">
              <Select id="supplier" name="supplier" defaultValue={filter.supplierId} className="w-56">
                <option value="">すべて</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="from" label="期間（始め）">
              <TextInput id="from" name="from" type="date" defaultValue={filter.from} className="w-44" />
            </Field>
            <Field id="to" label="期間（終わり）">
              <TextInput id="to" name="to" type="date" defaultValue={filter.to} className="w-44" />
            </Field>
            <SubmitButton variant="secondary" pendingText="表示中…">
              表示
            </SubmitButton>
          </form>

          {rows.length === 0 ? (
            <EmptyState message="この条件の発注はありません。" />
          ) : (
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={TABLE_HEAD_CELL}>発注番号</th>
                    <th className={TABLE_HEAD_CELL}>仕入先</th>
                    <th className={TABLE_HEAD_CELL}>状態</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>明細</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>金額（円・税抜）</th>
                    <th className={TABLE_HEAD_CELL}>発注日</th>
                    <th className={TABLE_HEAD_CELL}>入荷予定</th>
                    <th className={TABLE_HEAD_CELL}>作成者</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const late = (r.status === "ordered" || r.status === "partially_received") && !!r.expectedDate && r.expectedDate < today;
                    return (
                      <tr key={r.id} className={TABLE_BODY_ROW}>
                        <td className="px-3 py-2 tabular-nums">
                          <Link href={`${LIST}/${r.id}`} className="font-bold text-primary hover:underline">
                            {r.orderNo}
                          </Link>
                        </td>
                        <td className="px-3 py-2">{r.supplierName}</td>
                        <td className="px-3 py-2">
                          <PoStatusBadge status={r.status} />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.lineCount)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.subtotal)}</td>
                        <td className="px-3 py-2 tabular-nums">{r.orderDate ? formatDateShort(r.orderDate) : "−"}</td>
                        <td className={`px-3 py-2 tabular-nums ${late ? "font-bold text-danger" : ""}`}>
                          {r.expectedDate ? formatDateShort(r.expectedDate) : "−"}
                          {late && " 過ぎています"}
                        </td>
                        <td className="px-3 py-2">{r.createdByName ?? "−"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination total={total} page={filter.page} pageSize={PO_PAGE_SIZE} hrefOf={query} />
        </div>
      </section>

      {params.new === "1" && (
        <Modal title="手で発注を作る" closeHref={LIST} size="md">
          <form action={createManualAction} className="flex flex-col gap-4">
            {params.error === "supplier" && <Alert tone="error">取引中の仕入先を選んでください。</Alert>}
            <Field id="supplier_id" label="仕入先" required>
              <Select id="supplier_id" name="supplier_id" required defaultValue="">
                <option value="" disabled>
                  選んでください
                </option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <SubmitButton pendingText="作成中…">下書きを作る</SubmitButton>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

// 数字のタイル(warn のときは黄色)
function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`}>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
