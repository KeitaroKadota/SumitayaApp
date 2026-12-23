import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDate, formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { LEAD_RANKS, LEAD_RANK_TONES, LEAD_RULES, LEAD_STATUSES, LEAD_STATUS_TONES, plusDays, type LeadRank } from "@/utils/leadRules";
import {
  LEADS_URL,
  countLeadsByStatus,
  getLeadOverview,
  leadUrl,
  listLeads,
  parseLeadListFilter,
  quoteStatusLabel,
  type LeadListFilter,
  type LeadListStatus,
} from "@/utils/leads";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { resyncLeadsAction } from "./actions";

const countParam = (v: string | string[] | undefined): number | null => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);

// 状態のタブ(2026-12-23 G01 の見直し 案1)
const TABS: { key: LeadListStatus; label: string }[] = [
  { key: "following", label: "追いかける・休む" },
  { key: "active", label: LEAD_STATUSES.active },
  { key: "dormant", label: LEAD_STATUSES.dormant },
  { key: "closed", label: LEAD_STATUSES.closed },
  { key: "all", label: "すべて" },
];

// G01 見込み顧客の一覧(D-05 02 G01、03 EV-03・EV-06)
export default async function LeadsPage({ searchParams }: PageProps<"/admin/inquiries/leads">) {
  await requireAccess("inquiries", LEADS_URL);
  const params = await searchParams;
  const filter = parseLeadListFilter(params);
  const today = todayJST();
  let data: Awaited<ReturnType<typeof listLeads>> | null = null;
  let counts: Awaited<ReturnType<typeof countLeadsByStatus>> | null = null;
  let overview: Awaited<ReturnType<typeof getLeadOverview>> | null = null;
  try {
    [data, counts, overview] = await Promise.all([listLeads(filter), countLeadsByStatus(filter.rank, filter.q), getLeadOverview(today)]);
  } catch (e) {
    console.error("見込み顧客の一覧を読めませんでした:", e instanceof Error ? e.message : e);
  }
  const synced = params.synced;
  const created = countParam(params.created);
  const linked = countParam(params.linked);

  const hrefWith = (over: Partial<LeadListFilter>) => {
    const f = { ...filter, page: 1, ...over };
    const sp = new URLSearchParams();
    if (f.status !== "following") sp.set("status", f.status);
    if (f.rank) sp.set("rank", f.rank);
    if (f.q) sp.set("q", f.q);
    if (f.page > 1) sp.set("page", String(f.page));
    const qs = sp.toString();
    return `${LEADS_URL}${qs ? `?${qs}` : ""}`;
  };
  const hrefOf = (page: number) => hrefWith({ page });
  const tabCount = (k: LeadListStatus): number =>
    !counts ? 0 : k === "following" ? counts.active + counts.dormant : k === "all" ? counts.active + counts.dormant + counts.closed : counts[k];
  // 1年より先の日は年も出す(00_画面共通ルール 6.2)
  const followText = (d: string) => (d > plusDays(today, 365) ? formatDate(d) : formatDateShort(d));

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G01 の見直し(案1): タイル・状態のタブ・見込み度の札で絞り込み・表 */}
      <PageHeading title="見込み顧客">
        <LinkButton href="/admin/inquiries/custom">特注へ</LinkButton>
        <form action={resyncLeadsAction}>
          <SubmitButton variant="secondary" pendingText="取り込み中…">
            特注の案件から取り込み直す
          </SubmitButton>
        </form>
        <span className="text-xs text-ink-muted">
          特注の案件から団体ごとに自動で載り、枚数・希望納期・地域・案件の状態から見込み度（A・B・C）を付けます。次のフォロー日の朝に、担当者へタスクが届きます。
        </span>
      </PageHeading>

      {synced === "failed" ? (
        <Alert tone="error">取り込み直せませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : synced === "1" && created !== null && linked !== null ? (
        <Alert tone="success">
          取り込み直しました（新しい見込み顧客 {formatQuantity(created)}件、つないだ案件 {formatQuantity(linked)}件）。
        </Alert>
      ) : null}

      {overview && (
        <div className="flex flex-wrap gap-3">
          <Stat label="今日・期限切れのフォロー" value={`${formatQuantity(overview.due)}件`} sub="連絡したら記録を足す" warn={overview.due > 0} />
          <Stat label={LEAD_STATUSES.active} value={`${formatQuantity(overview.active)}件`} sub={`うち見込み度A ${formatQuantity(overview.activeA)}件`} />
          <Stat label={LEAD_STATUSES.dormant} value={`${formatQuantity(overview.dormant)}件`} sub="次のお祭りの前に連絡" />
          <Stat label="今年の受注" value={`${formatQuantity(overview.wonThisYear)}団体`} sub="特注の案件から" />
        </div>
      )}

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>見込み顧客</span>
          <span className="text-xs font-normal opacity-90">次のフォロー日が近い順</span>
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
            <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="見込み度で絞り込む">
              <span className="mr-1 text-ink-muted">見込み度</span>
              {(["", ...LEAD_RANKS] as (LeadRank | "")[]).map((r) => {
                const current = filter.rank === r;
                return (
                  <Link
                    key={r || "all"}
                    href={hrefWith({ rank: r })}
                    aria-current={current ? "true" : undefined}
                    className={`inline-flex min-h-9 items-center rounded-full border px-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      current ? "border-primary bg-primary font-bold text-white" : "border-line-strong bg-surface hover:bg-canvas"
                    }`}
                  >
                    {r || "すべて"}
                  </Link>
                );
              })}
            </div>
            <form method="get" className="flex flex-wrap items-center gap-2">
              {filter.status !== "following" && <input type="hidden" name="status" value={filter.status} />}
              {filter.rank && <input type="hidden" name="rank" value={filter.rank} />}
              <TextInput name="q" defaultValue={filter.q} maxLength={100} placeholder="団体名で探す" className="w-60" aria-label="団体名で探す" />
              <button type="submit" className={buttonClassName("secondary")}>
                検索
              </button>
            </form>
          </div>

          {!data ? (
            <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
          ) : data.rows.length === 0 ? (
            <EmptyState
              message={
                filter.q || filter.rank || filter.status !== "following"
                  ? "この条件の見込み顧客はありません。"
                  : "見込み顧客はまだありません。特注の案件を作ると、団体ごとに自動で載ります。"
              }
            />
          ) : (
            <>
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>団体名</th>
                      <th className={TABLE_HEAD_CELL}>地域</th>
                      <th className={TABLE_HEAD_CELL}>見込み度</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>案件</th>
                      <th className={TABLE_HEAD_CELL}>最新の案件</th>
                      <th className={TABLE_HEAD_CELL}>次のフォロー</th>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                      <th className={TABLE_HEAD_CELL}>担当</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.id} className={TABLE_BODY_ROW}>
                        <td className="px-3 py-2">
                          <Link href={leadUrl(r.id)} className="font-bold text-primary hover:underline">
                            {r.organizationName}
                          </Link>
                        </td>
                        <td className="px-3 py-2">{r.area ?? "−"}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge tone={LEAD_RANK_TONES[r.rank]}>{r.rank}</Badge>{" "}
                          <span className="tabular-nums text-ink-muted">{r.score}点</span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.quoteCount)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{quoteStatusLabel(r.latestQuoteStatus)}</td>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                          {r.nextFollowOn ? (
                            <>
                              {followText(r.nextFollowOn)}
                              {r.nextFollowOn <= today && r.status !== "closed" && (
                                <>
                                  {" "}
                                  {r.nextFollowOn < today ? <Badge tone="danger">期限切れ</Badge> : <Badge tone="warning">今日</Badge>}
                                </>
                              )}
                            </>
                          ) : (
                            "−"
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge tone={LEAD_STATUS_TONES[r.status]}>{LEAD_STATUSES[r.status]}</Badge>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.assigneeName ?? "−"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination total={data.total} page={filter.page} pageSize={LEAD_RULES.pageSize} hrefOf={hrefOf} />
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
