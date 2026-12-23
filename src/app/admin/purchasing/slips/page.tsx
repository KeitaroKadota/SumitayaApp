import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { READ_STATUSES, SLIP_PAGE_SIZE, isSlipStatus, type ReadStatus, type SlipStatus } from "@/utils/deliverySlipRules";
import {
  CAPTURE_URL,
  ITEM_CODES_URL,
  SLIPS_URL,
  countSlipsByStatus,
  getSlipMonthSummary,
  listSlips,
  slipUrl,
  type SlipFilter,
} from "@/utils/deliverySlipServer";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { getAiUsage } from "@/utils/gemini";
import { getCalendar, type CalendarDay } from "@/utils/holidays";
import { todayJST } from "@/utils/jst";
import { listActiveSuppliers } from "@/utils/masters";
import { RECEIVING_URL } from "@/utils/receiving";
import { isValidDateStr } from "@/utils/textNormalize";
import { AiUsageNotice } from "@/components/AiUsageNotice";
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

// 状態のタブ・札(2026-12-23 G01 の見直し。確かめ中 黄・照合待ち 藍・検収の確認待ち 赤・検収済み 緑・取消 灰)
const STATUS_ORDER: SlipStatus[] = ["draft", "confirmed", "needs_review", "accepted", "cancelled"];
const STATUS_VIEW: Record<SlipStatus, { label: string; tone: string }> = {
  draft: { label: "確かめ中", tone: "bg-warning-soft text-warning" },
  confirmed: { label: "照合待ち", tone: "bg-primary-soft text-primary" },
  needs_review: { label: "検収の確認待ち", tone: "bg-[#FCEDEA] text-danger" },
  accepted: { label: "検収済み", tone: "bg-success-soft text-success" },
  cancelled: { label: "取消", tone: "bg-[#EEEDEA] text-ink-muted" },
};
const READ_TONE: Record<ReadStatus, string> = {
  pending: "bg-[#EEEDEA] text-ink-muted",
  reading: "bg-primary-soft text-primary",
  done: "bg-success-soft text-success",
  failed: "bg-[#FCEDEA] text-danger",
  manual: "bg-[#EEEDEA] text-ink-muted",
};
const Pill = ({ tone, children }: { tone: string; children: React.ReactNode }) => (
  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${tone}`}>{children}</span>
);

// G01 納品書の一覧(C-01 02 G01。2026-12-23 案2: タイル・状態のタブ・右に今月の仕入と使い方)。機能キー purchasing。
// 条件は URL の ?status=&supplier=&from=&to=&page= で持つ
export default async function DeliverySlipsPage({
  searchParams,
}: {
  // (props の型は PageProps<"/admin/purchasing/slips"> と同じ形。型の生成〔next typegen〕の前でも通るように書いた)
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAccess("purchasing", SLIPS_URL);
  const params = await searchParams;

  const statusParam = str(params.status);
  const supplierParam = str(params.supplier);
  const fromParam = str(params.from);
  const toParam = str(params.to);
  const filter: SlipFilter = {
    status: isSlipStatus(statusParam) ? statusParam : "",
    supplierId: UUID_PATTERN.test(supplierParam) ? supplierParam : "",
    from: isValidDateStr(fromParam) ? fromParam : "",
    to: isValidDateStr(toParam) ? toParam : "",
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));
  const today = todayJST();

  const [{ total, items }, counts, month, suppliers, usage] = await Promise.all([
    listSlips(filter, page),
    countSlipsByStatus({ supplierId: filter.supplierId, from: filter.from, to: filter.to }),
    getSlipMonthSummary(today),
    listActiveSuppliers(),
    getAiUsage(),
  ]);
  const days = items.map((s) => s.deliveryDate).filter((d): d is string => Boolean(d)).sort();
  const calendar = days.length > 0 ? await getCalendar(days[0], days[days.length - 1]) : new Map<string, CalendarDay>();
  const allCount = STATUS_ORDER.reduce((a, k) => a + counts[k], 0);
  const barMax = Math.max(1, ...month.bySupplier.map((s) => s.total));

  const hrefOf = (p: number, status: SlipStatus | "" = filter.status) => {
    const sp = new URLSearchParams();
    if (status) sp.set("status", status);
    if (filter.supplierId) sp.set("supplier", filter.supplierId);
    if (filter.from) sp.set("from", filter.from);
    if (filter.to) sp.set("to", filter.to);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `${SLIPS_URL}${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">納品書</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={CAPTURE_URL} variant="primary">
            ＋ 納品書を上げる
          </LinkButton>
          <LinkButton href={RECEIVING_URL}>検収へ</LinkButton>
          <LinkButton href={ITEM_CODES_URL}>品番の対応表</LinkButton>
        </div>
      </div>
      {str(params.error) === "not_found" && <Alert tone="error">この納品書は見つかりません。</Alert>}

      {/* タイル(確かめ中・検収の確認待ちは条件をかけた件数。今月の仕入は条件によらない) */}
      <div className="flex flex-wrap gap-3">
        <Stat label="確かめ中" value={`${formatQuantity(counts.draft)}件`} sub="AIの読み取りを直して確定" tone={counts.draft > 0 ? "warning" : ""} href={hrefOf(1, "draft")} />
        <Stat
          label="検収の確認待ち"
          value={`${formatQuantity(counts.needs_review)}件`}
          sub="発注と数・金額に差あり"
          tone={counts.needs_review > 0 ? "danger" : ""}
          href={RECEIVING_URL}
        />
        <Stat label={`今月の仕入（${Number(today.slice(5, 7))}月）`} value={`${formatQuantity(month.total)}円`} sub={`${formatQuantity(month.count)}件（確かめ中・取消を除く）`} />
      </div>

      <div className="flex flex-wrap items-start gap-4">
        {/* 主役: 納品書の一覧 */}
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>納品書の一覧</span>
            <span className="text-xs font-normal opacity-90">確かめ中を上に、納品日の新しい順</span>
          </h2>
          <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態">
            {(["", ...STATUS_ORDER] as (SlipStatus | "")[]).map((k) => {
              const current = filter.status === k;
              return (
                <Link
                  key={k || "all"}
                  href={hrefOf(1, k)}
                  aria-current={current ? "page" : undefined}
                  className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {k ? STATUS_VIEW[k].label : "すべて"}
                  <span className="text-xs font-normal">{formatQuantity(k ? counts[k] : allCount)}</span>
                </Link>
              );
            })}
          </nav>
          <div className="flex flex-col gap-3 p-5">
            <form method="get" className="flex flex-wrap items-end gap-3">
              {filter.status && <input type="hidden" name="status" value={filter.status} />}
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
              <EmptyState
                message="条件に合う納品書はありません。"
                action={
                  <LinkButton href={CAPTURE_URL} variant="primary">
                    納品書を上げる
                  </LinkButton>
                }
              />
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
                        <th className={TABLE_HEAD_CELL}>読み取り</th>
                        <th className={TABLE_HEAD_CELL}>状態</th>
                        <th className={TABLE_HEAD_CELL}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((s) => {
                        const day = s.deliveryDate ? calendar.get(s.deliveryDate) : undefined;
                        // 休業日は「休」、祝日で営業する日は「祝」(00_画面共通ルール 6.2)
                        const mark = day?.isClosed ? "休" : day?.kind === "national" ? "祝" : "";
                        const cancelled = s.status === "cancelled";
                        return (
                          <tr key={s.id} className={`${TABLE_BODY_ROW} ${cancelled ? "text-ink-muted" : ""}`}>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                              <Link href={slipUrl(s.id)} className="font-bold text-primary hover:underline">
                                {s.deliveryDate ? formatDateShort(s.deliveryDate) : "（未入力）"}
                              </Link>
                              {mark && <span className="ml-1 text-ink-muted">{mark}</span>}
                            </td>
                            <td className="px-3 py-2">{s.supplierName ?? s.supplierNameRead ?? "（不明）"}</td>
                            <td className="px-3 py-2 tabular-nums">{s.slipNo ?? ""}</td>
                            <td className={`px-3 py-2 text-right tabular-nums ${cancelled ? "line-through" : ""}`}>
                              {s.total === null ? "" : formatQuantity(s.total)}
                            </td>
                            <td className="px-3 py-2">
                              <Pill tone={READ_TONE[s.readStatus]}>{READ_STATUSES[s.readStatus]}</Pill>
                            </td>
                            <td className="px-3 py-2">
                              <Pill tone={STATUS_VIEW[s.status].tone}>{STATUS_VIEW[s.status].label}</Pill>
                            </td>
                            <td className="px-3 py-2">
                              {s.needsCheck && !cancelled && (
                                <span className="inline-flex rounded border border-warning-line bg-warning-soft px-2 py-0.5 text-xs font-bold whitespace-nowrap text-warning">
                                  ⚠ 要確認
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination total={total} page={page} pageSize={SLIP_PAGE_SIZE} hrefOf={(p) => hrefOf(p)} />
              </>
            )}
          </div>
        </section>

        {/* 脇: 今月の仕入(仕入先ごと)・使い方・AIの残り */}
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <section className="overflow-hidden rounded-lg border border-line bg-surface text-sm">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">今月の仕入（仕入先ごと）</h2>
            <div className="flex flex-col gap-2.5 p-4">
              {month.bySupplier.length === 0 ? (
                <p className="text-ink-muted">今月の納品書はまだありません。</p>
              ) : (
                <ul className="flex max-h-[320px] flex-col gap-2.5 overflow-auto">
                  {month.bySupplier.map((s) => (
                    <li key={s.name} className="flex flex-col gap-1">
                      <div className="flex justify-between gap-2">
                        <span className="truncate">{s.name}</span>
                        <b className="whitespace-nowrap tabular-nums">
                          {formatQuantity(s.total)}円・{formatQuantity(s.count)}件
                        </b>
                      </div>
                      <span className="h-2 rounded-full bg-[#EEEDEA]" aria-hidden="true">
                        <span className="block h-2 rounded-full bg-primary" style={{ width: `${(s.total / barMax) * 100}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-ink-muted">納品日が今月で、確定した納品書の合計です（確かめ中・取消を除く）。</p>
            </div>
          </section>
          <section className="overflow-hidden rounded-lg border border-line bg-surface text-sm">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">使い方</h2>
            <ol className="flex list-decimal flex-col gap-1.5 py-4 pr-4 pl-8">
              <li>スマホで納品書を撮って上げる（AIが読み取ります）</li>
              <li>「確かめ中」を開き、写真と見比べて直し、確定する</li>
              <li>発注と自動で突き合わせます。差があれば「検収の確認待ち」になります</li>
              <li>検収で確定すると、在庫に入ります</li>
            </ol>
          </section>
          {/* 今日のAIの残り回数(D-01 の共通の関数から。01 7.4) */}
          <AiUsageNotice usage={usage} />
        </aside>
      </div>
    </div>
  );
}

// 数字のタイル(押すとその状態の一覧へ)
function Stat({ label, value, sub, tone = "", href }: { label: string; value: string; sub: string; tone?: "warning" | "danger" | ""; href?: string }) {
  const box = tone === "warning" ? "border-warning-line bg-warning-soft" : tone === "danger" ? "border-danger bg-[#FCEDEA]" : "border-line bg-surface";
  const ink = tone === "warning" ? "text-warning" : tone === "danger" ? "text-danger" : "";
  const body = (
    <>
      <span className={`text-xs ${tone ? `font-bold ${ink}` : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${ink}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </>
  );
  const cls = `flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${box}`;
  return href ? (
    <Link href={href} className={`${cls} hover:brightness-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
