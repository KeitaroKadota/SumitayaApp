// E-07 G03 全員の経費の一覧(03 EV-11)と、G04 経費の詳細(モーダル。見るだけ。EV-12)の中身。
// /admin/expenses と /admin/expenses/[id] の2つのページがこれを使う(G04 は G03 の上にモーダルで出す)。
// 権限チェックは呼ぶページの先頭で requireAccess("expenses_admin")(社長だけ)を済ませている前提。
// 0.4 で承認の段階をなくした(承認・差し戻し・まとめて承認のタブとボタンは無い)。
import Link from "next/link";
import { redirect } from "next/navigation";
import { topFlagText } from "@/utils/expenseClaims";
import {
  adminExpenseUrl,
  expenseFlagsForDisplay,
  getExpense,
  listAccountTitles,
  listAdminExpenses,
  listExpenseApplicants,
  type Expense,
} from "@/utils/expenseClaimsServer";
import { formatDateShort, formatDateTime, formatQuantity, formatYearMonth } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { getSignedUrls } from "@/utils/storage";
import { Alert } from "@/components/Alert";
import { AutoSubmitCheckbox } from "@/components/AutoSubmitCheckbox";
import { AutoSubmitSelect } from "@/components/AutoSubmitSelect";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { Modal } from "@/components/Modal";
import { PageHeading } from "@/components/PageHeading";
import { FileViewer } from "@/app/admin/payables/[id]/FileViewer";
import { ExpenseDetail } from "@/app/expenses/ExpenseDetail";
import { isMonthStr, monthRange, shiftMonth } from "@/app/expenses/expensesView";
import { ADMIN_LIST_URL, adminListUrl, type AdminListQuery } from "./expensesAdminUrl";
import { ExpenseTable, type ExpenseRow } from "./ExpenseTable";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");
const UUID = /^[0-9a-f-]{36}$/i;

