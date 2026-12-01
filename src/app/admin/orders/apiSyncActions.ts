"use server";

// G01 の「今すぐ取り込む」(B-01 03 EV-10)。機能キー orders(社長・店舗)。
// CROSS MALL の API で注文・在庫を取り込み(EV-09 と同じ処理)、応答を返した後に B-02 の備考の確認・タスク・引当を動かす
// (受注CSV・在庫CSVの登録の後と同じ)。時間の上限は G01(page.tsx)の maxDuration。
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAccess } from "@/utils/auth";
import { CROSSMALL_API_RULES, isCrossmallApiConfigured, runCrossmallApiSync, type CrossmallSyncResult } from "@/utils/crossmallApiSync";
import { syncExceptionTask } from "@/utils/orderExceptions";
import { NOTE_AI_CALLS_AFTER_IMPORT, checkOrderNotesWithAi } from "@/utils/orderNoteAi";
import { allocateAndSyncTask } from "@/utils/shipments";

const NEXT = "/admin/orders";

export async function syncCrossmallNow(): Promise<void> {
  // 手順1
  await requireAccess("orders", NEXT);
  // 手順2 CH-15 未接続なら何もしない
  if (!isCrossmallApiConfigured()) redirect(`${NEXT}?api_sync=not_configured`);

  // 手順3〜6(EV-09 と同じ)
  let result: CrossmallSyncResult;
  try {
    result = await runCrossmallApiSync(CROSSMALL_API_RULES.manualBudgetMs);
  } catch (e) {
    console.error("CROSS MALL から取り込めませんでした:", e instanceof Error ? e.message : e);
    redirect(`${NEXT}?api_sync=failed`);
  }
  if (!result.configured) redirect(`${NEXT}?api_sync=not_configured`);

  // 手順7: 応答を返した後に、AIで備考を調べ(1回まで)、例外注文のタスクを出し直し、在庫を引き当てる(B-02 01 9章・10章)
  const { orders, stock } = result;
  if (orders.status === "succeeded" || stock.status === "succeeded") {
    after(async () => {
      try {
        await checkOrderNotesWithAi(NOTE_AI_CALLS_AFTER_IMPORT);
      } catch (e) {
        console.error("備考をAIで調べられませんでした:", e instanceof Error ? e.message : e);
      }
      await syncExceptionTask();
      await allocateAndSyncTask();
    });
  }

  // 手順8: G01 に結果(?api_sync=注文の結果,在庫の結果。結果は done:新規:更新:続きあり / busy / failed)
  const code = (r: typeof orders) =>
    r.status === "succeeded" ? `done:${r.added}:${r.updated}:${r.complete ? 0 : 1}` : r.status === "busy" ? "busy" : "failed";
  revalidatePath(NEXT);
  revalidatePath("/admin/inventory");
  redirect(`${NEXT}?api_sync=${encodeURIComponent(`${code(orders)},${code(stock)}`)}`);
}
