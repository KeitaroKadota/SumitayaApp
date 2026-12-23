import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity, formatYearMonth, formatYen } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { accountLabel, checkMatch, daysBetween, FEE_MAX, MAX_IGNORE_MEMO, type Candidate } from "@/utils/deposits";
import {
  candidatesForDeposits,
  countDepositsByStatus,
  getDeposit,
  getLastImport,
  isTargetAccount,
  isUuid,
  listBankAccounts,
  listDeposits,
  sumMatchedDeposits,
  listOpenInvoiceCustomers,
  listOpenInvoices,
  listSelectableInvoices,
  SELECT_INVOICES_LIMIT,
  type BankAccount,
  type Deposit,
  type OpenInvoice,
} from "@/utils/depositsServer";
import { invoiceUrl } from "@/utils/invoicesServer";
import { Alert } from "@/components/Alert";
import { AutoSubmitSelect } from "@/components/AutoSubmitSelect";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Modal } from "@/components/Modal";
import { PageHeading } from "@/components/PageHeading";
import { Select } from "@/components/Select";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { cancelImportAction, ignoreDepositAction, matchDepositAction, removeMatchAction, restoreDepositAction } from "./actions";
import { BackFields, IgnoreButton, SelectInvoiceForm, type SelectableInvoice } from "./DepositForms";
import {
  ACCOUNTS_URL,
  DEPOSITS_TABS,
  DEPOSITS_URL,
  IMPORT_URL,
  depositsUrl,
  isDepositsTab,
  isMonthStr,
  shiftMonth,
  type DepositsQuery,
  type DepositsTab,
} from "./depositsUrl";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

const doneMessage = (code: string, detail: string): string | null => {
  switch (code) {
    case "matched":
      return detail ? `消し込みました（${detail}）。` : "消し込みました。";
    case "removed":
      return "外しました。";
    case "ignored":
      return "対象外にしました。";
    case "restored":
      return "未消込に戻しました。";
    case "import_cancelled":
      return `取り込みを取り消しました（${detail}件）。`;
    case "imported": {
      // ?detail=新規,候補あり
      const [added, suggested] = detail.split(",").map((n) => Number(n) || 0);
      return `登録しました（新規 ${formatQuantity(added)}件・候補あり ${formatQuantity(suggested)}件）。`;
    }
    default:
      return null;
  }
};

const ERROR_MESSAGES: Record<string, string> = {
  conflict: "ほかの人がこの入金を更新しました。画面を開き直してください。",
  status: "この入金は、すでに消込済み・対象外です。画面を開き直してください。",
  not_matched: "この入金は消込済みではありません。画面を開き直してください。",
  not_found: "入金または請求書が見つかりません。画面を開き直してください。",
  invoice_void: "この請求書は取り消されています。",
  invoice_taken: "この請求書は、ほかの入金で消し込まれています。",
  invoice_required: "請求書を選んでください。",
  amount: "金額が合わないため消し込めません。",
  date: "入金日が請求書の発行日より前のため、消し込めません。",
  ignore_reason: "対象外の理由を選んでください。",
  ignore_memo: `メモは${MAX_IGNORE_MEMO}文字以内で入力してください。`,
  import_matched: "消込済みの明細があるため取り消せません。先に消込を外してください。",
  import_not_found: "この取り込みは取り消せません（すでに取り消されています）。",
  failed: "保存できませんでした。時間をおいてもう一度お試しください。",
};

// 2件目以降の候補・G03 で選べない理由(CH-06)
const AMOUNT_REASON = "金額が合わないため、初回は消し込めません（まとめ払い・一部入金は今後の対応）";

