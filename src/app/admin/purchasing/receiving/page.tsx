import Link from "next/link";
import { canAccess, requireAccess } from "@/utils/auth";
import { ITEM_CODES_URL, SLIPS_URL } from "@/utils/deliverySlipServer";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { getCalendar, type CalendarDay } from "@/utils/holidays";
import { listActiveSuppliers } from "@/utils/masters";
import {
  RECEIVING_URL,
  countReceiving,
  countReceivingViews,
  countReviewReasons,
  isReceivingView,
  listReceiving,
  receivingUrl,
  type ReceivingFilter,
  type ReceivingView,
} from "@/utils/receiving";
import { MATCH_STATUSES, RECEIVING_RULES, type MatchStatus } from "@/utils/receivingMatch";
import { isValidDateStr } from "@/utils/textNormalize";
import { Alert } from "@/components/Alert";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VIEWS: [ReceivingView, string][] = [
  ["review", "要確認"],
  ["waiting", "照合待ち"],
  ["accepted", "検収済み"],
  ["all", "すべて"],
];
// 検収の結果の色(自動検収・確認して検収 緑、発注なし 灰)と棒の色
const MATCH_TONE: Record<MatchStatus, { tag: string; bar: string }> = {
  auto_accepted: { tag: "bg-success-soft text-success", bar: "bg-success" },
  reviewed: { tag: "bg-success-soft text-success", bar: "bg-primary" },
  no_order: { tag: "bg-[#EEEDEA] text-ink-muted", bar: "bg-[#B8B4AC]" },
  needs_review: { tag: "bg-[#FCEDEA] text-danger", bar: "bg-danger" },
};
const Pill = ({ tone, children }: { tone: string; children: React.ReactNode }) => (
  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${tone}`}>{children}</span>
);

// G01 検収の一覧(C-02 02 G01・03 EV-09。2026-12-23 案2: タイル・表示のタブ・右に注意と内訳)。機能キー purchasing。
// 条件は URL の ?view=&supplier=&from=&to=&page= で持つ
export default async function ReceivingListPage({
  searchParams,
}: {
  // (props の型は PageProps<"/admin/purchasing/receiving"> と同じ形。型の生成〔next typegen〕の前でも通るように書いた)
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // 手順1
  const me = await requireAccess("purchasing", RECEIVING_URL);
  const params = await searchParams;

  const viewParam = str(params.view);
  const supplierParam = str(params.supplier);
  const fromParam = str(params.from);
  const toParam = str(params.to);
  // 手順2: 既定は「要確認」
  const filter: ReceivingFilter = {
    view: isReceivingView(viewParam) ? viewParam : "review",
    supplierId: UUID_PATTERN.test(supplierParam) ? supplierParam : "",
    from: isValidDateStr(fromParam) ? fromParam : "",
    to: isValidDateStr(toParam) ? toParam : "",
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));

  // 手順3
  const [{ total, items }, views, counts, reasons, suppliers] = await Promise.all([
    listReceiving(filter, page),
    countReceivingViews({ supplierId: filter.supplierId, from: filter.from, to: filter.to }),
    countReceiving(),
    countReviewReasons(),
    listActiveSuppliers(),
  ]);
  const monthKeys: MatchStatus[] = ["auto_accepted", "reviewed", "no_order"];
  const monthTotal = monthKeys.reduce((a, k) => a + counts.month[k], 0);
  const autoRate = monthTotal > 0 ? Math.round((counts.month.auto_accepted / monthTotal) * 100) : null;
  const reviewNow = views.review;
  const monthMax = Math.max(1, ...monthKeys.map((k) => counts.month[k]));
  const reasonMax = Math.max(1, ...reasons.map((r) => r.count));
  const days = items.map((s) => s.deliveryDate).filter((d): d is string => Boolean(d)).sort();
  const calendar = days.length > 0 ? await getCalendar(days[0], days[days.length - 1]) : new Map<string, CalendarDay>();

  const hrefOf = (p: number, view: ReceivingView = filter.view) => {
    const sp = new URLSearchParams();
    if (view !== "review") sp.set("view", view);
    if (filter.supplierId) sp.set("supplier", filter.supplierId);
    if (filter.from) sp.set("from", filter.from);
    if (filter.to) sp.set("to", filter.to);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `${RECEIVING_URL}${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">検収</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={SLIPS_URL}>納品書へ</LinkButton>
          {canAccess(me.roles, "sales") && <LinkButton href="/admin/purchase-orders">発注へ</LinkButton>}
          <LinkButton href={ITEM_CODES_URL}>品番の対応表</LinkButton>
        </div>
      </div>
      {str(params.done) === "accepted" && <Alert tone="success">検収しました。CROSS MALL の在庫に入荷を入力してください。</Alert>}

      <div className="flex flex-wrap gap-3">
        <Stat label="要確認" value={`${formatQuantity(reviewNow)}件`} sub="発注と数・単価が合わない" tone={reviewNow > 0 ? "danger" : ""} href={hrefOf(1, "review")} />
        <Stat label="照合待ち" value={`${formatQuantity(views.waiting)}件`} sub="確定した納品書" href={hrefOf(1, "waiting")} />
        <Stat
          label={`今月の検収`}
          value={`${formatQuantity(monthTotal)}件`}
          sub={autoRate === null ? "まだありません" : `うち自動 ${formatQuantity(counts.month.auto_accepted)}件（${autoRate}%）`}
        />
      </div>

      <div className="flex flex-wrap items-start gap-4">
        {/* 主役: 検収の一覧 */}
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>検収の一覧</span>
            <span className="text-xs font-normal opacity-90">未検収を上に、納品日の新しい順</span>
          </h2>
          <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="表示">
            {VIEWS.map(([k, label]) => {
              const current = filter.view === k;
              return (
                <Link
                  key={k}
                  href={hrefOf(1, k)}
                  aria-current={current ? "page" : undefined}
                  className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {label}
                  <span className="text-xs font-normal">{formatQuantity(views[k])}</span>
                </Link>
              );
            })}
          </nav>
          <div className="flex flex-col gap-3 p-5">
            <form method="get" className="flex flex-wrap items-end gap-3">
              {filter.view !== "review" && <input type="hidden" name="view" value={filter.view} />}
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
              <Field id="from" label="納品日（から）">
                <TextInput id="from" name="from" type="date" defaultValue={filter.from} className="w-44" />
              </Field>
              <Field id="to" label="納品日（まで）">
                <TextInput id="to" name="to" type="date" defaultValue={filter.to} className="w-44" />
              </Field>
              <button type="submit" className={buttonClassName("secondary")}>
                検索
              </button>
            </form>

            {items.length === 0 ? (
              <EmptyState message="条件に合う納品書はありません。" />
            ) : (
              <>
                <div className={TABLE_SCROLL_BOX}>
                  <table className="w-full text-sm">
                    <thead className="text-left whitespace-nowrap">
                      <tr>
                        <th className={TABLE_HEAD_CELL}>納品日</th>
                        <th className={TABLE_HEAD_CELL}>仕入先</th>
                        <th className={TABLE_HEAD_CELL}>伝票番号</th>
                        <th className={`${TABLE_HEAD_CELL} text-right`}>合計（円）</th>
                        <th className={TABLE_HEAD_CELL}>理由</th>
                        <th className={TABLE_HEAD_CELL}>状態</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((s) => {
                        const day = s.deliveryDate ? calendar.get(s.deliveryDate) : undefined;
                        // 休業日は「休」、祝日で営業する日は「祝」(00_画面共通ルール 6.2)
                        const mark = day?.isClosed ? "休" : day?.kind === "national" ? "祝" : "";
                        const accepted = s.status === "accepted";
                        return (
                          <tr key={s.id} className={`${TABLE_BODY_ROW} align-top`}>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                              <Link href={receivingUrl(s.id)} className="font-bold text-primary hover:underline">
                                {s.deliveryDate ? formatDateShort(s.deliveryDate) : "（未入力）"}
                              </Link>
                              {mark && <span className="ml-1 text-ink-muted">{mark}</span>}
                            </td>
                            <td className="px-3 py-2">{s.supplierName ?? "（不明）"}</td>
                            <td className="px-3 py-2 tabular-nums">{s.slipNo ?? ""}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{s.total === null ? "" : formatQuantity(s.total)}</td>
                            <td className="px-3 py-2">
                              {!accepted && (
                                <span className="flex flex-wrap gap-1">
                                  {s.reviewReasons.map((r) => (
                                    <span
                                      key={r}
                                      className="rounded border border-warning-line bg-warning-soft px-1.5 py-0.5 text-xs font-bold whitespace-nowrap text-warning"
                                    >
                                      {r}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              {accepted ? (
                                <Pill tone={s.matchStatus ? MATCH_TONE[s.matchStatus].tag : "bg-success-soft text-success"}>
                                  {s.matchStatus ? MATCH_STATUSES[s.matchStatus] : "検収済み"}
                                </Pill>
                              ) : s.status === "confirmed" ? (
                                <Pill tone="bg-primary-soft text-primary">照合待ち</Pill>
                              ) : (
                                <Pill tone="bg-[#FCEDEA] text-danger">要確認</Pill>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination total={total} page={page} pageSize={RECEIVING_RULES.pageSize} hrefOf={(p) => hrefOf(p)} />
              </>
            )}
          </div>
        </section>

        {/* 脇: CROSS MALL の注意・要確認の理由・今月の検収の内訳 */}
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <section className="flex flex-col gap-1.5 rounded-lg border border-warning-line bg-warning-soft p-4 text-sm">
            <h2 className="font-bold text-warning">⚠ 検収したら CROSS MALL にも入荷を入れてください</h2>
            <p>検収した数はアプリの在庫に足すだけです。次に CROSS MALL から在庫を取り込むと、CROSS MALL の数に置き換わります。</p>
          </section>
          <section className="overflow-hidden rounded-lg border border-line bg-surface text-sm">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">要確認の理由</h2>
            <div className="flex flex-col gap-2 p-4">
              {reasons.length === 0 ? (
                <p className="text-ink-muted">要確認の納品書はありません。</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {reasons.map((r) => (
                    <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-2">
                      <span className="truncate" title={r.label}>
                        {r.label}
                      </span>
                      <span className="h-2 rounded-full bg-[#EEEDEA]" aria-hidden="true">
                        <span className="block h-2 rounded-full bg-warning" style={{ width: `${(r.count / reasonMax) * 100}%` }} />
                      </span>
                      <b className="text-right tabular-nums">{formatQuantity(r.count)}</b>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-ink-muted">1件の納品書に理由がいくつもあるときは、それぞれ数えます。</p>
            </div>
          </section>
          <section className="overflow-hidden rounded-lg border border-line bg-surface text-sm">
            <h2 className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 font-bold text-white">
              <span>今月の検収</span>
              <span className="text-xs font-normal opacity-90">{formatQuantity(monthTotal)}件</span>
            </h2>
            <ul className="flex flex-col gap-1.5 p-4">
              {monthKeys.map((k) => (
                <li key={k} className="grid grid-cols-[minmax(0,7rem)_1fr_2.5rem] items-center gap-2">
                  <span>{MATCH_STATUSES[k]}</span>
                  <span className="h-2 rounded-full bg-[#EEEDEA]" aria-hidden="true">
                    <span className={`block h-2 rounded-full ${MATCH_TONE[k].bar}`} style={{ width: `${(counts.month[k] / monthMax) * 100}%` }} />
                  </span>
                  <b className="text-right tabular-nums">{formatQuantity(counts.month[k])}</b>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

// 数字のタイル(押すとその表示の一覧へ)
function Stat({ label, value, sub, tone = "", href }: { label: string; value: string; sub: string; tone?: "danger" | ""; href?: string }) {
  const cls = `flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${tone === "danger" ? "border-danger bg-[#FCEDEA]" : "border-line bg-surface"}`;
  const body = (
    <>
      <span className={`text-xs ${tone ? "font-bold text-danger" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${tone ? "text-danger" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </>
  );
  return href ? (
    <Link href={href} className={`${cls} hover:brightness-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
