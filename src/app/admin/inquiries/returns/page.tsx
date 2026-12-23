import Link from "next/link";
import { canAccess, requireAccess } from "@/utils/auth";
import { SHOP_LABELS } from "@/utils/crossmall/types";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { toDateJST, todayJST } from "@/utils/jst";
import {
  RETURN_PAGE_SIZE,
  RETURN_WAIT_WARN_DAYS,
  countReturnsByStatus,
  getReturnOverview,
  listReturnRequests,
  type ReturnListFilter,
} from "@/utils/returnRequests";
import { RETURN_STATUSES, REQUEST_TYPES, isReturnStatus, isRequestType, type RequestType } from "@/utils/returnRules";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { RequestTypePill } from "./RequestTypePill";
import { RETURN_STATUS_TONES } from "./returnView";

// "YYYY-MM-DD" どうしの日数(受付の日から今日まで)
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

// 状態のタブ(2026-12-23 G02 の見直し 案1)
type TabKey = ReturnListFilter["status"];
const TABS: { key: TabKey; label: string }[] = [
  ...(Object.keys(RETURN_STATUSES) as (keyof typeof RETURN_STATUSES)[]).map((k) => ({ key: k, label: RETURN_STATUSES[k] })),
  { key: "all", label: "すべて" },
];