// G01 入金消込(E-06 03 EV-01)と、G03 請求書を選んで消込(?select=入金のID。EV-05)
export default async function DepositsPage({ searchParams }: PageProps<"/admin/deposits">) {
  await requireAccess("receivables", DEPOSITS_URL);
  const params = await searchParams;
  const today = todayJST();

  // 手順1: ?tab=(なければ未消込)、?account=(なければ並び順の最初の対象口座)、?month=(【仮】なければ今月。E-06-仮-11)
  const accounts = (await listBankAccounts()).filter(isTargetAccount);
  const tabParam = str(params.tab);
  const tab: DepositsTab = isDepositsTab(tabParam) ? tabParam : "unmatched";
  const accountParam = str(params.account);
  const account: BankAccount | null = accounts.find((a) => a.id === accountParam) ?? accounts[0] ?? null;
  const monthParam = str(params.month);
  const month = isMonthStr(monthParam) ? monthParam : today.slice(0, 7);
  const base: DepositsQuery = { tab, account: account?.id, month: month === today.slice(0, 7) ? undefined : month };
  const back = { tab, account: account?.id ?? "", month };

  const done = doneMessage(str(params.done), str(params.detail));
  const errorCode = str(params.error);
  const selectId = str(params.select);
  const error = ERROR_MESSAGES[errorCode] ?? null;

  // 手順3・4
  const openInvoices = await listOpenInvoices();
  const invoiceById = new Map(openInvoices.map((i) => [i.id, i]));
  const counts = account ? await countDepositsByStatus(account.id, month) : { unmatched: 0, matched: 0, ignored: 0 };
  const deposits = account && tab !== "invoices" ? await listDeposits(account.id, month, tab) : [];
  // タイル(2026-12-23 案1): 未消込のうち候補のある件数・この月に消し込んだ合計・未入金の請求書(うち期限切れ)
  const unmatchedDeposits = !account ? [] : tab === "unmatched" ? deposits : await listDeposits(account.id, month, "unmatched");
  const candidates = candidatesForDeposits(unmatchedDeposits, openInvoices);
  const withCandidate = unmatchedDeposits.filter((d) => (candidates.get(d.id) ?? []).length > 0).length;
  const matchedTotal = account ? await sumMatchedDeposits(account.id, month) : 0;
  const openTotal = openInvoices.reduce((sum, i) => sum + i.total, 0);
  const overdueInvoices = openInvoices.filter((i) => i.dueOn !== null && i.dueOn < today);
  // 手順5
  const lastImport = account ? await getLastImport(account.id) : null;

  // G03(モーダル)。未消込でなければ G01 に戻す(EV-05 手順1)
  let selectDeposit: Deposit | null = null;
  if (selectId) {
    selectDeposit = isUuid(selectId) ? await getDeposit(selectId) : null;
    if (!selectDeposit || selectDeposit.matchStatus !== "unmatched") redirect(depositsUrl({ ...base, error: "status" }));
  }

  const monthLabel = (m: string) => formatYearMonth(Number(m.slice(0, 4)), Number(m.slice(5, 7)));
  const prevMonth = shiftMonth(month, -1);
  const nextMonth = shiftMonth(month, 1);
  const monthQuery = (m: string) => (m === today.slice(0, 7) ? undefined : m);

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G01 の見直し(案1): 見出し・口座と月送り・タイル・件数付きのタブ・表 */}
      <PageHeading title="入金消込">
        <LinkButton href={IMPORT_URL} variant="primary">
          明細を取り込む
        </LinkButton>
        <LinkButton href={ACCOUNTS_URL}>口座の設定</LinkButton>
        <LinkButton href="/admin/invoices">請求書の発行</LinkButton>
        {/* 手順2: 仮の形の表示(常に出す。閉じられない。要件整理 8.2) */}
        <span className="text-xs text-ink-muted">
          仮の形: 銀行の明細と請求書の照らし合わせまで。会計ソフト（エプソン 財務会計）への連携は今後の対応です。
        </span>
      </PageHeading>
      {done && <Alert tone="success">{done}</Alert>}
      {error && !selectDeposit && <Alert tone="error">{error}</Alert>}

      {account && (
        <div className="flex flex-wrap items-center gap-3">
          <form method="get" className="flex items-center gap-2">
            {tab !== "unmatched" && <input type="hidden" name="tab" value={tab} />}
            {base.month && <input type="hidden" name="month" value={month} />}
            <label htmlFor="account" className="text-sm text-ink-muted">
              口座
            </label>
            <AutoSubmitSelect id="account" name="account" defaultValue={account.id} className="w-72">
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {accountLabel(a)}
                </option>
              ))}
            </AutoSubmitSelect>
          </form>
          <nav aria-label="月の切り替え" className="flex flex-wrap items-center gap-2">
            <LinkButton href={depositsUrl({ ...base, month: monthQuery(prevMonth) })}>‹ 前の月</LinkButton>
            <span className="px-2 text-lg font-bold tabular-nums">{monthLabel(month)}（入金日）</span>
            <LinkButton href={depositsUrl({ ...base, month: monthQuery(nextMonth) })}>次の月 ›</LinkButton>
            {base.month && <LinkButton href={depositsUrl({ ...base, month: undefined })}>今月</LinkButton>}
          </nav>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <Stat
          label="未消込の入金"
          value={`${formatQuantity(counts.unmatched)}件`}
          sub={counts.unmatched > 0 ? `うち候補あり ${formatQuantity(withCandidate)}件` : "ありません"}
          warn={counts.unmatched > 0}
        />
        <Stat label={`消込済み（${monthLabel(month)}）`} value={`${formatQuantity(counts.matched)}件`} sub={`${formatQuantity(matchedTotal)}円`} />
        <Stat label={`対象外（${monthLabel(month)}）`} value={`${formatQuantity(counts.ignored)}件`} sub="利息・カード売上など" />
        <Stat
          label="未入金の請求書"
          value={`${formatQuantity(openInvoices.length)}件`}
          sub={`${formatQuantity(openTotal)}円${overdueInvoices.length > 0 ? `・うち期限切れ ${formatQuantity(overdueInvoices.length)}件` : ""}`}
          warn={overdueInvoices.length > 0}
        />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>入金</span>
          <span className="text-xs font-normal opacity-90">{tab === "invoices" ? "お支払期限の古い順" : "入金日の新しい順"}</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="表示する一覧">
          {DEPOSITS_TABS.map((t) => {
            const current = t.key === tab;
            const n = t.key === "invoices" ? openInvoices.length : counts[t.key];
            return (
              <Link
                key={t.key}
                href={depositsUrl({ ...base, tab: t.key })}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}
                <span className="text-xs font-normal">{formatQuantity(n)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          {tab === "invoices" ? (
            <UnpaidInvoices invoices={openInvoices} today={today} />
          ) : !account ? (
            <EmptyState
              message="消込の対象の口座がありません。口座の設定で登録してください。"
              action={
                <LinkButton href={ACCOUNTS_URL} variant="primary">
                  口座の設定
                </LinkButton>
              }
            />
          ) : deposits.length === 0 ? (
            <EmptyState message="この口座・月の入金はありません。" />
          ) : tab === "unmatched" ? (
            <UnmatchedTable deposits={deposits} candidates={candidates} invoiceById={invoiceById} back={back} />
          ) : tab === "matched" ? (
            <MatchedTable deposits={deposits} back={back} />
          ) : (
            <IgnoredTable deposits={deposits} back={back} />
          )}

          {account && lastImport && (
            <form action={cancelImportAction} className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
              <input type="hidden" name="batch_id" value={lastImport.batchId} />
              <BackFields {...back} />
              <span>
                最後の取り込み: {formatDateTime(lastImport.appliedAt)} {lastImport.byName ?? ""}（{account.bankName} {formatQuantity(lastImport.rowCount)}件）
              </span>
              <ConfirmSubmitButton
                variant="secondary"
                pendingText="取消中…"
                confirmMessage={`この取り込み（${lastImport.rowCount}件）を取り消してよいですか？取り込んだ明細が消えます。`}
              >
                この取り込みを取り消す
              </ConfirmSubmitButton>
            </form>
          )}
        </div>
      </section>

      {selectDeposit && account && (
        <Modal title="請求書を選んで消込" closeHref={depositsUrl(base)}>
          <SelectInvoices
            deposit={selectDeposit}
            accountText={accountLabel(accounts.find((a) => a.id === selectDeposit.bankAccountId) ?? account)}
            customerParam={str(params.customer)}
            qParam={str(params.q)}
            base={base}
            back={back}
            error={error}
          />
        </Modal>
      )}
    </div>
  );
}

type Back = { tab: string; account: string; month: string };

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`}>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}

// 候補が合った理由の札(合った: 緑の ✓、合わない: 灰の −)
function ReasonTag({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-px text-[11px] whitespace-nowrap ${
        ok ? "bg-[#E3F2EA] font-bold text-[#1F7A4D]" : "bg-[#EEEDEA] text-ink-muted"
      }`}
    >
      {ok ? "✓" : "−"} {children}
    </span>
  );
}

