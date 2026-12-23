// G01 自分の経費の一覧(スマホ。E-07 03 EV-01)。機能キー expenses_apply(全員)。本人の経費だけ(CH-02)。
import Link from "next/link";
import { fullName, requireAccess } from "@/utils/auth";
import { EXPENSE_STATUSES } from "@/utils/expenseClaims";
import { EXPENSES_URL, expenseUrl, listMyExpenses } from "@/utils/expenseClaimsServer";
import { formatDateShort, formatYearMonth, formatYen } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { AiBadge } from "@/components/AiDraft";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { BackLink, LinkButton } from "@/components/LinkButton";
import { PeriodNav } from "@/components/PeriodNav";
import { StaffHeader } from "@/components/StaffHeader";
import { createExpenseWithoutReceipt } from "./actions";
import { EXPENSE_STATUS_TONES, isMonthStr, monthRange, shiftMonth } from "./expensesView";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

const DONE_MESSAGES: Record<string, string> = {
  confirmed: "登録しました。",
  saved: "下書きを保存しました。",
  deleted: "削除しました。",
};
const ERROR_MESSAGES: Record<string, string> = {
  not_found: "この経費は見つかりません。",
  failed: "保存できませんでした。時間をおいてもう一度お試しください。",
};

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const me = await requireAccess("expenses_apply", EXPENSES_URL);
  const params = await searchParams;

  // 手順1: ?month=(なければ今月)
  const thisMonth = todayJST().slice(0, 7);
  const monthParam = str(params.month);
  const month = isMonthStr(monthParam) ? monthParam : thisMonth;
  const { from, to } = monthRange(month);

  // 手順2・3
  const items = await listMyExpenses(me.id, from, to);
  // 手順4
  const done = DONE_MESSAGES[str(params.done)];
  const error = ERROR_MESSAGES[str(params.error)];

  // 月の合計(登録済みのもの。2026-12-23 G01 の見直し 案1)
  const monthTotal = items.filter((e) => e.status === "confirmed").reduce((sum, e) => sum + e.total, 0);
  const label = (m: string) => formatYearMonth(Number(m.slice(0, 4)), Number(m.slice(5, 7)));
  const hrefOf = (m: string) => (m === thisMonth ? EXPENSES_URL : `${EXPENSES_URL}?month=${m}`);
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);

  return (
    <>
      <StaffHeader name={fullName(me)} />
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
        <div>
          <BackLink href="/" label="ホームへ" />
        </div>
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <span aria-hidden className="h-6 w-[5px] rounded-sm bg-accent" />
          経費
        </h1>
        {done && <Alert tone="success">{done}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}

        <LinkButton href={`${EXPENSES_URL}/new`} variant="primary" size="lg" className="min-h-16 w-full text-lg">
          <span aria-hidden>📷</span> 領収書を撮って登録
        </LinkButton>
        <form action={createExpenseWithoutReceipt}>
          <button type="submit" className="min-h-11 text-sm font-bold text-primary hover:underline">
            領収書なしで入力する
          </button>
        </form>

        <PeriodNav
          label={`${label(month)}（${formatYen(monthTotal, "included")}）`}
          prev={{ href: hrefOf(prev), label: label(prev) }}
          next={{ href: hrefOf(next), label: label(next) }}
        />

        {items.length === 0 ? (
          <EmptyState message="この月の経費はまだありません。" />
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((e) => (
              <li key={e.id}>
                <Link
                  href={expenseUrl(e.id)}
                  className={`flex flex-col gap-1 rounded-lg border bg-surface p-4 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-primary ${
                    e.status === "confirmed" && e.checkFlags.length > 0 ? "border-warning-line" : "border-line"
                  }`}
                >
                  <span className="flex flex-wrap gap-2">
                    <Badge tone={EXPENSE_STATUS_TONES[e.status]}>{EXPENSE_STATUSES[e.status]}</Badge>
                    {/* AIが読み取った下書き */}
                    {e.status === "draft" && e.aiRequestId && <AiBadge />}
                    {/* 印があれば「要確認」(02 G01) */}
                    {e.status === "confirmed" && e.checkFlags.length > 0 && <Badge tone="warning">⚠要確認</Badge>}
                  </span>
                  <span className="text-sm text-ink-muted tabular-nums">{e.spentOn ? formatDateShort(e.spentOn) : "日付なし"}</span>
                  <span className="flex items-baseline gap-3">
                    <span className="min-w-0 flex-1 font-bold break-words">{e.payeeName ?? "支払先なし"}</span>
                    {e.total > 0 && <span className="shrink-0 text-lg font-bold tabular-nums">{formatYen(e.total, "included")}</span>}
                  </span>
                  {e.accountTitleName && (
                    <span className="self-start rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-bold text-primary">{e.accountTitleName}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
