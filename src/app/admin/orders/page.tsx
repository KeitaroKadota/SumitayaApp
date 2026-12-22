import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { SHOP_LABELS, isShop, type Shop } from "@/utils/crossmall/types";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import { addDays } from "@/utils/holidays";
import { todayJST } from "@/utils/jst";
import {
  ORDER_PAGE_SIZE,
  countOpenExceptionOrders,
  getLatestImport,
  getOrderOverview,
  listCrossmallStatuses,
  listOrders,
  type OrderListFilter,
} from "@/utils/orders";
import { isValidDateStr } from "@/utils/textNormalize";
import { Alert } from "@/components/Alert";
import { buttonClassName } from "@/components/Button";
import { Checkbox } from "@/components/Checkbox";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL } from "@/components/tableStyle";
import { CHANNEL_COLORS } from "@/app/admin/sales/salesChart";
import { CrossmallApiButton, CrossmallApiResult } from "./CrossmallApiPanel";

// 「今すぐ取り込む」(CROSS MALL の API。B-01 EV-10)の Server Action の時間の上限(注文・在庫それぞれ35秒まで API を呼び、登録する)
export const maxDuration = 120;

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

// CH-10 検索の期間: YYYY-MM-DD で、開始 ≦ 終了、最大1年。だめなとき(空のときも)は直近30日
const DEFAULT_PERIOD_DAYS = 30;
const MAX_PERIOD_DAYS = 366;
const resolvePeriod = (from: string, to: string): { from: string; to: string } => {
  const today = todayJST();
  const fallback = { from: addDays(today, -(DEFAULT_PERIOD_DAYS - 1)), to: today };
  if (!isValidDateStr(from) || !isValidDateStr(to) || from > to) return fallback;
  if (addDays(from, MAX_PERIOD_DAYS - 1) < to) return fallback;
  return { from, to };
};