export async function ExpensesScreen({
  searchParams,
  openId,
}: {
  searchParams: Record<string, string | string[] | undefined>;
  openId?: string;
}) {
  const today = todayJST();

  // 手順1: ?month=・登録した人・勘定科目・要確認だけ
  const thisMonth = today.slice(0, 7);
  const monthParam = str(searchParams.month);
  const month = isMonthStr(monthParam) ? monthParam : thisMonth;
  const applicantParam = str(searchParams.applicant);
  const titleParam = str(searchParams.title);
  const base: AdminListQuery = {
    month: month === thisMonth ? undefined : month,
    applicant: UUID.test(applicantParam) ? applicantParam : undefined,
    title: UUID.test(titleParam) ? titleParam : undefined,
    check: str(searchParams.check) === "1",
  };
  const { from, to } = monthRange(month);

  // 手順2・3: 登録済みで、支払った日がその月のもの
  const items = await listAdminExpenses({
    from,
    to,
    applicantId: base.applicant ?? "",
    titleId: base.title ?? "",
    needsCheck: base.check ?? false,
  });
  // タイルと勘定科目の札(2026-12-23 G03 の見直し 案1)。月の全部の経費から数える
  const monthAll =
    base.applicant || base.title || base.check ? await listAdminExpenses({ from, to, applicantId: "", titleId: "", needsCheck: false }) : items;
  const monthTotal = monthAll.reduce((sum, e) => sum + e.total, 0);
  const checkCount = monthAll.filter((e) => e.checkFlags.length > 0).length;
  const withReceipt = monthAll.filter((e) => e.receiptFileId).length;
  const titleSums = new Map<string, { name: string; total: number; count: number }>();
  for (const e of monthAll) {
    if (!e.accountTitleId) continue;
    const t = titleSums.get(e.accountTitleId) ?? { name: e.accountTitleName ?? "−", total: 0, count: 0 };
    t.total += e.total;
    t.count += 1;
    titleSums.set(e.accountTitleId, t);
  }
  const titleChips = [...titleSums.entries()].sort((a, b) => b[1].total - a[1].total);
  const topTitle = titleChips[0]?.[1] ?? null;
  const applicants = await listExpenseApplicants();
  const titles = await listAccountTitles();
  // 選んでいる科目がこの月に無いときも、札を出して外せるようにする
  const selectedTitle = base.title && !titleSums.has(base.title) ? titles.find((t) => t.id === base.title) : undefined;
  const back = adminListUrl(base);

  // G04(モーダル)。登録済みのものだけ
  const opened = openId ? await getExpense(openId) : null;
  if (openId && (!opened || opened.status !== "confirmed")) redirect(back);

  const rows: ExpenseRow[] = items.map((e) => ({
    id: e.id,
    href: adminListUrl(base, adminExpenseUrl(e.id)),
    confirmedLabel: e.confirmedAt ? formatDateShort(e.confirmedAt) : "−",
    applicant: e.applicantName,
    spentLabel: e.spentOn ? formatDateShort(e.spentOn) : "−",
    payee: e.payeeName ?? "−",
    total: e.total,
    title: e.accountTitleName ?? "−",
    flag: topFlagText(e.checkFlags, e),
  }));
  const monthLabel = (m: string) => formatYearMonth(Number(m.slice(0, 4)), Number(m.slice(5, 7)));
  const monthQuery = (m: string) => (m === thisMonth ? undefined : m);
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G03 の見直し(案1): 月送り・タイル・藍の帯・勘定科目の札・表 */}
      <PageHeading title="経費">
        {/* 登録済みの、表示している月の経費(01 7.3) */}
        <a href={`${ADMIN_LIST_URL}/csv?month=${month}`} className={buttonClassName("secondary")}>
          CSVを出す（会計用）
        </a>
        <span className="text-xs text-ink-muted">スマホで登録した経費です。登録したら確定します（承認はありません）。</span>
      </PageHeading>
      <nav aria-label="月の切り替え" className="flex flex-wrap items-center gap-2">
        <LinkButton href={adminListUrl({ ...base, month: monthQuery(prev) })}>‹ 前の月</LinkButton>
        <span className="px-2 text-lg font-bold tabular-nums">{monthLabel(month)}</span>
        <LinkButton href={adminListUrl({ ...base, month: monthQuery(next) })}>次の月 ›</LinkButton>
        <span className="text-xs text-ink-muted">支払った日で数えます</span>
      </nav>

      <div className="flex flex-wrap gap-3">
        <Stat label="この月の経費" value={`${formatQuantity(monthTotal)}円`} sub={`${monthAll.length}件（税込）`} />
        <Stat
          label="要確認"
          value={`${checkCount}件`}
          sub="金額の違い・二重の疑いなど"
          tone={checkCount > 0 ? "warn" : undefined}
        />
        <Stat
          label="いちばん多い科目"
          value={topTitle ? topTitle.name : "−"}
          sub={topTitle ? `${formatQuantity(topTitle.total)}円・${topTitle.count}件` : "この月の経費はありません"}
        />
        <Stat label="領収書" value={`あり ${withReceipt}件`} sub={`なし ${monthAll.length - withReceipt}件（理由を記録）`} />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>経費の一覧</span>
          <span className="text-xs font-normal opacity-90">支払先を押すと、領収書と中身を開きます</span>
        </h2>
        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="勘定科目で絞り込む">
            <span className="mr-1 text-ink-muted">勘定科目</span>
            <TitleChip href={adminListUrl({ ...base, title: undefined })} current={!base.title} label="すべて" count={monthAll.length} />
            {titleChips.map(([id, t]) => (
              <TitleChip key={id} href={adminListUrl({ ...base, title: id })} current={base.title === id} label={t.name} count={t.count} />
            ))}
            {selectedTitle && <TitleChip href={adminListUrl(base)} current label={selectedTitle.name} count={0} />}
          </div>
          <form method="get" action={ADMIN_LIST_URL} className="flex flex-wrap items-center gap-3 text-sm">
            {base.month && <input type="hidden" name="month" value={month} />}
            {base.title && <input type="hidden" name="title" value={base.title} />}
            <AutoSubmitCheckbox name="check" label="要確認だけ" defaultChecked={base.check ?? false} />
            <AutoSubmitSelect name="applicant" defaultValue={base.applicant ?? ""} className="w-48" aria-label="登録した人">
              <option value="">登録した人：全員</option>
              {applicants.map((ap) => (
                <option key={ap.id} value={ap.id}>
                  {ap.name}
                </option>
              ))}
            </AutoSubmitSelect>
          </form>

          {rows.length === 0 ? <EmptyState message="この条件の経費はありません。" /> : <ExpenseTable rows={rows} />}
        </div>
      </section>

      {opened && (
        <Modal title="経費の詳細" closeHref={back}>
          <ExpenseModal expense={opened} />
        </Modal>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "warn" }) {
  return (
    <div
      className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${
        tone ? "border-warning-line bg-warning-soft" : "border-line bg-surface"
      }`}
    >
      <span className={`text-xs ${tone ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold break-words tabular-nums ${tone ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}

function TitleChip({ href, current, label, count }: { href: string; current: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 ${
        current ? "border-primary bg-primary font-bold text-white" : "border-line-strong bg-surface hover:bg-canvas"
      }`}
    >
      {label}
      <span className="text-xs font-normal opacity-80">{count}</span>
    </Link>
  );
}

// G04 経費の詳細(EV-12。見るだけ)
async function ExpenseModal({ expense: e }: { expense: Expense }) {
  // 手順1: 領収書のURL(10分)
  const urls = e.receiptFileId ? await getSignedUrls([e.receiptFileId]) : new Map<string, string>();
  const url = e.receiptFileId ? (urls.get(e.receiptFileId) ?? null) : null;

  // 手順2: check_flags を文にする(二重計上の疑いは相手の経費を「開く」で見られるようにする)
  const { flags, duplicate } = e.checkFlags.length > 0 ? await expenseFlagsForDisplay(e) : { flags: [], duplicate: null };
  const duplicateId = duplicate?.id ?? e.duplicateOf;
  // 手順3: 推定の理由を勘定科目の横に出す
  const reason =
    (e.accountTitleSource === "history" || e.accountTitleSource === "ai") && e.accountTitleReason ? e.accountTitleReason : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          {e.receiptFileId ? (
            <FileViewer url={url} contentType={e.receiptContentType} name={e.receiptName ?? "領収書の画像"} />
          ) : (
            <p className="rounded-md border border-line bg-canvas p-4 text-sm text-ink-muted">領収書なし（理由: {e.noReceiptReason ?? "−"}）</p>
          )}
        </div>
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            登録した人 <span className="font-bold">{e.applicantName}</span>
            {e.confirmedAt && <span className="ml-2 text-ink-muted tabular-nums">登録 {formatDateTime(e.confirmedAt)}</span>}
          </p>
          <ExpenseDetail expense={e} />
          {reason && <p className="text-sm text-ink-muted">（{reason}）</p>}
        </div>
      </div>

      {flags.length > 0 && (
        <Alert tone="warning">
          <span className="font-bold">確認が必要な点</span>
          <ul className="flex flex-col gap-1">
            {flags.map((f, i) => (
              <li key={`${f.code}-${i}`}>
                ・{f.message}
                {f.code === "CH-09" && duplicateId && (
                  <Link href={adminListUrl({}, adminExpenseUrl(duplicateId))} className="ml-2 font-bold text-primary underline">
                    開く
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}
