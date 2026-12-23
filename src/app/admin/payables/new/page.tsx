import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateTime, formatQuantity } from "@/utils/format";
import { getAiUsage } from "@/utils/gemini";
import { listActiveSuppliers } from "@/utils/masters";
import { PAYABLE_STATUSES } from "@/utils/payables";
import { listRecentPayables } from "@/utils/payablesServer";
import { isStorageConfigured } from "@/utils/storage";
import { Badge } from "@/components/Badge";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { registerReceivedInvoice } from "../actions";
import { LIST_URL, SCHEDULE_URL, STATUS_TONES } from "../payablesView";
import { RegisterForm } from "./RegisterForm";

// 「登録して読み取る」は AI の読み取り(30秒で打ち切り)を待つので、操作の時間の上限を長めにする
export const maxDuration = 60;

// 右の脇に出す最近の登録の件数(【仮】2026-12-23 案1)
const RECENT_COUNT = 5;

// G02 請求書の登録(撮影・アップロード)(E-04 03 EV-02)。PC・スマホ
// 2026-12-23 G02 の見直し(案1): 2列。左に ① 種類 ② 仕入先 ③ 請求書、右の脇に最近の登録と AI の読み取りの説明・残りの回数
export default async function NewPayablePage() {
  await requireAccess("payables", "/admin/payables/new");
  // 手順1: 取引中の仕入先(名前順)
  const suppliers = await listActiveSuppliers();
  // 手順2: ファイルの保存先の設定
  const configured = isStorageConfigured();
  const [recent, usage] = [await listRecentPayables(RECENT_COUNT), await getAiUsage()];

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="請求書を登録する">
        <LinkButton href={LIST_URL}>受け取った請求書の一覧へ</LinkButton>
        <LinkButton href={SCHEDULE_URL}>支払予定</LinkButton>
      </PageHeading>
      <div className="flex flex-wrap items-start gap-4">
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>請求書を登録する</span>
            <span className="text-xs font-normal opacity-90">1件ずつ</span>
          </h2>
          <div className="p-5">
            <RegisterForm
              action={registerReceivedInvoice}
              suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
              configured={configured}
              endpoint="/admin/payables/files"
            />
          </div>
        </section>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-5 py-3 font-bold text-white">最近の登録</h2>
            {recent.length === 0 ? (
              <p className="p-4 text-sm text-ink-muted">まだ登録はありません。</p>
            ) : (
              <ul className="flex flex-col gap-2 p-4 text-sm">
                {recent.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-2 border-b border-line pb-2 last:border-b-0 last:pb-0">
                    <span className="min-w-0">
                      <span className="block text-xs text-ink-muted tabular-nums">{formatDateTime(r.createdAt)}</span>
                      <Link href={`${LIST_URL}/${r.id}`} className="font-bold break-words text-primary hover:underline">
                        {r.supplierName ?? r.payeeName ?? "（請求元が未確定）"}
                      </Link>
                    </span>
                    <Badge tone={STATUS_TONES[r.status]}>{PAYABLE_STATUSES[r.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">読み取りで分かること</h2>
            <p>
              AIが写真から <strong>請求元・請求日・支払期限・金額・明細</strong> を読み取り、検収済みの納品書と突き合わせます。読み取った内容は、次の画面で写真と見比べて直せます。
            </p>
            <p className="flex justify-between border-t border-line pt-2">
              <span>AIの残り（今日）</span>
              <strong className="tabular-nums">
                {usage.state === "stopped" ? "使えません" : `あと ${formatQuantity(usage.remaining)}回 / ${formatQuantity(usage.dailyLimit)}回`}
              </strong>
            </p>
            <p className="text-xs text-ink-muted">AIが使えないときは、［AIを使わずに手で入力する］で登録できます。</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
