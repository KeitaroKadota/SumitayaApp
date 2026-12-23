import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { listActiveSuppliers } from "@/utils/masters";
import { MATCH_RESULTS, PAYABLES_PAGE_SIZE, PAYABLE_KINDS, PAYABLE_STATUSES, topReasonText } from "@/utils/payables";
import {
  countPayablesByTab,
  getPayableOverview,
  isPayableId,
  listPayables,
  type PayableFilter,
  type PayableTab,
} from "@/utils/payablesServer";
import { isValidDateStr, parseNonNegativeInt } from "@/utils/textNormalize";
import { AiBadge } from "@/components/AiDraft";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { LIST_URL, MATCH_TONES, SCHEDULE_URL, STATUS_TONES } from "./payablesView";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

const TABS: { key: PayableTab; label: string }[] = [
  { key: "needs_review", label: "確認待ち" },
  { key: "scheduled", label: "支払予定" },
  { key: "cancelled", label: "取消" },
  { key: "all", label: "すべて" },
];

// 種類の札(仕入れは藍、その他は灰。2026-12-23 G01 の見直し 案1)
const KIND_PILL = { purchase: "bg-primary-soft text-primary", other: "bg-[#EEEDEA] text-ink-muted" } as const;

const DONE_MESSAGES: Record<string, string> = {
  registered: "登録しました。",
  scheduled: "支払予定にしました。",
  cancelled: "取り消しました。",
};
const ERROR_MESSAGES: Record<string, string> = { not_found: "この請求書は見つかりません。" };

