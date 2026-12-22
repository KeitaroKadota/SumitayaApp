import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { ABC_RANKS, type AbcRank } from "@/utils/abc";
import { getAbcOverview } from "@/utils/abcServer";
import { formatDate, formatDateShort, formatPercent, formatQuantity, formatTime } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { getSalesDateRange } from "@/utils/salesData";
import { lastTwelveMonths, yearMonthLabel } from "@/utils/salesPeriod";
import { Alert } from "@/components/Alert";
import { EmptyState } from "@/components/EmptyState";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX_SHORT } from "@/components/tableStyle";
import { runAbcAction } from "./actions";
import { AbcCalcForm } from "./AbcCalcForm";
import { RANK_STYLE, RankMark } from "./RankMark";

// 計算に時間がかかるため(商品数 約17,000点。A-02 7章)
export const maxDuration = 120;

const periodText = (from: string, to: string) => `${yearMonthLabel(from.slice(0, 7))}〜${yearMonthLabel(to.slice(0, 7))}`;

// G01 ABC分析(A-02 EV-01。2026-12-22 に 02 の「G01 の見直し」の形にした)
export default async function AbcPage() {
  // 手順1
  await requireAccess("sales", "/admin/sales/abc");
  // 手順2 期間の既定(直近12か月。ABC_SETTINGS.periodMonths)
  const def = lastTwelveMonths(todayJST());

  // 手順3〜5
  let range: Awaited<ReturnType<typeof getSalesDateRange>> = { first: null, last: null };
  let overview: Awaited<ReturnType<typeof getAbcOverview>> | null = null;
  try {
    range = await getSalesDateRange();
    overview = await getAbcOverview();
  } catch (e) {
    console.error("ABC分析の画面を読み込めませんでした:", e instanceof Error ? e.message : e);
  }
  const rangeText = range.first && range.last ? `${formatDate(range.first)}〜${formatDate(range.last)}` : "まだ売上がありません";
  const ranked = overview ? ABC_RANKS.reduce((s, r) => s + overview.rankCounts[r], 0) : 0;
  // 手順6 最後に反映した回(マスタに無い商品コードの数)
  const lastApplied = overview?.runs.find((r) => r.status === "applied") ?? null;
  const unlinked = lastApplied?.summary.unlinked ?? 0;
  const lastRunText = lastApplied
    ? `${formatDate(lastApplied.createdAt)}（期間 ${periodText(lastApplied.periodFrom, lastApplied.periodTo)}）`
    : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">ABC分析</h1>
        </div>
      </div>
      <AbcCalcForm action={runAbcAction} defaultFrom={def.from} defaultTo={def.to} salesRangeText={rangeText} lastRunText={lastRunText} />

      {!overview ? (
        <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : (
        <>
          {/* 主役のカード: 今の商品マスタのランク */}
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
              <span>今の商品マスタのランク</span>
              {overview.lastRankedAt && <span className="text-xs font-normal opacity-90">{formatDate(overview.lastRankedAt)} 反映</span>}
            </h2>
            <div className="flex flex-col gap-5 p-5">
              <div className="flex flex-wrap gap-3">
                {ABC_RANKS.map((r) => (
                  <RankTile
                    key={r}
                    rank={r}
                    count={overview.rankCounts[r]}
                    productShare={ranked > 0 ? overview.rankCounts[r] / ranked : 0}
                    amountShare={overview.shares?.[r].amount ?? null}
                    frequencyShare={overview.shares?.[r].frequency ?? null}
                  />
                ))}
              </div>
              {overview.rankCounts.none > 0 && (
                <p className="-mt-2 text-xs text-ink-muted">ランク無し {formatQuantity(overview.rankCounts.none)}商品（新しく登録した商品など）</p>
              )}
              {ranked > 0 && (
                <div className="flex flex-col gap-2.5">
                  <ShareBar label="商品数" shares={Object.fromEntries(ABC_RANKS.map((r) => [r, overview.rankCounts[r] / ranked])) as Record<AbcRank, number>} />
                  {overview.shares && (
                    <>
                      <ShareBar label="売上" shares={Object.fromEntries(ABC_RANKS.map((r) => [r, overview.shares![r].amount])) as Record<AbcRank, number>} />
                      <ShareBar label="売れた回数" shares={Object.fromEntries(ABC_RANKS.map((r) => [r, overview.shares![r].frequency])) as Record<AbcRank, number>} />
                    </>
                  )}
                </div>
              )}
              {unlinked > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning">
                  <span>マスタに無い商品コード {formatQuantity(unlinked)}件は、ランクを付けられていません（発注の提案にも使われません）。</span>
                  <Link href="/admin/sales" className="ml-auto font-bold underline-offset-2 hover:underline">
                    結び付けをやり直す →
                  </Link>
                </div>
              )}
            </div>
          </section>

          {/* 脇のカード: 計算の記録 */}
          <section className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-4">
            <h2 className="flex items-center gap-1.5 font-bold">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-ink-muted" aria-hidden="true">
                <path d="M8 6h13M8 12h13M8 18h13" />
                <circle cx="4" cy="6" r="1" />
                <circle cx="4" cy="12" r="1" />
                <circle cx="4" cy="18" r="1" />
              </svg>
              計算の記録
            </h2>
            {overview.runs.length === 0 ? (
              <EmptyState message="計算の記録はまだありません。" />
            ) : (
              <div className={TABLE_SCROLL_BOX_SHORT}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>計算した日時</th>
                      <th className={TABLE_HEAD_CELL}>期間</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>A / B / C</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>ランクが変わった商品</th>
                      <th className={TABLE_HEAD_CELL}>計算した人</th>
                      <th className={TABLE_HEAD_CELL}>
                        <span className="sr-only">操作</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.runs.map((r) => (
                      <tr key={r.id} className={TABLE_BODY_ROW}>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                          {formatDateShort(r.createdAt)} {formatTime(r.createdAt)}
                          {r.status !== "applied" && <span className="ml-2 text-xs text-ink-muted">（{r.status}）</span>}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{periodText(r.periodFrom, r.periodTo)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatQuantity(r.summary.A ?? 0)} / {formatQuantity(r.summary.B ?? 0)} / {formatQuantity(r.summary.C ?? 0)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.summary.changed ?? 0)}</td>
                        <td className="px-3 py-2">{r.createdByName ?? "−"}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Link href={`/admin/sales/abc/${r.id}`} className="font-bold text-primary hover:underline">
                            結果を見る →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// ランクのタイル(商品数・割合・売上と回数の割合・発注の方針)
function RankTile({
  rank,
  count,
  productShare,
  amountShare,
  frequencyShare,
}: {
  rank: AbcRank;
  count: number;
  productShare: number;
  amountShare: number | null;
  frequencyShare: number | null;
}) {
  const s = RANK_STYLE[rank];
  return (
    <div className="flex min-w-[220px] flex-1 flex-col gap-1.5 rounded-lg border border-line bg-surface px-4 py-3.5" style={{ borderLeft: `6px solid ${s.bg}` }}>
      <div className="flex items-center gap-2">
        <RankMark rank={rank} size={26} />
        <span className="font-bold">{s.name}</span>
      </div>
      <div className="text-2xl font-bold tabular-nums">
        {formatQuantity(count)}
        <span className="text-sm font-normal text-ink-muted">商品（{formatPercent(productShare)}）</span>
      </div>
      {amountShare !== null && frequencyShare !== null && (
        <div className="text-xs text-ink-muted">
          売上の <b className="text-ink">{formatPercent(amountShare)}</b>・売れた回数の <b className="text-ink">{formatPercent(frequencyShare)}</b>
        </div>
      )}
      <div className="text-xs text-ink-muted">発注: {s.policy}</div>
    </div>
  );
}

// A・B・C の100%の積み上げの棒
function ShareBar({ label, shares }: { label: string; shares: Record<AbcRank, number> }) {
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-2.5">
      <span className="text-sm font-bold">{label}</span>
      <div className="flex h-[26px] gap-0.5" role="img" aria-label={`${label}の割合: ${ABC_RANKS.map((r) => `${r} ${formatPercent(shares[r])}`).join("、")}`}>
        {ABC_RANKS.map((r, i) =>
          shares[r] > 0 ? (
            <div
              key={r}
              title={`${r} ${formatPercent(shares[r])}`}
              className={`flex items-center overflow-hidden whitespace-nowrap px-2 text-xs font-bold ${i === 0 ? "rounded-l" : ""} ${i === ABC_RANKS.length - 1 ? "rounded-r" : ""}`}
              style={{ width: `${shares[r] * 100}%`, background: RANK_STYLE[r].bg, color: RANK_STYLE[r].fg }}
            >
              {shares[r] >= 0.08 ? `${r} ${formatPercent(shares[r])}` : ""}
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}
