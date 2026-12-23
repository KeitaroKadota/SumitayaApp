import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity, formatYearMonth } from "@/utils/format";
import { INVOICES_PAGE_SIZE } from "@/utils/invoices";
import {
  INVOICES_URL,
  countInvoicesByStatus,
  getInvoiceOverview,
  invoiceUrl,
  isInvoiceId,
  listInvoiceCustomers,
  listInvoices,
  type InvoiceFilter,
  type InvoiceTab,
  type PaymentFilter,
} from "@/utils/invoicesServer";
import { todayJST } from "@/utils/jst";
import { Alert } from "@/components/Alert";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { PaymentBadge, StatusBadge, addresseeOfInvoice } from "./invoicesView";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

const TABS: { key: InvoiceTab; label: string }[] = [
  { key: "all", label: "すべて" },
  { key: "draft", label: "下書き" },
  { key: "issued", label: "発行済み" },
  { key: "void", label: "取消" },
];
const PAYMENTS: { key: PaymentFilter; label: string }[] = [
  { key: "", label: "すべて" },
  { key: "unpaid", label: "未入金" },
  { key: "paid", label: "入金済み" },
  { key: "overdue", label: "期限切れ" },
];

const DONE_MESSAGES: Record<string, string> = {
  issued: "発行しました。",
  voided: "取り消しました。",
  deleted: "削除しました。",
  saved: "保存しました。",
};
const ERROR_MESSAGES: Record<string, string> = { not_found: "この請求書は見つかりません。" };