// G01 受け取った請求書の一覧(E-04 03 EV-01)。初めは確認待ちを、支払予定日の早い順に50件ずつ
export default async function PayablesPage({ searchParams }: PageProps<"/admin/payables">) {
  await requireAccess("payables", LIST_URL);
  const params = await searchParams;

  // 手順1: 絞り込み(日付・金額の形がおかしければ無視する)
  const tabParam = str(params.status);
  const date = (v: string) => (isValidDateStr(v) ? v : "");
  const amount = (v: string) => {
    const n = parseNonNegativeInt(v, 99_999_999);
    return typeof n === "number" ? n : null;
  };
  const supplierParam = str(params.supplier);
  const filter: PayableFilter = {
    tab: TABS.some((t) => t.key === tabParam) ? (tabParam as PayableTab) : "needs_review",
    supplierId: isPayableId(supplierParam) ? supplierParam : "",
    dateFrom: date(str(params.from)),
    dateTo: date(str(params.to)),
    amountMin: amount(str(params.min)),
    amountMax: amount(str(params.max)),
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));

  // 手順2・3
  const [{ total, items }, counts, overview, suppliers] = await Promise.all([
    listPayables(filter, page),
    countPayablesByTab(),
    getPayableOverview(),
    listActiveSuppliers(),
  ]);
  const done = DONE_MESSAGES[str(params.done)];
  const error = ERROR_MESSAGES[str(params.error)];
  const filtered = Boolean(filter.supplierId || filter.dateFrom || filter.dateTo || filter.amountMin !== null || filter.amountMax !== null);

  const hrefOf = (p: number, tab: PayableTab = filter.tab) => {
    const sp = new URLSearchParams();
    if (tab !== "needs_review") sp.set("status", tab);
    if (filter.supplierId) sp.set("supplier", filter.supplierId);
    if (filter.dateFrom) sp.set("from", filter.dateFrom);
    if (filter.dateTo) sp.set("to", filter.dateTo);
    if (filter.amountMin !== null) sp.set("min", String(filter.amountMin));
    if (filter.amountMax !== null) sp.set("max", String(filter.amountMax));
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `${LIST_URL}${qs ? `?${qs}` : ""}`;
  };

  // 確認待ちのタイルの内訳(0件の理由は出さない)
  const reviewParts = [
    overview.reviewDifference > 0 && `差異 ${formatQuantity(overview.reviewDifference)}`,
    overview.reviewNoData > 0 && `データなし ${formatQuantity(overview.reviewNoData)}`,
    overview.reviewUndated > 0 && `日付未定 ${formatQuantity(overview.reviewUndated)}`,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G01 の見直し(案1): タイル・状態のタブ・絞り込み1行・表(確認が要る理由は請求元の下) */}
      <PageHeading title="受け取った請求書">
        <LinkButton href="/admin/payables/new" variant="primary">
          ＋ 請求書を登録する（撮影・PDF）
        </LinkButton>
        <LinkButton href={SCHEDULE_URL}>支払予定</LinkButton>
        <span className="text-xs text-ink-muted">登録すると AI が読み取り、検収と照らし合わせて、支払予定日を計算します。</span>
      </PageHeading>
      {done && <Alert tone="success">{done}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}

      <div className="flex flex-wrap gap-3">
        <Stat
          label="確認待ち"
          value={`${formatQuantity(overview.review)}件`}
          sub={reviewParts.length > 0 ? reviewParts.join("・") : "写真と読み取り結果を見比べる"}
          warn={overview.review > 0}
        />
        <Stat
          label="今月の支払予定"
          value={`${formatQuantity(overview.thisMonthCount)}件`}
          sub={`${formatQuantity(overview.thisMonthAmount)}円${overview.thisMonthReview > 0 ? `（うち確認待ち ${formatQuantity(overview.thisMonthReview)}件）` : ""}`}
        />
        <Stat label="来月の支払予定" value={`${formatQuantity(overview.nextMonthCount)}件`} sub={`${formatQuantity(overview.nextMonthAmount)}円`} />
        <Stat label="今月の登録" value={`${formatQuantity(overview.registered)}件`} sub={`AIの読み取り ${formatQuantity(overview.aiRead)}回`} />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>受け取った請求書</span>
          <span className="text-xs font-normal opacity-90">
            {filter.tab === "needs_review" ? "支払予定日の早い順" : "請求日の新しい順"}
          </span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態で絞り込む">
          {TABS.map((t) => {
            const current = filter.tab === t.key;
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
                <span className="text-xs font-normal">{formatQuantity(counts[t.key])}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <form method="get" className="flex flex-wrap items-center gap-2">
            {filter.tab !== "needs_review" && <input type="hidden" name="status" value={filter.tab} />}
            <Select name="supplier" defaultValue={filter.supplierId} className="w-52" aria-label="仕入先">
              <option value="">仕入先：すべて</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <span className="text-sm text-ink-muted">請求日</span>
            <TextInput name="from" type="date" defaultValue={filter.dateFrom} className="w-40" aria-label="請求日（から）" />
            <span aria-hidden="true">〜</span>
            <TextInput name="to" type="date" defaultValue={filter.dateTo} className="w-40" aria-label="請求日（まで）" />
            <span className="text-sm text-ink-muted">ご請求額</span>
            <TextInput name="min" inputMode="numeric" defaultValue={filter.amountMin ?? ""} placeholder="円から" className="w-28" aria-label="ご請求額（円・から）" />
            <span aria-hidden="true">〜</span>
            <TextInput name="max" inputMode="numeric" defaultValue={filter.amountMax ?? ""} placeholder="円まで" className="w-28" aria-label="ご請求額（円・まで）" />
            <button type="submit" className={buttonClassName("secondary")}>
              検索
            </button>
          </form>

          {items.length === 0 ? (
            <EmptyState
              message={
                filtered || filter.tab !== "needs_review" ? "条件に合う請求書はありません。" : "確認待ちの請求書はありません。"
              }
            />
          ) : (
            <>
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                      <th className={TABLE_HEAD_CELL}>請求元</th>
                      <th className={TABLE_HEAD_CELL}>種類</th>
                      <th className={TABLE_HEAD_CELL}>請求日</th>
                      <th className={TABLE_HEAD_CELL}>締め日</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>ご請求額（税込・円）</th>
                      <th className={TABLE_HEAD_CELL}>支払予定日</th>
                      <th className={TABLE_HEAD_CELL}>突合</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => {
                      const reason = i.status === "needs_review" || i.status === "reading" ? topReasonText(i.reviewReasons, i.matchResult) : null;
                      const notReviewed = i.reviewedAt === null && i.aiRaw !== null && i.status !== "cancelled";
                      return (
                        <tr key={i.id} className={`${TABLE_BODY_ROW} align-top`}>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={i.status === "cancelled" ? "line-through" : ""}>
                              <Badge tone={STATUS_TONES[i.status]}>{PAYABLE_STATUSES[i.status]}</Badge>
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link href={`/admin/payables/${i.id}`} className="font-bold text-primary hover:underline">
                                {i.payeeName ?? i.supplierName ?? "（請求元の名前なし）"}
                              </Link>
                              {notReviewed && <AiBadge />}
                            </div>
                            {reason && <p className="mt-0.5 text-xs text-warning">⚠ {reason}</p>}
                            {!i.registrationNo && i.status !== "reading" && (
                              <p className="mt-0.5 text-xs text-ink-muted">⚠ 登録番号なし（インボイスでない可能性）</p>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${KIND_PILL[i.kind]}`}>{PAYABLE_KINDS[i.kind]}</span>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">{i.invoiceDate ? formatDateShort(i.invoiceDate) : "−"}</td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">{i.periodEnd ? formatDateShort(i.periodEnd) : "−"}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(i.amountDue)}</td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {i.dueOn ? formatDateShort(i.dueOn) : <b className="text-warning">未定</b>}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <Badge tone={MATCH_TONES[i.matchResult]}>{MATCH_RESULTS[i.matchResult]}</Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination total={total} page={page} pageSize={PAYABLES_PAGE_SIZE} hrefOf={(p) => hrefOf(p)} />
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
