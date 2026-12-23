// G02 経費の登録(撮影。スマホ。E-07 03 EV-02)。機能キー expenses_apply(全員)。
// 撮影するとすぐに保存・読み取りを行い、終わったら /expenses/[id] の確認の画面へ移る。
import { fullName, requireAccess } from "@/utils/auth";
import { EXPENSES_URL } from "@/utils/expenseClaimsServer";
import { isStorageConfigured } from "@/utils/storage";
import { BackLink } from "@/components/LinkButton";
import { StaffHeader } from "@/components/StaffHeader";
import { createExpenseFromReceipt } from "../actions";
import { ReceiptCapture } from "../ReceiptCapture";

// 撮影のあとの操作は AI の読み取り(30秒で打ち切り)を待つので、操作の時間の上限を長めにする
export const maxDuration = 60;

export default async function NewExpensePage() {
  const me = await requireAccess("expenses_apply", `${EXPENSES_URL}/new`);
  const configured = isStorageConfigured();

  return (
    <>
      <StaffHeader name={fullName(me)} />
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
        <div>
          <BackLink href={EXPENSES_URL} label="一覧へ" />
        </div>
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <span aria-hidden className="h-6 w-[5px] rounded-sm bg-accent" />
          経費の登録
        </h1>
        <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
          <h2 className="font-bold">領収書</h2>
          {/* 撮り方の案内の枠(2026-12-23 G02 の見直し 案1) */}
          <div className="flex flex-col items-center gap-1 rounded-lg border-2 border-dashed border-line-strong bg-canvas px-4 py-8 text-center">
            <span aria-hidden className="text-4xl">🧾</span>
            <span className="font-bold">領収書を画面いっぱいに</span>
            <span className="text-sm text-ink-muted">明るい所で、4つの角が入るように撮ってください</span>
          </div>
          <ReceiptCapture action={createExpenseFromReceipt} endpoint={`${EXPENSES_URL}/files`} configured={configured} />
          <p className="text-sm text-ink-muted">
            撮るとすぐに、日付・金額・お店・勘定科目を読み取ります（30秒ほど）。次の画面で確かめて登録します。紙の領収書は捨てずに保管してください。
          </p>
        </section>
      </main>
    </>
  );
}
