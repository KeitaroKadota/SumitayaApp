import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity, formatYearMonth } from "@/utils/format";
import { isBankHoliday } from "@/utils/holidays";
import { todayJST } from "@/utils/jst";
import { PAYABLE_STATUSES, PAYMENT_METHODS, type PaymentMethod } from "@/utils/payables";
import { listScheduleOfMonth, type Payable } from "@/utils/payablesServer";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { LIST_URL, SCHEDULE_URL, STATUS_TONES } from "../payablesView";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const sumOf = (rows: Payable[]) => rows.reduce((s, r) => s + r.amountDue, 0);
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

// 支払方法の札(振込は藍、現金は朱、口座振替・その他は灰。2026-12-23 G04 の見直し 案2)
const METHOD_PILL: Record<PaymentMethod, string> = {
  transfer: "bg-primary-soft text-primary",
  debit: "bg-[#EEEDEA] text-ink-muted",
  cash: "bg-[#FBEAE5] text-[#A8361F]",
  other: "bg-[#EEEDEA] text-ink-muted",
};

function ScheduleTable({ rows }: { rows: Payable[] }) {
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full text-sm">
        <thead className="text-left">
          <tr>
            <th className={TABLE_HEAD_CELL}>請求元</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>ご請求額（税込・円）</th>
            <th className={TABLE_HEAD_CELL}>支払方法</th>
            <th className={TABLE_HEAD_CELL}>振込先</th>
            <th className={TABLE_HEAD_CELL}>状態</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={TABLE_BODY_ROW}>
              <td className="px-3 py-2">
                <Link href={`/admin/payables/${r.id}`} className="font-bold text-primary hover:underline">
                  {r.payeeName ?? r.supplierName ?? "（請求元の名前なし）"}
                </Link>
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(r.amountDue)}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                {r.paymentMethod ? (
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${METHOD_PILL[r.paymentMethod]}`}>
                    {PAYMENT_METHODS[r.paymentMethod]}
                  </span>
                ) : (
                  <span className="text-ink-muted">未入力</span>
                )}
              </td>
              <td className="px-3 py-2 break-words">{r.transferTo ?? "−"}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                <Badge tone={STATUS_TONES[r.status]}>{PAYABLE_STATUSES[r.status]}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// G04 支払予定(E-04 03 EV-11)。2026-12-23 G04 の見直し(案2): 月のカレンダーに、支払日ごとの合計・件数・確認待ちの数を出し、
// 押した日(?day=)の請求書を下に出す。金額はDBの値を足すだけ。支払予定日が未定の確認待ちは、いちばん下にまとめる
export default async function PayableSchedulePage({ searchParams }: PageProps<"/admin/payables/schedule">) {
  await requireAccess("payables", SCHEDULE_URL);
  const params = await searchParams;

  // 手順1: ?month=YYYY-MM(なければ今月)
  const monthParam = str(params.month);
  const today = todayJST();
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam);
  const year = Number((valid ? monthParam : today).slice(0, 4));
  const month = Number((valid ? monthParam : today).slice(5, 7));
  const ym = `${year}-${pad(month)}`;
  const days = lastDay(year, month);
  const from = `${ym}-01`;
  const to = `${ym}-${pad(days)}`;
  const shift = (d: number) => {
    const t = year * 12 + (month - 1) + d;
    return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
  };

  // 手順2〜4
  const dates = Array.from({ length: days }, (_, i) => `${ym}-${pad(i + 1)}`);
  const [{ dated, undated }, holidayFlags] = await Promise.all([
    listScheduleOfMonth(from, to),
    Promise.all(dates.map((d) => isBankHoliday(d))),
  ]);
  const holidays = new Set(dates.filter((_, i) => holidayFlags[i]));
  const byDay = new Map<string, Payable[]>();
  for (const r of dated) if (r.dueOn) byDay.set(r.dueOn, [...(byDay.get(r.dueOn) ?? []), r]);
  const pending = dated.filter((r) => r.status === "needs_review");

  // 押した日。無ければ、今日より後で最初の支払日 → この月の最初の支払日
  const dayParam = str(params.day);
  const payDays = [...byDay.keys()].sort();
  const selected = byDay.has(dayParam) ? dayParam : (payDays.find((d) => d >= today) ?? payDays[0] ?? null);
  const selectedRows = selected ? (byDay.get(selected) ?? []) : [];

  // カレンダーの週(日曜はじまり)。前後の月の日は空にする
  const firstWeekday = new Date(`${from}T00:00:00Z`).getUTCDay();
  const cells: (string | null)[] = [...Array(firstWeekday).fill(null), ...dates];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="支払予定">
        <LinkButton href={LIST_URL}>受け取った請求書の一覧へ</LinkButton>
        <LinkButton href="/admin/payables/new">＋ 請求書を登録する</LinkButton>
        <span className="text-xs text-ink-muted">
          支払予定日がこの月の請求書（支払予定・確認待ち）を、支払日ごとにまとめています。振込そのものは銀行で行います。
        </span>
      </PageHeading>

      <nav aria-label="月の切り替え" className="flex flex-wrap items-center gap-2">
        <LinkButton href={`${SCHEDULE_URL}?month=${shift(-1)}`}>‹ 前の月</LinkButton>
        <span className="px-2 text-lg font-bold tabular-nums">{formatYearMonth(year, month)}</span>
        <LinkButton href={`${SCHEDULE_URL}?month=${shift(1)}`}>次の月 ›</LinkButton>
        {ym !== today.slice(0, 7) && <LinkButton href={SCHEDULE_URL}>今月</LinkButton>}
      </nav>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>{formatYearMonth(year, month)}</span>
          <span className="text-xs font-normal opacity-90 tabular-nums">
            支払 {formatQuantity(dated.length)}件 {formatQuantity(sumOf(dated))}円
            {pending.length > 0 && `（うち確認待ち ${formatQuantity(pending.length)}件 ${formatQuantity(sumOf(pending))}円）`}
            ・日を押すと、その日の請求書を下に出します
          </span>
        </h2>
        <div className="overflow-x-auto p-4">
          <table className="w-full min-w-[640px] table-fixed border-collapse text-sm">
            <thead>
              <tr>
                {WEEKDAYS.map((w, i) => (
                  <th
                    key={w}
                    className={`border-b border-line-strong px-1 py-1.5 text-center font-bold ${i === 0 || i === 6 ? "text-danger" : "text-ink-muted"}`}
                  >
                    {w}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, wi) => (
                <tr key={wi}>
                  {week.map((d, i) => {
                    if (!d) return <td key={`e-${wi}-${i}`} className="h-24 border border-line bg-canvas" />;
                    const rows = byDay.get(d) ?? [];
                    const review = rows.filter((r) => r.status === "needs_review").length;
                    const isSel = d === selected;
                    return (
                      <td key={d} className={`h-24 border border-line p-1 align-top ${d === today ? "bg-primary-soft/40" : ""}`}>
                        <div className={`text-xs tabular-nums ${holidays.has(d) ? "font-bold text-danger" : ""}`}>
                          {Number(d.slice(8))}
                          {d === today && <span className="ml-1 text-primary">今日</span>}
                        </div>
                        {rows.length > 0 && (
                          <Link
                            href={`${SCHEDULE_URL}?month=${ym}&day=${d}`}
                            aria-current={isSel ? "date" : undefined}
                            className={`mt-1 flex flex-col gap-0.5 rounded-md bg-primary-soft px-1.5 py-1 text-xs text-primary hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                              isSel ? "outline-2 outline-primary" : ""
                            }`}
                          >
                            <b className="tabular-nums">{formatQuantity(sumOf(rows))}円</b>
                            <span className="flex flex-wrap items-center gap-1">
                              {formatQuantity(rows.length)}件
                              {review > 0 && (
                                <span className="rounded-full bg-warning-soft px-1.5 font-bold text-warning">確認{formatQuantity(review)}</span>
                              )}
                            </span>
                          </Link>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-ink-muted">赤い日は銀行の休日です。支払予定日が銀行の休日にあたるときは、前の営業日にずらしています。</p>
        </div>
      </section>

      {dated.length === 0 && undated.length === 0 ? (
        <EmptyState message="この月の支払予定はまだありません。" />
      ) : (
        <>
          {selected && (
            <section className="overflow-hidden rounded-lg border border-line bg-surface">
              <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-4 py-2.5 font-bold text-white">
                <span className="tabular-nums">
                  {formatDateShort(selected)}　{formatQuantity(selectedRows.length)}件　{formatQuantity(sumOf(selectedRows))}円
                </span>
                <span className="text-xs font-normal opacity-90">税込</span>
              </h2>
              <div className="p-4">
                <ScheduleTable rows={selectedRows} />
              </div>
            </section>
          )}
          {undated.length > 0 && (
            <section className="overflow-hidden rounded-lg border border-warning-line bg-surface">
              <h2 className="flex flex-wrap items-center justify-between gap-2 bg-warning-soft px-4 py-2.5 font-bold text-warning">
                <span className="tabular-nums">
                  支払予定日が未定　{formatQuantity(undated.length)}件　{formatQuantity(sumOf(undated))}円
                </span>
                <span className="text-xs font-normal">請求書に期限が無く、仕入先の締め日・支払日も無いもの</span>
              </h2>
              <div className="p-4">
                <ScheduleTable rows={undated} />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
