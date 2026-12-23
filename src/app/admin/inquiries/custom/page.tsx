import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { CUSTOM_QUOTE_STATUSES, isCustomQuoteStatus } from "@/utils/customQuote";
import { formatDate, formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { QUOTE_PAGE_SIZE, countQuotesByStatus, getQuoteMonthWon, listQuotes, type QuoteFilter } from "./quoteData";
import { QUOTE_STATUS_TONES } from "./quoteView";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

// 【仮】希望納期は MM/DD（曜）。今年と年が違うときは YYYY/MM/DD（曜）(02 の G02。00_仮決め一覧 D-04-仮-15)
const desiredDateText = (date: string, thisYear: string): string =>
  date.startsWith(thisYear) ? formatDateShort(date) : formatDate(date);

// 状態のタブ(2026-12-23 G02 の見直し 案1)。失注・取消は1つにまとめる
type TabKey = QuoteFilter["status"];
const TABS: { key: TabKey; label: string }[] = [
  { key: "open", label: "進行中" },
  { key: "hearing", label: "聞き取り中" },
  { key: "estimated", label: "概算済み" },
  { key: "factory_requested", label: "工場に依頼済み" },
  { key: "won", label: "受注" },
  { key: "closed", label: "失注・取消" },
  { key: "all", label: "すべて" },
];

// D-04 G02 特注の案件の一覧(03 EV-04)。初めは進行中(受注・失注・取消以外)を、新しい順に50件ずつ
export default async function CustomQuotesPage({ searchParams }: PageProps<"/admin/inquiries/custom">) {
  await requireAccess("inquiries", "/admin/inquiries/custom");
  const params = await searchParams;
  const statusParam = str(params.status);
  const filter: QuoteFilter = {
    status: statusParam === "all" || statusParam === "closed" || isCustomQuoteStatus(statusParam) ? statusParam : "open",
    q: str(params.q).slice(0, 100),
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));
  const [{ total, items }, counts, allCounts, monthWon] = await Promise.all([
    listQuotes(filter, page),
    countQuotesByStatus(filter.q),
    countQuotesByStatus(""),
    getQuoteMonthWon(),
  ]);
  const thisYear = todayJST().slice(0, 4);

  const tabCount = (k: TabKey): number =>
    k === "open"
      ? counts.hearing + counts.estimated + counts.factory_requested
      : k === "closed"
        ? counts.lost + counts.cancelled
        : k === "all"
          ? Object.values(counts).reduce((x, y) => x + y, 0)
          : counts[k];

  const hrefOf = (p: number, status: TabKey = filter.status) => {
    const sp = new URLSearchParams();
    if (status !== "open") sp.set("status", status);
    if (filter.q) sp.set("q", filter.q);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `/admin/inquiries/custom${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="特注の案件">
        <LinkButton href="/admin/inquiries">問い合わせへ</LinkButton>
        <LinkButton href="/admin/inquiries/price-items">単価表</LinkButton>
        <span className="text-xs text-ink-muted">案件は、種類が「特注の相談」の問い合わせの画面から作ります。</span>
      </PageHeading>

      {/* タイル: 聞き取り中・概算済み・工場に依頼済み・今月の受注(検索に関係なく全体の数) */}
      <div className="flex flex-wrap gap-3">
        <Stat label="聞き取り中" value={`${formatQuantity(allCounts.hearing)}件`} sub="足りない項目を聞き返す" warn={allCounts.hearing > 0} />
        <Stat label="概算済み" value={`${formatQuantity(allCounts.estimated)}件`} sub="お客様のお返事待ち" />
        <Stat label="工場に依頼済み" value={`${formatQuantity(allCounts.factory_requested)}件`} sub="工場の見積待ち" />
        <Stat
          label="今月の受注"
          value={`${formatQuantity(monthWon.count)}件`}
          sub={monthWon.count > 0 ? `${formatQuantity(monthWon.total)}円（概算・税込）` : "まだありません"}
        />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>特注の案件</span>
          <span className="text-xs font-normal opacity-90">新しい順</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態で絞り込む">
          {TABS.map((t) => {
            const current = filter.status === t.key;
            return (
              <Link
                key={t.key}
                href={hrefOf(1, t.key)}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}
                <span className="text-xs font-normal">{formatQuantity(tabCount(t.key))}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <form method="get" className="flex flex-wrap items-center gap-3">
            {filter.status !== "open" && <input type="hidden" name="status" value={filter.status} />}
            <TextInput name="q" defaultValue={filter.q} placeholder="団体名・番号で探す" className="w-72" aria-label="検索" />
            <button type="submit" className={buttonClassName("secondary")}>
              検索
            </button>
          </form>

          {items.length === 0 ? (
            <EmptyState
              message={
                filter.q || filter.status !== "open"
                  ? "条件に合う案件はありません。"
                  : "進行中の特注の案件はありません。種類が「特注の相談」の問い合わせの画面から作れます。"
              }
            />
          ) : (
            <>
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>番号</th>
                      <th className={TABLE_HEAD_CELL}>団体名</th>
                      <th className={TABLE_HEAD_CELL}>品目</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>枚数</th>
                      <th className={TABLE_HEAD_CELL}>希望納期</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>概算（税込・円）</th>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                      <th className={TABLE_HEAD_CELL}>担当</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((q) => (
                      <tr key={q.id} className={TABLE_BODY_ROW}>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Link href={`/admin/inquiries/custom/${q.id}`} className="font-bold text-primary hover:underline">
                            {q.quoteNumber}
                          </Link>
                        </td>
                        <td className="px-3 py-2">{q.organizationName ?? "−"}</td>
                        <td className="px-3 py-2">{q.spec.itemType ?? "−"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{q.spec.quantity !== null ? formatQuantity(q.spec.quantity) : "−"}</td>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                          {q.spec.desiredDate ? desiredDateText(q.spec.desiredDate, thisYear) : "−"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{q.estimate ? formatQuantity(q.estimate.total) : "−"}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge tone={QUOTE_STATUS_TONES[q.status]}>{CUSTOM_QUOTE_STATUSES[q.status]}</Badge>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{q.assigneeName ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination total={total} page={page} pageSize={QUOTE_PAGE_SIZE} hrefOf={hrefOf} />
            </>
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
