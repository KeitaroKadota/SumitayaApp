import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { BANK_CSV_FORMATS, bankCsvFormatLabel } from "@/utils/bankCsv";
import { ACCOUNT_TYPES } from "@/utils/deposits";
import { getBankAccount, isImportableAccount, isUuid, listAccountImportInfo, listBankAccounts, type BankAccount } from "@/utils/depositsServer";
import { formatDateTime, formatQuantity } from "@/utils/format";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { Modal } from "@/components/Modal";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { ACCOUNTS_URL, DEPOSITS_URL, IMPORT_URL } from "../depositsUrl";
import { saveBankAccountAction } from "./actions";
import { AccountForm } from "./AccountForm";

const FORMAT_OPTIONS = Object.entries(BANK_CSV_FORMATS).map(([value, f]) => ({ value, label: f.label }));

const initialOf = (a: BankAccount | null): Record<string, string> =>
  a
    ? {
        bank_name: a.bankName,
        branch_name: a.branchName ?? "",
        account_type: a.accountType,
        account_number_last4: a.last4 ?? "",
        has_online_banking: a.hasOnlineBanking ? "1" : "",
        csv_format: a.csvFormat ?? "",
        is_target: a.isTarget ? "1" : "",
        sort_order: String(a.sortOrder),
        is_active: a.isActive ? "1" : "",
      }
    : // 新しい口座の初期値(01 6.1 の初期値と同じ)
      { account_type: "ordinary", is_target: "1", is_active: "1", sort_order: "0" };

// G04 銀行口座の設定(E-06 03 EV-10)。登録・編集はモーダル(?edit=new・?edit=口座のID)
export default async function BankAccountsPage({ searchParams }: PageProps<"/admin/deposits/accounts">) {
  await requireAccess("receivables", ACCOUNTS_URL);
  const params = await searchParams;
  const edit = typeof params.edit === "string" ? params.edit : "";
  const accounts = await listBankAccounts();
  const editing = edit && edit !== "new" && isUuid(edit) ? await getBankAccount(edit) : null;
  const showForm = edit === "new" || !!editing;
  // 2026-12-23 G04 の見直し(案1): タイル・最後の取り込みの列・CSVの形が未設定の対象口座は黄の札
  const info = await listAccountImportInfo();
  const active = accounts.filter((a) => a.isActive);
  const targets = active.filter((a) => a.isTarget);
  // 取り込めない対象の口座(ネットバンキングが無い、またはCSVの形が未設定。CH-02)
  const notImportable = targets.filter((a) => !isImportableAccount(a));

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="銀行口座の設定">
        <LinkButton href={`${ACCOUNTS_URL}?edit=new`} variant="primary">
          ＋ 口座を登録する
        </LinkButton>
        <LinkButton href={DEPOSITS_URL}>入金消込へ</LinkButton>
        <LinkButton href={IMPORT_URL}>明細を取り込む</LinkButton>
      </PageHeading>
      {params.saved === "1" && <Alert tone="success">保存しました。</Alert>}
      {edit && edit !== "new" && !editing && <Alert tone="error">この口座は見つかりません。</Alert>}

      <div className="flex flex-wrap gap-3">
        <Stat label="登録した口座" value={`${formatQuantity(accounts.length)}口座`} sub={`使っている ${formatQuantity(active.length)}`} />
        <Stat label="消込の対象" value={`${formatQuantity(targets.length)}口座`} sub="入金消込で選べる口座" />
        <Stat
          label="取り込めない対象の口座"
          value={`${formatQuantity(notImportable.length)}口座`}
          sub={notImportable.length > 0 ? `${notImportable.map((a) => a.bankName).join("・")}（ネットバンキングなし・CSVの形が未設定）` : "ありません"}
          warn={notImportable.length > 0}
        />
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>口座</span>
            <span className="text-xs font-normal opacity-90">並び順</span>
          </h2>
          <div className="p-5">
            {accounts.length === 0 ? (
              <EmptyState message="口座はまだ登録されていません。" />
            ) : (
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>銀行</th>
                      <th className={TABLE_HEAD_CELL}>支店</th>
                      <th className={TABLE_HEAD_CELL}>種類</th>
                      <th className={TABLE_HEAD_CELL}>番号（下4けた）</th>
                      <th className={TABLE_HEAD_CELL}>ネットバンキング</th>
                      <th className={TABLE_HEAD_CELL}>CSVの形</th>
                      <th className={TABLE_HEAD_CELL}>消込の対象</th>
                      <th className={TABLE_HEAD_CELL}>最後の取り込み</th>
                      <th className={TABLE_HEAD_CELL}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((a) => {
                      const last = info.get(a.id)?.lastImportedAt ?? null;
                      const unset = a.isActive && a.isTarget && a.hasOnlineBanking && !a.csvFormat;
                      return (
                        <tr key={a.id} className={`${TABLE_BODY_ROW} ${a.isActive ? "" : "text-ink-muted"}`}>
                          <td className="px-3 py-2 break-words">
                            <span className={`font-bold ${a.isActive ? "text-primary" : ""}`}>{a.bankName}</span>
                            {!a.isActive && (
                              <span className="ml-2">
                                <Badge tone="neutral">使っていない</Badge>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">{a.branchName ?? "−"}</td>
                          <td className="px-3 py-2">{ACCOUNT_TYPES[a.accountType]}</td>
                          <td className="px-3 py-2 tabular-nums">{a.last4 ? `…${a.last4}` : "−"}</td>
                          <td className="px-3 py-2">{a.hasOnlineBanking ? "あり" : "なし"}</td>
                          <td className="px-3 py-2">
                            {a.csvFormat ? (
                              bankCsvFormatLabel(a.csvFormat)
                            ) : unset ? (
                              <span className="inline-flex rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-bold whitespace-nowrap text-warning">
                                未設定（取り込めません）
                              </span>
                            ) : (
                              "−"
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {a.isTarget ? (
                              <span className="inline-flex rounded-full bg-[#E3F2EA] px-2.5 py-0.5 text-xs font-bold text-[#1F7A4D]">○</span>
                            ) : (
                              "−"
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">{last ? formatDateTime(last) : "−"}</td>
                          <td className="px-3 py-2">
                            <Link href={`${ACCOUNTS_URL}?edit=${a.id}`} className="font-bold text-primary hover:underline">
                              編集
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">CSVの形とは</h2>
            <p>銀行ごとに明細のCSVの列の並びが違うため、口座ごとに「CSVの形」を選びます。空のときは、その口座の明細は取り込めません。</p>
            <ul className="flex flex-col gap-1">
              {FORMAT_OPTIONS.map((f) => (
                <li key={f.value} className="font-bold">
                  ・{f.label}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-muted">
              ここに無い銀行は、Excel で「取引日・摘要・入金・出金・残高」の5列に並べ替えて、汎用の形で取り込めます。口座番号は下4けただけを登録します。
            </p>
          </section>
        </aside>
      </div>

      {showForm && (
        <Modal title={editing ? `${editing.bankName}の編集` : "口座を登録する"} closeHref={ACCOUNTS_URL}>
          <AccountForm
            key={editing?.id ?? "new"}
            initial={initialOf(editing)}
            formatOptions={FORMAT_OPTIONS}
            closeHref={ACCOUNTS_URL}
            action={saveBankAccountAction.bind(null, editing?.id ?? null)}
          />
        </Modal>
      )}
    </div>
  );
}

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`}>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
