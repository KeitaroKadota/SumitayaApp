import { requireAccess } from "@/utils/auth";
import { bankCsvFormatLabel } from "@/utils/bankCsv";
import { accountLabel } from "@/utils/deposits";
import { isImportableAccount, isTargetAccount, listAccountImportInfo, listBankAccounts } from "@/utils/depositsServer";
import { formatDateShort } from "@/utils/format";
import { Alert } from "@/components/Alert";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { ACCOUNTS_URL, DEPOSITS_URL, IMPORT_URL } from "../depositsUrl";
import { cancelBankPreview } from "./actions";
import { DepositImportForm } from "./DepositImportForm";

// G02 明細の取り込み(E-06 03 EV-02・EV-03。A-01 の「確認→登録」の2段階)
// 2026-12-23 G02 の見直し(案1): 売上の取り込みと同じ2列。左に取り込み(① 口座 ② ファイル → 確認)、右の脇に口座ごとの入っている期間とダウンロードのしかた
export default async function DepositImportPage({ searchParams }: PageProps<"/admin/deposits/import">) {
  await requireAccess("receivables", IMPORT_URL);
  const params = await searchParams;
  const accountParam = typeof params.account === "string" ? params.account : "";

  // 消込の対象の口座を出す。CSVの形が設定されていない口座は選べない(CH-02)
  const targets = (await listBankAccounts()).filter(isTargetAccount);
  const accounts = targets.map((a) => ({
    id: a.id,
    label: accountLabel(a),
    formatLabel: bankCsvFormatLabel(a.csvFormat),
    importable: isImportableAccount(a),
  }));
  const first = accounts.find((a) => a.id === accountParam && a.importable) ?? accounts.find((a) => a.importable);
  const info = await listAccountImportInfo();

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="銀行の明細を取り込む">
        <LinkButton href={DEPOSITS_URL}>入金消込へ</LinkButton>
        <LinkButton href={ACCOUNTS_URL}>口座の設定</LinkButton>
      </PageHeading>
      {!first && <Alert tone="warning">取り込める口座がありません。口座の設定で「CSVの形」を選んでください。</Alert>}
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[999_1_560px]">
          <DepositImportForm
            uploadUrl={`${IMPORT_URL}/upload`}
            accounts={accounts}
            defaultAccountId={first?.id ?? ""}
            cancelAction={cancelBankPreview}
          />
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-5 py-3 font-bold text-white">口座ごとの入っている期間</h2>
            {accounts.length === 0 ? (
              <p className="p-4 text-sm text-ink-muted">消込の対象の口座がありません。</p>
            ) : (
              <ul className="flex flex-col gap-2 p-4 text-sm">
                {accounts.map((a) => {
                  const p = info.get(a.id);
                  return (
                    <li key={a.id} className={`border-b border-line pb-2 last:border-b-0 last:pb-0 ${a.importable ? "" : "text-ink-muted"}`}>
                      <p className="font-bold break-words">{a.label}</p>
                      <p className="text-xs">
                        {!a.importable
                          ? "CSVの形が未設定のため取り込めません"
                          : p?.from && p.to
                            ? `入っている期間: ${formatDateShort(p.from)}〜${formatDateShort(p.to)}`
                            : "まだ取り込んでいません"}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">明細のダウンロードのしかた</h2>
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              <li>ネットバンキングにログイン</li>
              <li>「入出金明細」で期間を選んで、CSVでダウンロード</li>
              <li>左の ① で口座、② でファイルを選んで ［内容を確認する］</li>
              <li>確認で件数とエラーを確かめて ［登録する］</li>
            </ol>
            <p className="text-xs text-ink-muted">
              前回と重なる期間を選んでも、同じ明細は二重に入りません。取り込んだファイルそのものは保存しません（中身の行だけを保存します）。
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
