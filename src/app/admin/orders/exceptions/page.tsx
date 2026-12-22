import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { getCalendar, type CalendarDay } from "@/utils/holidays";
import { toDateJST, todayJST } from "@/utils/jst";
import { ORDER_EXCEPTION_RULES, ORDER_EXCEPTION_RULE_CODES, isOrderExceptionRule, type OrderExceptionRule } from "@/utils/orderExceptionRules";
import {
  EXCEPTION_PAGE_SIZE,
  ORDER_EXCEPTIONS_URL,
  RECHECK_DAYS,
  getExceptionOverview,
  listExceptionOrders,
  orderUrl,
} from "@/utils/orderExceptions";
import { Alert } from "@/components/Alert";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { Pagination } from "@/components/Pagination";
import { SubmitButton } from "@/components/SubmitButton";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { ShopLabel } from "../OrderBadges";
import { recheckOrderExceptions } from "./actions";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

// タブ(2026-12-22 G01 の見直し。案2): 確かめが要る(未対応・スクロール360以外)／スクロール360に頼む(未対応)／対応済み
const TABS = [
  { key: "check", label: "確かめが要る" },
  { key: "scroll360", label: "スクロール360に頼む" },
  { key: "resolved", label: "対応済み" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const isTab = (v: string): v is TabKey => TABS.some((t) => t.key === v);

// 理由の札の色(スクロール360 藍、名入れ・同梱など 黄、住所・決済 赤、AI 紫)
const RULE_TONE: Record<OrderExceptionRule, string> = {
  scroll360_only: "bg-primary-soft text-primary",
  custom_order: "bg-warning-soft text-warning",
  made_to_order: "bg-warning-soft text-warning",
  maker_order: "bg-warning-soft text-warning",
  name_print: "bg-warning-soft text-warning",
  bundle: "bg-warning-soft text-warning",
  address: "bg-[#FCEDEA] text-danger",
  unpaid: "bg-[#FCEDEA] text-danger",
  ai_note: "bg-ai-soft text-ai",
};
const RULE_BAR: Record<OrderExceptionRule, string> = {
  scroll360_only: "bg-primary",
  custom_order: "bg-warning",
  made_to_order: "bg-warning",
  maker_order: "bg-warning",
  name_print: "bg-warning",
  bundle: "bg-warning",
  address: "bg-danger",
  unpaid: "bg-danger",
  ai_note: "bg-ai",
};
// 見分け方・データが無く、今は当たらない理由(B-02 01。12/23 の訪問で確かめる)
const NOT_YET: OrderExceptionRule[] = ["custom_order", "made_to_order", "maker_order", "unpaid"];

function RuleTag({ rule }: { rule: OrderExceptionRule }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${RULE_TONE[rule]}`}>{ORDER_EXCEPTION_RULES[rule]}</span>;
}

// 日付の表示「11/20（金）休」(店舗の定休日・休業日は「休」、祝日で営業する日は「祝」。00_画面共通ルール 6.2)
function DayText({ date, calendar }: { date: string; calendar: Map<string, CalendarDay> }) {
  const day = calendar.get(date);
  const mark = day?.isClosed ? "休" : day?.kind === "national" ? "祝" : "";
  return (
    <>
      {formatDateShort(date)}
      {mark && <span className="ml-1 text-ink-muted">{mark}</span>}
    </>
  );
}

// G01 例外注文の一覧(B-02 03 EV-03)。条件は URL の ?tab=&rule=&page= で持つ(既定は「確かめが要る」)。
// スクロール360へ出荷を依頼するボタン・出力は置かない(2026-11-08 決定。依頼はいままでどおりの方法で行う)
// 2026-12-22 G01 の見直し(案2): タイル3つ、左に藍の帯のカード(タブ＋表)、右に理由ごとの件数(押すと絞り込み)と対応のしかた
export default async function OrderExceptionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // 手順1
  await requireAccess("orders", ORDER_EXCEPTIONS_URL);
  const params = await searchParams;

  // 手順2: 条件(タブ・理由)。前の ?status=resolved も対応済みのタブとして受ける
  const tabParam = str(params.tab) || (str(params.status) === "resolved" ? "resolved" : "");
  const tab: TabKey = isTab(tabParam) ? tabParam : "check";
  const ruleParam = str(params.rule);
  const rule = tab === "scroll360" ? "" : isOrderExceptionRule(ruleParam) && ruleParam !== "scroll360_only" ? ruleParam : "";
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));

  // 手順2・3: 注文ごとにまとめて、お届け希望日の近い順 → 注文日時の古い順
  const [overview, { total, items }] = await Promise.all([
    getExceptionOverview(todayJST()),
    tab === "check"
      ? listExceptionOrders("open", rule, page, "scroll360_only")
      : tab === "scroll360"
        ? listExceptionOrders("open", "scroll360_only", page)
        : listExceptionOrders("resolved", rule, page),
  ]);
  const days = items
    .flatMap((o) => [toDateJST(o.orderedAt), o.requestedDeliveryDate])
    .filter((d): d is string => Boolean(d))
    .sort();
  const calendar = days.length > 0 ? await getCalendar(days[0], days[days.length - 1]) : new Map<string, CalendarDay>();

  const hrefOf = (p: number, t: TabKey = tab, r: string = rule) => {
    const sp = new URLSearchParams();
    if (t !== "check") sp.set("tab", t);
    if (r) sp.set("rule", r);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `${ORDER_EXCEPTIONS_URL}${qs ? `?${qs}` : ""}`;
  };
  const tabCount: Record<TabKey, number> = { check: overview.check, scroll360: overview.scroll360, resolved: overview.resolved };

  // EV-02 手順4: 調べ直した結果(?rechecked=調べた数,新しい例外の数 / failed)
  const rechecked = str(params.rechecked);
  const [checked, found] = rechecked.split(",").map((n) => Number(n));
  const recheckedMessage =
    rechecked && rechecked !== "failed" && Number.isFinite(checked) && Number.isFinite(found)
      ? `${formatQuantity(checked)}件の注文を調べ、新しい例外が${formatQuantity(found)}件ありました。`
      : null;

  const checkRules = ORDER_EXCEPTION_RULE_CODES.filter((r) => r !== "scroll360_only");
  const breakdown = checkRules
    .filter((r) => (overview.checkByRule[r] ?? 0) > 0)
    .map((r) => `${ORDER_EXCEPTION_RULES[r]} ${formatQuantity(overview.checkByRule[r] ?? 0)}`)
    .join("・");
  const barMax = Math.max(1, overview.scroll360, ...checkRules.map((r) => overview.checkByRule[r] ?? 0));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">例外注文</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form action={recheckOrderExceptions}>
            <SubmitButton variant="secondary" pendingText="調べています…">
              例外を調べ直す
            </SubmitButton>
          </form>
          <LinkButton href="/admin/orders">受注の一覧へ</LinkButton>
          <LinkButton href="/admin/orders/shipping">出荷指示へ</LinkButton>
          <span className="text-xs text-ink-muted">
            「例外を調べ直す」は、直近{RECHECK_DAYS}日に注文された、まだ出荷していない注文をもう一度調べます
          </span>
        </div>
      </div>

      {recheckedMessage && <Alert tone="success">{recheckedMessage}</Alert>}
      {rechecked === "failed" && <Alert tone="error">例外を調べ直せませんでした。時間をおいてもう一度お試しください。</Alert>}

      {/* タイル */}
      <div className="flex flex-wrap gap-3">
        <Stat label="確かめが要る注文" value={`${formatQuantity(overview.check)}件`} sub={breakdown || "ありません"} warn={overview.check > 0} href={hrefOf(1, "check", "")} />
        <Stat label="スクロール360に頼む注文" value={`${formatQuantity(overview.scroll360)}件`} sub="商品が全部スクロール360の商品" href={hrefOf(1, "scroll360", "")} />
        <Stat
          label="今月 対応済みにした"
          value={`${formatQuantity(overview.resolvedThisMonth)}件`}
          sub={`うちスクロール360 ${formatQuantity(overview.resolvedThisMonthScroll360)}`}
          href={hrefOf(1, "resolved", "")}
        />
      </div>

      <div className="flex flex-wrap items-start gap-4">
        {/* 主役: タブ＋表 */}
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>例外注文{rule && `（${ORDER_EXCEPTION_RULES[rule]}）`}</span>
            <span className="text-xs font-normal opacity-90">お届け希望日の近い順</span>
          </h2>
          <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="例外注文の区分">
            {TABS.map((t) => {
              const current = tab === t.key;
              return (
                <Link
                  key={t.key}
                  href={hrefOf(1, t.key, "")}
                  aria-current={current ? "page" : undefined}
                  className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {t.label}
                  <span className="text-xs font-normal">{formatQuantity(tabCount[t.key])}</span>
                </Link>
              );
            })}
          </nav>
          <div className="flex flex-col gap-3 p-5">
            {rule && (
              <p className="text-sm">
                理由「{ORDER_EXCEPTION_RULES[rule]}」で絞り込んでいます。
                <Link href={hrefOf(1, tab, "")} className="ml-1 font-bold text-primary hover:underline">
                  絞り込みをやめる
                </Link>
              </p>
            )}
            {items.length === 0 ? (
              <EmptyState
                message={tab === "check" ? "確かめが要る注文はありません。" : tab === "scroll360" ? "スクロール360に頼む注文はありません。" : "対応済みの例外注文はありません。"}
              />
            ) : (
              <>
                <div className={TABLE_SCROLL_BOX}>
                  <table className="w-full text-sm">
                    <thead className="text-left">
                      <tr>
                        <th className={TABLE_HEAD_CELL}>注文日</th>
                        <th className={TABLE_HEAD_CELL}>販路・注文番号</th>
                        <th className={TABLE_HEAD_CELL}>注文者</th>
                        <th className={TABLE_HEAD_CELL}>理由</th>
                        <th className={TABLE_HEAD_CELL}>希望日</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((o) => (
                        <tr key={o.id} className={`${TABLE_BODY_ROW} align-top`}>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            <DayText date={toDateJST(o.orderedAt)} calendar={calendar} />
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            <ShopLabel shop={o.shop} />{" "}
                            <Link href={orderUrl(o.id)} className="font-bold text-primary hover:underline">
                              {o.shopOrderNo ?? o.crossmallOrderNo}
                            </Link>
                          </td>
                          <td className="px-3 py-2">{o.customerName}</td>
                          <td className="px-3 py-2">
                            <ul className="flex flex-col gap-1">
                              {o.exceptions.map((e) => (
                                <li key={e.id}>
                                  <RuleTag rule={e.rule} /> <span className="text-xs text-ink-muted">{e.reason}</span>
                                  {e.status === "resolved" && e.resolvedAt && (
                                    <span className="block text-xs text-success">
                                      ✓ {formatDateShort(toDateJST(e.resolvedAt))} 対応済み{e.resolvedByName ? `（${e.resolvedByName}）` : ""}
                                    </span>
                                  )}
                                  {!e.stillMatches && <span className="block text-xs text-ink-muted">※取り込み直しで直った可能性があります</span>}
                                </li>
                              ))}
                            </ul>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {o.requestedDeliveryDate ? <DayText date={o.requestedDeliveryDate} calendar={calendar} /> : "−"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination total={total} page={page} pageSize={EXCEPTION_PAGE_SIZE} hrefOf={(p) => hrefOf(p)} />
              </>
            )}
          </div>
        </section>

        {/* 脇: 理由ごとの件数・対応のしかた */}
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <section className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">理由ごとの件数（未対応）</h2>
            <ul className="flex flex-col gap-1.5">
              {(["scroll360_only", ...checkRules] as OrderExceptionRule[]).map((r) => {
                const n = r === "scroll360_only" ? overview.scroll360 : (overview.checkByRule[r] ?? 0);
                const href = r === "scroll360_only" ? hrefOf(1, "scroll360", "") : hrefOf(1, "check", r);
                const current = r === "scroll360_only" ? tab === "scroll360" : tab === "check" && rule === r;
                return (
                  <li key={r}>
                    <Link
                      href={href}
                      aria-current={current ? "true" : undefined}
                      className={`grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-2 rounded px-1 py-0.5 hover:bg-canvas ${current ? "bg-primary-soft" : ""} ${n === 0 ? "opacity-60" : ""}`}
                    >
                      <span className="truncate">{ORDER_EXCEPTION_RULES[r]}</span>
                      <span className="h-2 rounded-full bg-[#EEEDEA]" aria-hidden="true">
                        <span className={`block h-2 rounded-full ${RULE_BAR[r]}`} style={{ width: `${(n / barMax) * 100}%` }} />
                      </span>
                      <b className="text-right tabular-nums">{formatQuantity(n)}</b>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-ink-muted">
              押すと、その理由の注文だけを出します。{NOT_YET.map((r) => ORDER_EXCEPTION_RULES[r]).join("・")}は、見分け方・データが決まるまで当たりません。
            </p>
          </section>
          <section className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">対応のしかた</h2>
            <p>注文番号を押す → 受注の詳細の右の「例外」で、確かめた内容をメモして ［対応済みにする］。</p>
            <p className="text-xs text-ink-muted">
              対応済みにした注文は、出荷指示の引当の対象になります（スクロール360から出す注文は除く）。スクロール360への依頼は、いままでどおりの方法で行います。
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

// 数字のタイル(warn のときは黄色。押すとそのタブへ)
function Stat({ label, value, sub, warn = false, href }: { label: string; value: string; sub: string; warn?: boolean; href: string }) {
  return (
    <Link
      href={href}
      className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"
      }`}
    >
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </Link>
  );
}