const shiftMonth = (month: string, diff: number): string => {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + diff;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

// G01 請求書の一覧(E-05 03 EV-01)。下書きを先に、そのほかは発行日の新しい順に50件ずつ
export default async function InvoicesPage({ searchParams }: PageProps<"/admin/invoices">) {
  await requireAccess("receivables", INVOICES_URL);
  const params = await searchParams;
  const today = todayJST();

  // 手順1: 絞り込み(形がおかしければ無視する)。【仮】初めは「すべて」の状態で、今月の発行日(00_仮決め一覧 E-05-仮-09)
  const tabParam = str(params.status);
  const paymentParam = str(params.payment);
  const customerParam = str(params.customer);
  const monthParam = str(params.month);
  const filter: InvoiceFilter = {
    tab: TABS.some((t) => t.key === tabParam) ? (tabParam as InvoiceTab) : "all",
    payment: PAYMENTS.some((p) => p.key === paymentParam) ? (paymentParam as PaymentFilter) : "",
    customerId: isInvoiceId(customerParam) ? customerParam : "",
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : today.slice(0, 7),
    today,
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));

  // 手順2・3
  const [{ total, items }, counts, overview, customers] = await Promise.all([
    listInvoices(filter, page),
    countInvoicesByStatus(filter),
    getInvoiceOverview(filter.month, today),
    listInvoiceCustomers(),
  ]);
  const done = DONE_MESSAGES[str(params.done)];
  const error = ERROR_MESSAGES[str(params.error)];

  const hrefOf = (p: number, change: Partial<Pick<InvoiceFilter, "tab" | "month">> = {}) => {
    const sp = new URLSearchParams();
    const tab = change.tab ?? filter.tab;
    const month = change.month ?? filter.month;
    if (tab !== "all") sp.set("status", tab);
    if (filter.payment) sp.set("payment", filter.payment);
    if (filter.customerId) sp.set("customer", filter.customerId);
    if (month !== today.slice(0, 7)) sp.set("month", month);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `${INVOICES_URL}${qs ? `?${qs}` : ""}`;
  };
  const monthLabel = (m: string) => formatYearMonth(Number(m.slice(0, 4)), Number(m.slice(5, 7)));
  const prevMonth = shiftMonth(filter.month, -1);
  const nextMonth = shiftMonth(filter.month, 1);

  const paymentHref = (payment: PaymentFilter) => {
    const sp = new URLSearchParams();
    if (filter.tab !== "all") sp.set("status", filter.tab);
    if (payment) sp.set("payment", payment);
    if (filter.customerId) sp.set("customer", filter.customerId);
    if (filter.month !== today.slice(0, 7)) sp.set("month", filter.month);
    const qs = sp.toString();
    return `${INVOICES_URL}${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G01 の見直し(案1): 月送り・タイル・状態のタブ・入金の札・表(印刷のチェック) */}
      <PageHeading title="請求書の発行">
        <LinkButton href={`${INVOICES_URL}/new`} variant="primary">
          ＋ 請求書を作る
        </LinkButton>
        <LinkButton href="/admin/deposits">入金消込</LinkButton>
        <span className="text-xs text-ink-muted">発行すると請求書番号が付き、内容は直せなくなります（訂正か取消）。</span>
      </PageHeading>
      {done && <Alert tone="success">{done}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}

      <nav aria-label="月の切り替え" className="flex flex-wrap items-center gap-2">
        <LinkButton href={hrefOf(1, { month: prevMonth })}>‹ 前の月</LinkButton>
        <span className="px-2 text-lg font-bold tabular-nums">{monthLabel(filter.month)}</span>
        <LinkButton href={hrefOf(1, { month: nextMonth })}>次の月 ›</LinkButton>
        {filter.month !== today.slice(0, 7) && <LinkButton href={hrefOf(1, { month: today.slice(0, 7) })}>今月</LinkButton>}
        <span className="text-xs text-ink-muted">発行日の月で絞り込みます（下書きはいつも出します）</span>
      </nav>

      <div className="flex flex-wrap gap-3">
        <Stat label="下書き" value={`${formatQuantity(overview.drafts)}件`} sub="発行するまで番号は付きません" />
        <Stat
          label={`${monthLabel(filter.month)}の発行`}
          value={`${formatQuantity(overview.monthIssued)}件`}
          sub={`${formatQuantity(overview.monthIssuedTotal)}円`}
        />
        <Stat label="未入金" value={`${formatQuantity(overview.unpaid)}件`} sub={`${formatQuantity(overview.unpaidTotal)}円`} />
        <Stat
          label="お支払期限が過ぎた"
          value={`${formatQuantity(overview.overdue)}件`}
          sub={overview.overdue > 0 ? `${formatQuantity(overview.overdueTotal)}円・入金を確かめる` : "ありません"}
          warn={overview.overdue > 0}
        />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>請求書</span>
          <span className="text-xs font-normal opacity-90">下書きを上に、発行日の新しい順</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態で絞り込む">
          {TABS.map((t) => {
            const current = filter.tab === t.key;
            return (
              <Link
                key={t.key}
                href={hrefOf(1, { tab: t.key })}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}
                <span className="text-xs font-normal">{formatQuantity(counts[t.key])}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="入金で絞り込む">
              <span className="mr-1 text-ink-muted">入金</span>
              {PAYMENTS.map((p) => {
                const current = filter.payment === p.key;
                return (
                  <Link
                    key={p.key || "all"}
                    href={paymentHref(p.key)}
                    aria-current={current ? "true" : undefined}
                    className={`inline-flex min-h-9 items-center rounded-full border px-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      current ? "border-primary bg-primary font-bold text-white" : "border-line-strong bg-surface hover:bg-canvas"
                    }`}
                  >
                    {p.label}
                  </Link>
                );
              })}
            </div>
            <form method="get" className="flex flex-wrap items-center gap-2">
              {filter.tab !== "all" && <input type="hidden" name="status" value={filter.tab} />}
              {filter.payment && <input type="hidden" name="payment" value={filter.payment} />}
              {filter.month !== today.slice(0, 7) && <input type="hidden" name="month" value={filter.month} />}
              <Select name="customer" defaultValue={filter.customerId} className="w-56" aria-label="取引先">
                <option value="">取引先：すべて</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <button type="submit" className={buttonClassName("secondary")}>
                検索
              </button>
            </form>
          </div>

          {items.length === 0 ? (
            <EmptyState message="条件に合う請求書はありません。" />
          ) : (
            // 選んだものを印刷する: 印刷のページ(G03)を新しいタブで開く(EV-06)
            <form method="get" action={`${INVOICES_URL}/print`} target="_blank" className="flex flex-col gap-3">
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>
                        <span className="sr-only">印刷する</span>
                      </th>
                      <th className={TABLE_HEAD_CELL}>番号</th>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                      <th className={TABLE_HEAD_CELL}>発行日</th>
                      <th className={TABLE_HEAD_CELL}>宛先</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>ご請求額（税込・円）</th>
                      <th className={TABLE_HEAD_CELL}>お支払期限</th>
                      <th className={TABLE_HEAD_CELL}>入金</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => {
                      const overdue = i.status === "issued" && i.paymentStatus === "unpaid" && !!i.dueOn && i.dueOn < today;
                      return (
                        <tr key={i.id} className={`${TABLE_BODY_ROW} align-top`}>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              name="ids"
                              value={i.id}
                              aria-label={`${i.invoiceNo ?? "下書き"}を印刷する`}
                              className="size-5 accent-primary"
                            />
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            <Link href={invoiceUrl(i.id)} className="font-bold text-primary hover:underline">
                              {i.invoiceNo ?? "（下書き）"}
                            </Link>
                            {i.status === "void" && i.replacedByNo && (
                              <p className="mt-0.5 text-xs text-ink-muted">訂正で {i.replacedByNo} に差し替え</p>
                            )}
                            {i.status === "draft" && i.replacesInvoiceNo && (
                              <p className="mt-0.5 text-xs text-ink-muted">{i.replacesInvoiceNo} の訂正</p>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <StatusBadge status={i.status} />
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {i.status === "draft" || !i.issuedOn ? "−" : formatDateShort(i.issuedOn)}
                          </td>
                          <td className="px-3 py-2 break-words">{addresseeOfInvoice(i)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(i.total)}</td>
                          <td className={`px-3 py-2 whitespace-nowrap tabular-nums ${overdue ? "font-bold text-danger" : ""}`}>
                            {i.status === "draft" || !i.dueOn ? "−" : formatDateShort(i.dueOn)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <PaymentBadge status={i.status} paymentStatus={i.paymentStatus} dueOn={i.dueOn} today={today} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="submit" className={buttonClassName("secondary")}>
                  選んだものを印刷する
                </button>
                <Pagination total={total} page={page} pageSize={INVOICES_PAGE_SIZE} hrefOf={(p) => hrefOf(p)} />
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`}>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