const payerOf = (d: Deposit) => d.payerName ?? d.description ?? "−";

function UnmatchedTable({
  deposits,
  candidates,
  invoiceById,
  back,
}: {
  deposits: Deposit[];
  candidates: Map<string, Candidate[]>;
  invoiceById: Map<string, OpenInvoice>;
  back: Back;
}) {
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full text-sm">
        <thead className="text-left">
          <tr>
            <th className={TABLE_HEAD_CELL}>入金日</th>
            <th className={TABLE_HEAD_CELL}>振込名義</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>入金額（円）</th>
            <th className={TABLE_HEAD_CELL}>候補の請求書</th>
            <th className={TABLE_HEAD_CELL}>操作</th>
          </tr>
        </thead>
        <tbody>
          {deposits.map((d) => {
            const list = candidates.get(d.id) ?? [];
            const top = list[0];
            const inv = top ? invoiceById.get(top.invoiceId) : undefined;
            const selectHref = depositsUrl({ tab: "unmatched", account: back.account, month: back.month, select: d.id });
            return (
              <tr key={d.id} className={`${TABLE_BODY_ROW} align-top`}>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(d.transactionOn)}</td>
                <td className="px-3 py-2 break-words">{payerOf(d)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(d.deposit)}</td>
                <td className="px-3 py-2">
                  {top && inv ? (
                    <div className="flex flex-col gap-1">
                      <p>
                        <Link href={invoiceUrl(inv.id)} className="font-bold text-primary hover:underline tabular-nums">
                          {inv.invoiceNo}
                        </Link>{" "}
                        {inv.addressee}
                      </p>
                      <p className="tabular-nums">
                        {formatYen(inv.total, "included")}
                        {top.fee > 0 && <span className="ml-1">（差 {formatYen(top.fee)}＝手数料）</span>}
                      </p>
                      {/* 合った理由の札(2026-12-23 案1) */}
                      <p className="flex flex-wrap items-center gap-1">
                        <ReasonTag ok>{top.fee > 0 ? "金額（手数料の範囲）" : "金額"}</ReasonTag>
                        <ReasonTag ok={top.nameMatched}>振込名義</ReasonTag>
                        {list.length > 1 && <span className="text-xs text-ink-muted">ほかに候補 {list.length - 1}件</span>}
                      </p>
                    </div>
                  ) : (
                    <span className="text-ink-muted">候補なし</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-2">
                    {top && inv ? (
                      <>
                        {/* 確認のダイアログは出さず、そのまま確定する(外せるため。02 G01) */}
                        <form action={matchDepositAction}>
                          <input type="hidden" name="txn_id" value={d.id} />
                          <input type="hidden" name="invoice_id" value={inv.id} />
                          <input type="hidden" name="version" value={d.version} />
                          <BackFields {...back} />
                          <SubmitButton pendingText="消込中…">消込する</SubmitButton>
                        </form>
                        <LinkButton href={selectHref}>ほかを選ぶ</LinkButton>
                      </>
                    ) : (
                      <LinkButton href={selectHref}>請求書を選ぶ</LinkButton>
                    )}
                    <IgnoreButton
                      txnId={d.id}
                      label={`${formatDateShort(d.transactionOn)} ${payerOf(d)} ${formatYen(d.deposit)}`}
                      back={back}
                      action={ignoreDepositAction}
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MatchedTable({ deposits, back }: { deposits: Deposit[]; back: Back }) {
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full text-sm">
        <thead className="text-left">
          <tr>
            <th className={TABLE_HEAD_CELL}>入金日</th>
            <th className={TABLE_HEAD_CELL}>振込名義</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>入金額（円）</th>
            <th className={TABLE_HEAD_CELL}>請求書</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>手数料（円）</th>
            <th className={TABLE_HEAD_CELL}>消し込んだ人</th>
            <th className={TABLE_HEAD_CELL}>操作</th>
          </tr>
        </thead>
        <tbody>
          {deposits.map((d) => (
            <tr key={d.id} className={`${TABLE_BODY_ROW} align-top`}>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(d.transactionOn)}</td>
              <td className="px-3 py-2 break-words">{payerOf(d)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(d.deposit)}</td>
              <td className="px-3 py-2">
                {d.invoiceId && (
                  <Link href={invoiceUrl(d.invoiceId)} className="font-bold text-primary hover:underline tabular-nums">
                    {d.invoiceNo}
                  </Link>
                )}{" "}
                {d.invoiceAddressee}
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(d.feeAmount)}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                {d.matchedByName ?? "−"} {d.matchedAt ? formatDateShort(d.matchedAt) : ""}
              </td>
              <td className="px-3 py-2">
                <form action={removeMatchAction}>
                  <input type="hidden" name="txn_id" value={d.id} />
                  <input type="hidden" name="version" value={d.version} />
                  <BackFields {...back} />
                  <ConfirmSubmitButton
                    variant="secondary"
                    pendingText="外し中…"
                    confirmMessage="この消込を外してよいですか？請求書は未入金に戻ります。"
                  >
                    外す
                  </ConfirmSubmitButton>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IgnoredTable({ deposits, back }: { deposits: Deposit[]; back: Back }) {
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full text-sm">
        <thead className="text-left">
          <tr>
            <th className={TABLE_HEAD_CELL}>入金日</th>
            <th className={TABLE_HEAD_CELL}>振込名義</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>入金額（円）</th>
            <th className={TABLE_HEAD_CELL}>理由</th>
            <th className={TABLE_HEAD_CELL}>操作</th>
          </tr>
        </thead>
        <tbody>
          {deposits.map((d) => (
            <tr key={d.id} className={`${TABLE_BODY_ROW} align-top`}>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(d.transactionOn)}</td>
              <td className="px-3 py-2 break-words">{payerOf(d)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(d.deposit)}</td>
              <td className="px-3 py-2 break-words">{d.ignoreReason}</td>
              <td className="px-3 py-2">
                <form action={restoreDepositAction}>
                  <input type="hidden" name="txn_id" value={d.id} />
                  <BackFields {...back} />
                  <SubmitButton variant="secondary" pendingText="戻し中…">
                    未消込に戻す
                  </SubmitButton>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 未入金の請求書(EV-01 手順4)。期限の古い順。期限を過ぎたものは「期限切れ（○日）」
function UnpaidInvoices({ invoices, today }: { invoices: OpenInvoice[]; today: string }) {
  if (invoices.length === 0) return <EmptyState message="未入金の請求書はありません。" />;
  const total = invoices.reduce((sum, i) => sum + i.total, 0);
  return (
    <div className="flex flex-col gap-2">
      <div className={TABLE_SCROLL_BOX}>
        <table className="w-full text-sm">
          <thead className="text-left">
            <tr>
              <th className={TABLE_HEAD_CELL}>番号</th>
              <th className={TABLE_HEAD_CELL}>取引先</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>ご請求額（税込・円）</th>
              <th className={TABLE_HEAD_CELL}>お支払期限</th>
              <th className={TABLE_HEAD_CELL}>状態</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((i) => {
              // 【仮】期限切れは「期限の日 < 今日」(E-05 の一覧と同じ。00_仮決め一覧 E-06-仮-12)
              const overdue = i.dueOn !== null && i.dueOn < today;
              return (
                <tr key={i.id} className={TABLE_BODY_ROW}>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    <Link href={invoiceUrl(i.id)} className="font-bold text-primary hover:underline">
                      {i.invoiceNo}
                    </Link>
                  </td>
                  <td className="px-3 py-2 break-words">{i.addressee}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(i.total)}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{i.dueOn ? formatDateShort(i.dueOn) : "−"}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {overdue && i.dueOn ? (
                      <Badge tone="danger">期限切れ（{daysBetween(i.dueOn, today)}日）</Badge>
                    ) : (
                      <Badge tone="warning">未入金</Badge>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm font-bold tabular-nums">
        合計 {formatQuantity(invoices.length)}件 {formatYen(total, "included")}
      </p>
    </div>
  );
}

// G03 請求書を選んで消込(EV-05): 発行済み・未入金・発行日 ≦ 入金日 の請求書。手数料の範囲外は選べない印を付ける
async function SelectInvoices({
  deposit,
  accountText,
  customerParam,
  qParam,
  base,
  back,
  error,
}: {
  deposit: Deposit;
  accountText: string;
  customerParam: string;
  qParam: string;
  base: DepositsQuery;
  back: Back;
  error: string | null;
}) {
  const customerId = isUuid(customerParam) ? customerParam : "";
  const q = qParam.slice(0, 50);
  const [customers, invoices] = [await listOpenInvoiceCustomers(), await listSelectableInvoices(deposit.transactionOn, { customerId, q })];
  const rows: SelectableInvoice[] = invoices.map((i) => {
    const check = checkMatch(deposit, i);
    return {
      id: i.id,
      invoiceNo: i.invoiceNo,
      addressee: i.addressee,
      total: i.total,
      dueLabel: i.dueOn ? formatDateShort(i.dueOn) : "−",
      diff: deposit.deposit - i.total,
      selectable: check.ok,
      reason: check.ok ? null : AMOUNT_REASON,
    };
  });
  // 選べる請求書を先に(その中は期限の古い順のまま)
  rows.sort((a, b) => Number(b.selectable) - Number(a.selectable));
  const defaultId =
    (deposit.suggestedInvoiceId && rows.find((r) => r.id === deposit.suggestedInvoiceId && r.selectable)?.id) ??
    rows.find((r) => r.selectable)?.id ??
    null;

  return (
    <div className="flex flex-col gap-3">
      {error && <Alert tone="error">{error}</Alert>}
      <p className="rounded-md bg-primary-soft px-3.5 py-2.5 text-sm tabular-nums">
        入金 {formatDateShort(deposit.transactionOn)} {payerOf(deposit)} <span className="text-base font-bold">{formatYen(deposit.deposit)}</span>（{accountText}）
      </p>
      <form method="get" action={DEPOSITS_URL} className="flex flex-wrap items-end gap-2">
        {base.tab && base.tab !== "unmatched" && <input type="hidden" name="tab" value={base.tab} />}
        {base.account && <input type="hidden" name="account" value={base.account} />}
        {base.month && <input type="hidden" name="month" value={base.month} />}
        <input type="hidden" name="select" value={deposit.id} />
        <Field id="select_customer" label="取引先">
          <Select id="select_customer" name="customer" defaultValue={customerId} className="w-56">
            <option value="">すべて</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="select_q" label="番号・取引先名">
          <TextInput id="select_q" name="q" defaultValue={q} className="w-56" />
        </Field>
        <button type="submit" className={buttonClassName("secondary")}>
          検索する
        </button>
      </form>
      <p className="text-xs text-ink-muted">
        差が振込手数料の範囲（1〜{formatQuantity(FEE_MAX)}円）を超える請求書は選べません。{SELECT_INVOICES_LIMIT}件まで出します。
      </p>
      <SelectInvoiceForm
        txnId={deposit.id}
        version={deposit.version}
        invoices={rows}
        defaultInvoiceId={defaultId}
        back={back}
        closeHref={depositsUrl(base)}
        action={matchDepositAction}
      />
    </div>
  );
}
