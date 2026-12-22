import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { ABC_RANKS, type AbcRank } from "@/utils/abc";
import { ABC_RESULTS_PAGE_SIZE, getAbcRun, listAbcResults } from "@/utils/abcServer";
import { formatDateTime, formatQuantity } from "@/utils/format";
import { yearMonthLabel } from "@/utils/salesPeriod";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { Pagination } from "@/components/Pagination";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { RankMark } from "../RankMark";

const SCORE: Record<AbcRank, number> = { A: 3, B: 2, C: 1 };

// 絞り込みのボタン(すべて／ランクが変わった／A／B／C)
type FilterKey = "all" | "changed" | AbcRank;
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "すべて" },
  { key: "changed", label: "ランクが変わった" },
  ...ABC_RANKS.map((r) => ({ key: r, label: r })),
];

// G02 計算の結果の詳細(A-02 EV-06。2026-12-22 に 02 の「G02 の見直し」の形にした)
export default async function AbcRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ runId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { runId } = await params;
  const sp = await searchParams;
  // 手順1
  await requireAccess("sales", `/admin/sales/abc/${runId}`);
  // 手順2 回と件数。無ければ G01 へ
  const run = await getAbcRun(runId);
  if (!run) redirect("/admin/sales/abc");
  const s = run.summary;

  // 手順3 条件。view が無いときは、変わった商品があれば「ランクが変わった」、無ければ「すべて」(A-02-仮-07)
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const viewParam = str("view");
  const changedOnly = viewParam === "changed" || (viewParam === "" && (s.changed ?? 0) > 0);
  const rankParam = str("rank");
  const rank = !changedOnly && (ABC_RANKS as string[]).includes(rankParam) ? (rankParam as AbcRank) : "";
  const current: FilterKey = changedOnly ? "changed" : rank || "all";
  const q = str("q").slice(0, 100);
  const pageNum = Number(str("page"));
  const page = Number.isInteger(pageNum) && pageNum >= 1 ? pageNum : 1;
  const { total, rows } = await listAbcResults(run.id, { changedOnly, rank, q, page });
  const calculated = str("calculated");

  const hrefWith = (f: FilterKey, p = 1) => {
    const u = new URLSearchParams({ view: f === "changed" ? "changed" : "all" });
    if (f !== "all" && f !== "changed") u.set("rank", f);
    if (q) u.set("q", q);
    if (p > 1) u.set("page", String(p));
    return `/admin/sales/abc/${run.id}?${u}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">ABC分析の結果</h1>
      </div>

      {/* 計算の回のまとめ */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-primary">
          {formatDateTime(run.createdAt)} に計算{run.status === "applied" ? "" : `（${run.status}）`}
          {run.createdByName ? `（${run.createdByName}）` : ""}
        </span>
        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-primary">
          期間 {yearMonthLabel(run.periodFrom.slice(0, 7))}〜{yearMonthLabel(run.periodTo.slice(0, 7))}
        </span>
        {ABC_RANKS.map((r) => (
          <span key={r} className="inline-flex items-center gap-1 tabular-nums">
            <RankMark rank={r} size={20} />
            {formatQuantity(s[r] ?? 0)}
          </span>
        ))}
        <span className="text-ink-muted tabular-nums">
          ／ランクが変わった商品 {formatQuantity(s.changed ?? 0)}（上がった {formatQuantity(s.up ?? 0)}・下がった {formatQuantity(s.down ?? 0)}）・マスタに無い{" "}
          {formatQuantity(s.unlinked ?? 0)}・新商品 {formatQuantity(s.newProducts ?? 0)}
        </span>
      </div>
      {calculated && <Alert tone="success">計算して、{formatQuantity(Number(calculated))}商品のランクを変えました。</Alert>}
      {(s.warnings ?? []).map((w) => (
        <Alert key={w} tone="warning">
          {w}
        </Alert>
      ))}

      {/* 主役のカード: 商品ごとのランク */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>商品ごとのランク（売上の多い順）</span>
          <span className="text-xs font-normal opacity-90">{formatQuantity(s.total ?? 0)}商品</span>
        </h2>
        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <nav className="inline-flex overflow-hidden rounded-md border border-line-strong text-sm" aria-label="絞り込み">
              {FILTERS.map((f, i) => (
                <Link
                  key={f.key}
                  href={hrefWith(f.key)}
                  aria-current={current === f.key ? "true" : undefined}
                  className={`inline-flex min-h-9 items-center px-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
                    i > 0 ? "border-l border-line-strong" : ""
                  } ${current === f.key ? "bg-primary font-bold text-white" : "bg-surface text-ink hover:bg-canvas"}`}
                >
                  {f.label}
                </Link>
              ))}
            </nav>
            <form method="get" className="flex items-center gap-2">
              <input type="hidden" name="view" value={changedOnly ? "changed" : "all"} />
              {rank && <input type="hidden" name="rank" value={rank} />}
              <label htmlFor="q" className="sr-only">
                商品
              </label>
              <TextInput id="q" name="q" defaultValue={q} placeholder="商品のコード・名前" className="w-56" />
              <SubmitButton variant="secondary" pendingText="表示中…">
                表示
              </SubmitButton>
            </form>
            <span className="ml-auto text-xs text-ink-muted">「金額」「回数」は、それぞれの物差しだけで見たときのランクです</span>
          </div>

          {rows.length === 0 ? (
            <EmptyState message="この条件の商品はありません。" />
          ) : (
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>順位</th>
                    <th className={TABLE_HEAD_CELL}>コード</th>
                    <th className={TABLE_HEAD_CELL}>商品名</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>売上（円・税抜）</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>累積（％）</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>売れた回数</th>
                    <th className={TABLE_HEAD_CELL}>金額</th>
                    <th className={TABLE_HEAD_CELL}>回数</th>
                    <th className={TABLE_HEAD_CELL}>ランク</th>
                    <th className={TABLE_HEAD_CELL}>前回から</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.productCode} className={TABLE_BODY_ROW}>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.order)}</td>
                      <td className="px-3 py-2 tabular-nums">{r.productCode}</td>
                      <td className={`px-3 py-2 ${r.productId ? "" : "text-ink-muted"}`}>
                        {r.productId ? r.name : `（マスタに無い）${r.name ?? ""}`}
                        {r.isNewProduct && (
                          <span className="ml-1">
                            <Badge tone="ai">新</Badge>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.salesAmount)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.amountCumShare.toFixed(1)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.frequency)}</td>
                      <td className="px-3 py-2">
                        <RankMark rank={r.amountRank} size={18} />
                      </td>
                      <td className="px-3 py-2">
                        <RankMark rank={r.frequencyRank} size={18} />
                      </td>
                      <td className="px-3 py-2">
                        <RankMark rank={r.rank} />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <RankChange productLinked={!!r.productId} previous={r.previousRank} now={r.rank} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination total={total} page={page} pageSize={ABC_RESULTS_PAGE_SIZE} hrefOf={(p) => hrefWith(current, p)} />
        </div>
      </section>
    </div>
  );
}

// 前回からの変わり方(B → A 上がった／変わらず／新しくランクが付いた／反映できません)
function RankChange({ productLinked, previous, now }: { productLinked: boolean; previous: AbcRank | null; now: AbcRank }) {
  if (!productLinked) return <span className="text-xs text-ink-muted">反映できません</span>;
  if (previous === now) return <span className="text-ink-muted">変わらず</span>;
  if (!previous)
    return (
      <span className="inline-flex items-center gap-1.5">
        <RankMark rank={now} size={18} />
        <b>新しく付いた</b>
      </span>
    );
  const up = SCORE[now] > SCORE[previous];
  return (
    <span className="inline-flex items-center gap-1.5">
      <RankMark rank={previous} size={18} />→<RankMark rank={now} size={18} />
      <b className={up ? "text-success" : "text-danger"}>{up ? "上がった" : "下がった"}</b>
    </span>
  );
}