// D-06 G02 返品の一覧(03 EV-07)。状態のタブ・依頼の札・番号・注文番号・お客様名で絞り込む。
// 返送待ちは古い順(待っている日数が長いものが上)、ほかは新しい順に50件ずつ
export default async function ReturnRequestsPage({ searchParams }: PageProps<"/admin/inquiries/returns">) {
  const me = await requireAccess("inquiries", "/admin/inquiries/returns");
  const params = await searchParams;
  const statusParam = str(params.status);
  const typeParam = str(params.type);
  // 【仮】初めは返送待ちだけを出す(02 G02 の例。00_仮決め一覧 D-06-仮-15)
  const filter: ReturnListFilter = {
    status: statusParam === "all" || isReturnStatus(statusParam) ? statusParam : "waiting_item",
    requestType: isRequestType(typeParam) ? typeParam : "",
    q: str(params.q).slice(0, 100),
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));
  const today = todayJST();
  const [{ total, items }, counts, overview] = await Promise.all([
    listReturnRequests(filter, page),
    countReturnsByStatus(filter),
    getReturnOverview(today),
  ]);

  const hrefWith = (over: Partial<ReturnListFilter> & { page?: number }) => {
    const f = { ...filter, page: 1, ...over };
    const sp = new URLSearchParams();
    if (f.status !== "waiting_item") sp.set("status", f.status);
    if (f.requestType) sp.set("type", f.requestType);
    if (f.q) sp.set("q", f.q);
    if (f.page > 1) sp.set("page", String(f.page));
    const qs = sp.toString();
    return `/admin/inquiries/returns${qs ? `?${qs}` : ""}`;
  };
  const hrefOf = (p: number) => hrefWith({ page: p });
  const tabCount = (k: TabKey): number => (k === "all" ? Object.values(counts).reduce((x, y) => x + y, 0) : counts[k]);
  const waitDays = (createdAt: Date): number => daysBetween(toDateJST(createdAt), today);

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G02 の見直し(案1): タイル・状態のタブ・依頼の札・表(返送待ちの日数) */}
      <PageHeading title="返品・交換">
        <LinkButton href="/admin/inquiries">問い合わせへ</LinkButton>
        {canAccess(me.roles, "inventory") && <LinkButton href="/inventory/movements/new">在庫の増減（返品の受け入れ）</LinkButton>}
        <span className="text-xs text-ink-muted">返品の受付は、種類が「返品・交換の依頼」の問い合わせの画面から登録します。</span>
      </PageHeading>

      <div className="flex flex-wrap gap-3">
        <Stat
          label="返送待ち"
          value={`${formatQuantity(overview.waiting)}件`}
          sub={`うち${RETURN_WAIT_WARN_DAYS}日以上 ${formatQuantity(overview.waitingOld)}件`}
          warn={overview.waitingOld > 0}
        />
        <Stat label="今月の到着" value={`${formatQuantity(overview.monthArrived)}件`} sub="在庫の増減で受け入れ済み" />
        <Stat
          label="今月の受付"
          value={`${formatQuantity(overview.monthReturn + overview.monthExchange)}件`}
          sub={`返品 ${formatQuantity(overview.monthReturn)}件・交換 ${formatQuantity(overview.monthExchange)}件`}
        />
        <Stat label="今月のお断り・取消" value={`${formatQuantity(overview.monthClosed)}件`} sub="その状態にしたもの" />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>返品・交換</span>
          <span className="text-xs font-normal opacity-90">{filter.status === "waiting_item" ? "古い順（待っている日数が長い順）" : "新しい順"}</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態で絞り込む">
          {TABS.map((t) => {
            const current = filter.status === t.key;
            return (
              <Link
                key={t.key}
                href={hrefWith({ status: t.key })}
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
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="依頼で絞り込む">
              <span className="mr-1 text-ink-muted">依頼</span>
              {(["", ...Object.keys(REQUEST_TYPES)] as (RequestType | "")[]).map((t) => {
                const current = filter.requestType === t;
                return (
                  <Link
                    key={t || "all"}
                    href={hrefWith({ requestType: t })}
                    aria-current={current ? "true" : undefined}
                    className={`inline-flex min-h-9 items-center rounded-full border px-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      current ? "border-primary bg-primary font-bold text-white" : "border-line-strong bg-surface hover:bg-canvas"
                    }`}
                  >
                    {t ? REQUEST_TYPES[t] : "すべて"}
                  </Link>
                );
              })}
            </div>
            <form method="get" className="flex flex-wrap items-center gap-2">
              {filter.status !== "waiting_item" && <input type="hidden" name="status" value={filter.status} />}
              {filter.requestType && <input type="hidden" name="type" value={filter.requestType} />}
              <TextInput name="q" defaultValue={filter.q} maxLength={100} placeholder="番号・注文番号・お客様名" className="w-64" aria-label="検索" />
              <button type="submit" className={buttonClassName("secondary")}>
                検索
              </button>
            </form>
          </div>

          {items.length === 0 ? (
            <EmptyState
              message={
                filter.q || filter.requestType || filter.status !== "waiting_item"
                  ? "条件に合う返品はありません。"
                  : "返送待ちの返品はありません。種類が「返品・交換の依頼」の問い合わせの画面から登録できます。"
              }
            />
          ) : (
            <>
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>番号</th>
                      <th className={TABLE_HEAD_CELL}>受付</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>返送待ちの日数</th>
                      <th className={TABLE_HEAD_CELL}>お客様</th>
                      <th className={TABLE_HEAD_CELL}>販路</th>
                      <th className={TABLE_HEAD_CELL}>依頼</th>
                      <th className={TABLE_HEAD_CELL}>商品</th>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((r) => {
                      const days = r.status === "waiting_item" ? waitDays(r.createdAt) : null;
                      return (
                        <tr key={r.id} className={TABLE_BODY_ROW}>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <Link href={`/admin/inquiries/returns/${r.id}`} className="font-bold text-primary hover:underline">
                              {r.returnNumber}
                            </Link>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(r.createdAt)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                            {days === null ? "" : days >= RETURN_WAIT_WARN_DAYS ? <b className="text-warning">{days}日</b> : `${days}日`}
                          </td>
                          <td className="px-3 py-2">{r.customerName ? `${r.customerName} 様` : "−"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{r.channel ? SHOP_LABELS[r.channel] : "−"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <RequestTypePill type={r.requestType} />
                          </td>
                          <td className="px-3 py-2">{r.itemsText || "−"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <Badge tone={RETURN_STATUS_TONES[r.status]}>{RETURN_STATUSES[r.status]}</Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination total={total} page={page} pageSize={RETURN_PAGE_SIZE} hrefOf={hrefOf} />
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
