import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { getSalesSettings } from "@/utils/appSettings";
import { SALES_KINDS, type SalesImportKind } from "@/utils/csvImport/kinds/salesColumns";
import { formatDate, formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { getSalesRangeByGroup, type SalesGroupRange } from "@/utils/salesData";
import { listSalesBatches, type SalesBatchSummary } from "@/utils/salesImport";
import { addMonths, monthStart, monthsBetween, yearMonthLabel } from "@/utils/salesPeriod";
import { Badge } from "@/components/Badge";
import { CHANNEL_COLORS } from "../salesChart";
import { batchStatusOf } from "./batchStatus";
import { CutoverPanel } from "./CutoverPanel";
import { SalesImportForm, type ImportKindOption } from "./SalesImportForm";

// 店舗・ネットの色(売上の一覧のグラフと同じ。ネットはいちばん多い futureshop の橙)
const GROUP_STYLE = {
  store: { label: "店舗", color: CHANNEL_COLORS.store },
  net: { label: "ネット", color: CHANNEL_COLORS.futureshop },
} as const;
const RECENT_COUNT = 3;

// 取り込むもののカード(02 G02 の見直し)
const kindOption = (kind: SalesImportKind, cutover: string | null): ImportKindOption =>
  kind === "sales_pos"
    ? {
        value: kind,
        label: "店舗（POS）の売上",
        description: "レジから書き出した売上のCSV。店舗の売上はここからだけ入ります。",
        badge: "よく使う",
        tone: "store",
      }
    : {
        value: kind,
        label: "ネットの受注（過去分）",
        description: `CROSS MALL の受注CSV。${cutover ? `切替日（${formatDate(cutover)}）より前の分だけ。` : "切替日より前の分だけ。"}`,
        badge: "ふだんは使わない",
        tone: "net",
      };

// G02 売上の取り込み(確認→登録)(A-01 EV-01)
export default async function SalesImportPage({ searchParams }: { searchParams: Promise<{ cutover?: string | string[] }> }) {
  // EV-01 手順1
  await requireAccess("sales", "/admin/sales/import");
  const { cutover } = await searchParams;

  // 手順3 右の列の材料(読めなくても取り込みは使えるようにする)
  let ranges: SalesGroupRange[] | null = null;
  let recent: SalesBatchSummary[] | null = null;
  let cutoverDate: string | null = null;
  try {
    ranges = await getSalesRangeByGroup();
  } catch (e) {
    console.error("売上の期間を読み込めませんでした:", e instanceof Error ? e.message : e);
  }
  try {
    recent = (await listSalesBatches(SALES_KINDS.map((k) => k.kind), 1)).batches.slice(0, RECENT_COUNT);
  } catch (e) {
    console.error("取り込みの記録を読み込めませんでした:", e instanceof Error ? e.message : e);
  }
  try {
    cutoverDate = (await getSalesSettings()).crossmallCutoverDate;
  } catch {
    cutoverDate = null;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">売上の取り込み</h1>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[999_1_560px]">
          {/* 手順2 取り込みの種類を選択肢に出す */}
          <SalesImportForm kinds={SALES_KINDS.map((k) => kindOption(k.kind, cutoverDate))} />
        </div>

        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-3.5 lg:max-w-[380px]">
          <Coverage ranges={ranges} today={todayJST()} />
          <RecentImports batches={recent} />
          {/* EV-10 ネットの売上の切替日(2026-12-14) */}
          <CutoverPanel result={typeof cutover === "string" ? cutover : undefined} />
        </aside>
      </div>
    </div>
  );
}

// 入っている売上の期間(店舗・ネット)。横軸は全体の最初の月〜今月
function Coverage({ ranges, today }: { ranges: SalesGroupRange[] | null; today: string }) {
  const body = (() => {
    if (ranges === null) return <p className="text-sm text-ink-muted">読み込めませんでした。</p>;
    if (ranges.length === 0) return <p className="text-sm text-ink-muted">まだ売上がありません。</p>;
    const start = monthStart([...ranges].sort((a, b) => a.first.localeCompare(b.first))[0].first);
    const months = monthsBetween(start, monthStart(today));
    const total = Math.max(1, months.length);
    const idx = (date: string) => Math.max(0, months.indexOf(date.slice(0, 7)));
    const mid = months[Math.floor((months.length - 1) / 2)];
    return (
      <div className="flex flex-col gap-2">
        {ranges.map((r) => {
          const s = GROUP_STYLE[r.group];
          const left = (idx(r.first) / total) * 100;
          const width = ((idx(r.last) - idx(r.first) + 1) / total) * 100;
          return (
            <div key={r.group} className="grid grid-cols-[52px_1fr_112px] items-center gap-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
                {s.label}
              </span>
              <span className="relative h-3 rounded-full bg-[#F1F0EC]" aria-hidden="true">
                <span className="absolute inset-y-0 rounded-full" style={{ left: `${left}%`, width: `${width}%`, background: s.color }} />
              </span>
              <span className="tabular-nums text-ink-muted">
                {r.first.slice(0, 7).replace("-", "/")}〜{r.last.slice(0, 7).replace("-", "/")}
              </span>
            </div>
          );
        })}
        <div className="grid grid-cols-[52px_1fr_112px] gap-2.5 text-[11px] text-ink-muted">
          <span />
          <span className="flex justify-between tabular-nums">
            <span>{months[0].replace("-", "/")}</span>
            {months.length > 2 && <span>{mid.replace("-", "/")}</span>}
            <span>{months[months.length - 1].replace("-", "/")}</span>
          </span>
          <span />
        </div>
      </div>
    );
  })();

  // A-01-仮-17 店舗の最後の月が先月より前なら、入れ忘れの注意を出す
  const store = ranges?.find((r) => r.group === "store");
  const prevMonth = addMonths(monthStart(today), -1).slice(0, 7);
  const storeNote =
    ranges === null || ranges.length === 0
      ? null
      : !store
        ? "店舗の売上がまだありません。レジの売上のCSVを入れてください。"
        : store.last.slice(0, 7) < prevMonth
          ? `店舗の売上は ${yearMonthLabel(store.last.slice(0, 7))}の分までです。${yearMonthLabel(
              addMonths(monthStart(store.last), 1).slice(0, 7)
            )}の分のCSVを入れてください。`
          : null;

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <h2 className="font-bold">入っている売上の期間</h2>
      {body}
      {storeNote && (
        <p className="rounded-md border border-warning-line bg-warning-soft px-2.5 py-2 text-xs text-warning">{storeNote}</p>
      )}
    </section>
  );
}

// 最近の取り込み(新しい順3件)
function RecentImports({ batches }: { batches: SalesBatchSummary[] | null }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">最近の取り込み</h2>
        <Link
          href="/admin/sales/import/history"
          className="text-sm font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          すべて見る →
        </Link>
      </div>
      {batches === null ? (
        <p className="text-sm text-ink-muted">読み込めませんでした。</p>
      ) : batches.length === 0 ? (
        <p className="text-sm text-ink-muted">まだありません。</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {batches.map((b) => {
            const st = batchStatusOf(b);
            const isStore = b.kind === "sales_pos";
            const rows = b.counts.add + b.counts.change + b.counts.same + b.counts.delete + b.counts.skip + b.counts.error;
            return (
              <li key={b.id} className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <span
                    className="inline-block size-2 shrink-0 rounded-sm"
                    style={{ background: isStore ? GROUP_STYLE.store.color : GROUP_STYLE.net.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate tabular-nums">
                    {formatDateShort(b.createdAt)} {isStore ? "店舗" : "ネット"} {formatQuantity(rows)}行
                  </span>
                </span>
                <Badge tone={st.tone}>{st.label}</Badge>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
