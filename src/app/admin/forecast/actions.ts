"use server";

// G01 予測と発注の提案の操作(A-03 EV-02「予測を計算する」・EV-03「選んだ商品で発注の下書きを作る」・EV-17「AIで見直す」)
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { runForecastAiReview } from "@/utils/forecastAiReview";
import { syncForecastTasks } from "@/utils/forecastAuto";
import { createDraftsFromSuggestions, runForecast } from "@/utils/forecastServer";
import { todayJST } from "@/utils/jst";

export type ForecastActionState = { error: string | null; notes: string[] };

// EV-02
export async function runForecastAction(_prev: ForecastActionState, _formData: FormData): Promise<ForecastActionState> {
  void _formData;
  // 手順1
  const me = await requireAccess("sales", "/admin/forecast");
  // 手順2〜8
  const result = await runForecast(todayJST(), me.id);
  if (!result.ok) return { error: result.error, notes: [] };
  // 0.5 発注の提案・工場で作る候補のタスクを出し直す(A-03 01 12.2。失敗しても計算の結果は残す)
  await syncForecastTasks();
  // 手順9 G01 を開き直す
  revalidatePath("/admin/forecast");
  redirect(
    `/admin/forecast?calculated=${result.products}&need=${result.needOrder}&production=${result.production}&failed=${result.failed}`
  );
}

// EV-17 「AIで見直す」(A-03 01 13章。2026-12-14)。数量は変えず、提案ごとに AI の判断と理由を付ける
export async function runAiReviewAction(_prev: ForecastActionState, _formData: FormData): Promise<ForecastActionState> {
  void _formData;
  // 手順1(画面と同じ権限)
  const me = await requireAccess("sales", "/admin/forecast");
  // 手順2〜9(使えないとき・1品も判断が入らなかったときは理由を出す。計算の提案はそのまま使える)
  let result: Awaited<ReturnType<typeof runForecastAiReview>>;
  try {
    result = await runForecastAiReview(todayJST(), me.id);
  } catch (e) {
    console.error("AIで見直せませんでした:", e instanceof Error ? e.message : e);
    return { error: "AIで見直せませんでした。計算の提案のまま、内容を確かめてください。", notes: [] };
  }
  if (!result.ok) return { error: result.message, notes: [] };
  // 手順10 G01 を開き直す
  revalidatePath("/admin/forecast");
  redirect(`/admin/forecast?reviewed=${result.judged}${result.summary.stopped ? "&reviewStopped=1" : ""}`);
}

// EV-03
export async function createDraftsAction(_prev: ForecastActionState, formData: FormData): Promise<ForecastActionState> {
  // 手順1
  const me = await requireAccess("sales", "/admin/forecast");
  const ids = formData.getAll("sid").filter((v): v is string => typeof v === "string");
  // 手順2〜7
  let result: Awaited<ReturnType<typeof createDraftsFromSuggestions>>;
  try {
    result = await createDraftsFromSuggestions(ids, me.id);
  } catch (e) {
    console.error("発注の下書きを作れませんでした:", e instanceof Error ? e.message : e);
    return { error: "発注の下書きを作れませんでした。何も保存していません。もう一度お試しください。", notes: [] };
  }
  if (!result.ok) return { error: result.error, notes: result.skipped };
  revalidatePath("/admin/forecast");
  revalidatePath("/admin/purchase-orders");
  // 手順8 下書きが1つなら G06、複数なら G05(下書きで絞った一覧)
  if (result.purchaseOrderIds.length === 1) redirect(`/admin/purchase-orders/${result.purchaseOrderIds[0]}?created=1`);
  redirect(`/admin/purchase-orders?status=draft&created=${result.purchaseOrderIds.length}`);
}
