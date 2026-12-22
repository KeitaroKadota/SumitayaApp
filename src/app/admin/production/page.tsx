import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import {
  PRODUCTION_ADMIN_URL,
  PRODUCTION_RULES,
  PRODUCTION_STATUSES,
  firstLine,
  getProductionListSummary,
  listProductionOrders,
  parseProductionListFilter,
  type ProductionListFilter,
  type ProductionStatus,
} from "@/utils/productionOrders";
import { Alert } from "@/components/Alert";
import { EmptyState } from "@/components/EmptyState";
import { Pagination } from "@/components/Pagination";
import { SubmitButton } from "@/components/SubmitButton";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { createDraftsAction } from "./actions";
import { ProductionSourceBadge, ProductionStatusBadge } from "./ProductionBadges";

// 状態のタブ(02 G01 の見直し)
type StatusTab = ProductionListFilter["status"];
const STATUS_TABS: { key: StatusTab; label: string }[] = [
  { key: "open", label: "まだ終わっていない" },
  ...(Object.keys(PRODUCTION_STATUSES) as ProductionStatus[]).map((k) => ({ key: k as StatusTab, label: PRODUCTION_STATUSES[k] })),
  { key: "all", label: "すべて" },
];

// G01 製造指示の一覧(A-04 02 G01、03 EV-01・EV-07。2026-12-22 に 02 の「G01 の見直し」の形にした)
export default async function ProductionOrdersPage({ searchParams }: PageProps<"/admin/production">) {
  await requireAccess("production", PRODUCTION_ADMIN_URL);
  const params = await searchParams;
  const filter = parseProductionListFilter(params);
  const today = todayJST();
  let data: Awaited<ReturnType<typeof listProductionOrders>> | null = null;
  let summary: Awaited<ReturnType<typeof getProductionListSummary>> | null = null;
  try {
    [data, summary] = await Promise.all([listProductionOrders(filter), getProductionListSummary(today)]);
  } catch (e) {
    console.error("製造指示の一覧を読めませんでした:", e instanceof Error ? e.message : e);
  }
  const created = typeof params.created === "string" ? params.created : null;
  const hrefOf = (status: StatusTab, page = 1) => `${PRODUCTION_ADMIN_URL}?${new URLSearchParams({ status, page: String(page) })}`;
  const countOf = (k: StatusTab) => {
    if (!summary) return 0;
    const b = summary.byStatus;
    return k === "all" ? Object.values(b).reduce((s, x) => s + x.count, 0) : k === "open" ? b.draft.count + b.issued.count : b[k].count;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">製造指示</h1>
        </div>
        <form action={createDraftsAction}>
          <SubmitButton pendingText="作成中…">候補と受注した特注から下書きを作る</SubmitButton>
        </form>
        <p className="text-xs text-ink-muted">
          毎朝、予測で選ばれた「工場で作る候補」（自社縫製の商品）と、受注になった特注から、下書きを自動で作ります（納期の初めの値は、候補は
          {PRODUCTION_RULES.defaultDueDays}日後、特注は希望納期）。
        </p>
      </div>
      {created === "failed" ? (
        <Alert tone="error">下書きを作れませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : created === "0" ? (
        <Alert tone="info">新しく作る下書きはありませんでした。</Alert>
      ) : created && /^\d+$/.test(created) ? (
        <Alert tone="success">下書きを {formatQuantity(Number(created))}件作りました。</Alert>
      ) : null}

      {!data || !summary ? (
        <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : (
        <>
          {/* タイル: 下書き・工場で作っている・納期を過ぎた */}
          <div className="flex flex-wrap gap-3">
            <Stat label="下書き（まだ工場へ出していない）" value={`${formatQuantity(summary.byStatus.draft.count)}件`} sub="確かめて「工場へ指示を出す」" />
            <Stat
              label="工場で作っている（指示済み）"
              value={`${formatQuantity(summary.byStatus.issued.count)}件`}
              sub={`合わせて ${formatQuantity(summary.byStatus.issued.quantity)}個`}
            />
            <Stat
              label="納期を過ぎた"
              value={`${formatQuantity(summary.overdue.count)}件`}
              sub={summary.overdue.first ? `${summary.overdue.first.orderNo} ${summary.overdue.first.item}${summary.overdue.count > 1 ? " など" : ""}` : "ありません"}
              warn={summary.overdue.count > 0}
            />
          </div>

          {/* 主役のカード: 製造指示 */}
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
              <span>製造指示</span>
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
              {data.rows.length === 0 ? (
                <EmptyState message="この条件の製造指示はありません。" />
              ) : (
                <div className={TABLE_SCROLL_BOX}>
                  <table className="w-full text-sm">
                    <thead className="text-left">
                      <tr>
                        <th className={TABLE_HEAD_CELL}>指示番号</th>
                        <th className={TABLE_HEAD_CELL}>元</th>
                        <th className={TABLE_HEAD_CELL}>品番</th>
                        <th className={TABLE_HEAD_CELL}>品名・仕様</th>
                        <th className={`${TABLE_HEAD_CELL} text-right`}>数量</th>
                        <th className={TABLE_HEAD_CELL}>納期</th>
                        <th className={TABLE_HEAD_CELL}>状態</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((r) => {
                        const late = r.status === "issued" && r.dueOn < today;
                        return (
                          <tr key={r.id} className={TABLE_BODY_ROW}>
                            <td className="px-3 py-2 tabular-nums">
                              <Link href={`${PRODUCTION_ADMIN_URL}/${r.id}`} className="font-bold text-primary hover:underline">
                                {r.orderNo}
                              </Link>
                            </td>
                            <td className="px-3 py-2">
                              <ProductionSourceBadge source={r.source} />
                            </td>
                            <td className="px-3 py-2 font-mono">{r.productCode ?? "−"}</td>
                            <td className="px-3 py-2">{firstLine(r.itemDescription)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.quantity, "個")}</td>
                            <td className={`px-3 py-2 whitespace-nowrap tabular-nums ${late ? "font-bold text-danger" : ""}`}>
                              {formatDateShort(r.dueOn)}
                              {late && " 過ぎています"}
                            </td>
                            <td className="px-3 py-2">
                              <ProductionStatusBadge status={r.status} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Pagination total={data.total} page={filter.page} pageSize={PRODUCTION_RULES.pageSize} hrefOf={(p) => hrefOf(filter.status, p)} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

// 数字のタイル(warn のときは黄色。発注の一覧と同じ形)
function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`}>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