// G01 受注の一覧(B-01 EV-01)。検索とページ送りは URL の ?q=&shop=&from=&to=&status=&exception=&cancelled=&page= で持つ
export default async function OrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  await requireAccess("orders", "/admin/orders");
  const params = await searchParams;

  // 手順2: 検索の条件
  const shopParam = str(params.shop);
  const period = resolvePeriod(str(params.from), str(params.to));
  const statuses = await listCrossmallStatuses();
  const statusParam = str(params.status);
  const filter: OrderListFilter = {
    q: str(params.q).slice(0, 100),
    shop: isShop(shopParam) ? (shopParam as Shop) : "",
    from: period.from,
    to: period.to,
    status: statuses.includes(statusParam) ? statusParam : "",
    exceptionOnly: str(params.exception) === "1",
    includeCancelled: str(params.cancelled) === "1",
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));

  // 手順3・4
  const today = todayJST();
  const [{ total, items, byShop }, latest, openExceptions, overview] = await Promise.all([
    listOrders(filter, page),
    getLatestImport("crossmall_orders"),
    countOpenExceptionOrders(),
    getOrderOverview(today),
  ]);

  const hrefOf = (p: number, shop: Shop | "" = filter.shop) => {
    const sp = new URLSearchParams();
    if (filter.q) sp.set("q", filter.q);
    if (shop) sp.set("shop", shop);
    sp.set("from", filter.from);
    sp.set("to", filter.to);
    if (filter.status) sp.set("status", filter.status);
    if (filter.exceptionOnly) sp.set("exception", "1");
    if (filter.includeCancelled) sp.set("cancelled", "1");
    if (p > 1) sp.set("page", String(p));
    return `/admin/orders?${sp.toString()}`;
  };

  // EV-04 手順7: 取り込みの結果(?imported=新規,更新[,例外の数|failed]&sales_skipped=積み上げなかった組の数)
  const imported = str(params.imported).split(",");
  const importedMessage =
    imported.length >= 2 && imported[0] !== ""
      ? `新規${formatQuantity(Number(imported[0]))}件・更新${formatQuantity(Number(imported[1]))}件を登録しました。` +
        (imported[2] && imported[2] !== "failed" ? `例外${formatQuantity(Number(imported[2]))}件` : "")
      : null;
  const salesSkipped = Number(str(params.sales_skipped)) || 0;

  const shopTabs: { key: Shop | ""; label: string; count: number }[] = [
    { key: "", label: "すべて", count: Object.values(byShop).reduce((x, y) => x + (y ?? 0), 0) },
    ...(Object.keys(SHOP_LABELS) as Shop[]).map((k) => ({ key: k, label: SHOP_LABELS[k], count: byShop[k] ?? 0 })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">受注</h1>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2">
          <LinkButton href="/admin/orders/import" variant="primary">
            受注CSVを取り込む
          </LinkButton>
          <LinkButton href="/admin/orders/exceptions">例外注文の一覧へ</LinkButton>
          <span className="text-xs text-ink-muted">
            {latest
              ? latest.status === "applied"
                ? `最後のCSVの取り込み: ${formatDateTime(latest.at)}${latest.byName ? `（${latest.byName}）` : ""}`
                : `最後のCSVの取り込み: ${formatDateTime(latest.at)} 失敗しました${latest.message ? `（${latest.message}）` : ""}`
              : "CSVはまだ取り込んでいません"}
          </span>
          {/* CROSS MALL の API(右の端。止まっていれば赤。カーソル・押すと開く) */}
          <div className="ml-auto">
            <CrossmallApiButton />
          </div>
        </div>
      </div>

      <CrossmallApiResult apiSync={str(params.api_sync)} />
      {importedMessage && <Alert tone="success">{importedMessage}</Alert>}
      {imported[2] === "failed" && (
        <Alert tone="warning">
          例外の確認に失敗しました。もう一度
          <Link href="/admin/orders/exceptions" className="font-bold text-primary underline">
            ［例外を調べ直す］
          </Link>
          を押してください。
        </Alert>
      )}
      {salesSkipped > 0 && (
        <Alert tone="warning">
          売上の取り込み（A-01）の行があるため、売上に積み上げなかった組が{formatQuantity(salesSkipped)}件あります。
        </Alert>
      )}

      {/* タイル: 直近30日の注文・まだ出荷していない・例外注文 */}
      <div className="flex flex-wrap gap-3">
        <Stat label="直近30日の注文" value={`${formatQuantity(overview.last30)}件`} sub={`1日あたり 約${formatQuantity(Math.round(overview.last30 / 30))}件（キャンセルを除く）`} />
        <Stat
          label="まだ出荷していない"
          value={`${formatQuantity(overview.unshipped)}件`}
          sub={overview.unshippedTop.length > 0 ? overview.unshippedTop.map((t) => `${t.status} ${formatQuantity(t.n)}`).join("・") + (overview.unshipped > overview.unshippedTop.reduce((x, t) => x + t.n, 0) ? " など" : "") : "ありません"}
        />
        <Link href="/admin/orders/exceptions" className="flex min-w-[200px] flex-1">
          <Stat label="例外注文（未対応）" value={`${formatQuantity(openExceptions)}件`} sub={openExceptions > 0 ? "押すと例外注文の一覧へ" : "ありません"} warn={openExceptions > 0} />
        </Link>
      </div>

      {/* 主役のカード: 受注 */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>受注</span>
          <span className="text-xs font-normal opacity-90">新しい順</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="販路で絞り込む">
          {shopTabs.map((t) => {
            const current = filter.shop === t.key;
            return (
              <Link
                key={t.key || "all"}
                href={hrefOf(1, t.key)}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.key && <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: CHANNEL_COLORS[t.key] }} aria-hidden="true" />}
                {t.label}
                <span className="text-xs font-normal">{formatQuantity(t.count)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <form method="get" className="flex flex-wrap items-end gap-3">
            {filter.shop && <input type="hidden" name="shop" value={filter.shop} />}
            <Field id="q" label="検索">
              <TextInput id="q" name="q" defaultValue={filter.q} placeholder="注文番号・名前・電話・メール" className="w-72" />
            </Field>
            <Field id="from" label="期間（開始）">
              <TextInput id="from" name="from" type="date" defaultValue={filter.from} className="w-44" />
            </Field>
            <Field id="to" label="期間（終了）">
              <TextInput id="to" name="to" type="date" defaultValue={filter.to} className="w-44" />
            </Field>
            <Field id="status" label="状態">
              <Select id="status" name="status" defaultValue={filter.status} className="w-44">
                <option value="">すべて</option>
                {statuses.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </Field>
            <Checkbox name="exception" value="1" label="例外のある注文だけ" defaultChecked={filter.exceptionOnly} />
            <Checkbox name="cancelled" value="1" label="キャンセルを含める" defaultChecked={filter.includeCancelled} />
            <button type="submit" className={buttonClassName("secondary")}>
              検索
            </button>
          </form>

          {items.length === 0 ? (
            <EmptyState
              message={latest ? "条件に合う注文はありません。" : "注文はまだありません。"}
              action={
                <LinkButton href="/admin/orders/import" variant="primary">
                  受注CSVを取り込む
                </LinkButton>
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-line bg-surface">
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>注文日</th>
                      <th className={TABLE_HEAD_CELL}>販路</th>
                      <th className={TABLE_HEAD_CELL}>注文番号</th>
                      <th className={TABLE_HEAD_CELL}>注文者</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>金額（円）</th>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                      <th className={TABLE_HEAD_CELL}>例外</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((o) => (
                      <tr key={o.id} className={TABLE_BODY_ROW}>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(o.orderedAt)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: CHANNEL_COLORS[o.shop] }} aria-hidden="true" />
                            {SHOP_LABELS[o.shop]}
                          </span>
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          <Link href={`/admin/orders/${o.id}`} className="font-bold text-primary hover:underline">
                            {o.shopOrderNo ?? o.crossmallOrderNo}
                          </Link>
                        </td>
                        <td className="px-3 py-2">{o.customerName}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(o.total)}</td>
                        <td className="px-3 py-2">
                          <StatusPill status={o.crossmallStatus} cancelled={o.isCancelled} />
                        </td>
                        <td className="px-3 py-2">
                          {o.exceptionStatus === "open" ? (
                            <span className="inline-flex rounded border border-accent px-2 py-px text-[11px] font-bold whitespace-nowrap text-[#A8361F]">例外</span>
                          ) : o.exceptionStatus === "resolved" ? (
                            <span className="text-success" aria-label="対応済み">
                              ✓
                            </span>
                          ) : (
                            ""
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination total={total} page={page} pageSize={ORDER_PAGE_SIZE} hrefOf={(p) => hrefOf(p)} />
            </>
          )}
        </div>
      </section>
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

// CROSS MALL の状態の札。完了 緑・キャンセル 灰・入金待ち 黄・それ以外(発送待ち・出荷準備中など) 藍
function StatusPill({ status, cancelled }: { status: string | null; cancelled: boolean }) {
  const text = status ?? "−";
  const cls = cancelled || text.includes("キャンセル")
    ? "bg-[#F1F0EC] text-ink-muted"
    : text === "完了"
      ? "bg-success-soft text-success"
      : text.includes("入金待ち")
        ? "bg-warning-soft text-warning"
        : "bg-primary-soft text-primary";
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${cls}`}>{text}</span>;
}
