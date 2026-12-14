"use server";

// G02「切替日を保存する」(A-01 03 EV-10、04 CH-17・CH-18)。機能キー sales(社長だけ)。
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { transaction } from "@/utils/db";
import { todayJST } from "@/utils/jst";
import { isValidDateStr } from "@/utils/textNormalize";
import { saveCrossmallCutoverDate } from "@/utils/appSettings";
import { rebuildSalesForCutover } from "@/utils/salesOrders";

const PAGE_URL = "/admin/sales/import";

// 結果は ?cutover=done:切替日:日数:積み上げなかった組 / error:番号(cutoverMessages.ts の CUTOVER_ERRORS の番号) で G02 に返す

export async function saveCutoverDate(formData: FormData): Promise<void> {
  // 手順1
  const me = await requireAccess("sales", PAGE_URL);

  // 手順2 CH-17
  const date = String(formData.get("cutover_date") ?? "").trim();
  const errorIndex = !date
    ? 0
    : !isValidDateStr(date)
      ? 1
      : date > todayJST()
        ? 2
        : -1;
  if (errorIndex >= 0) redirect(`${PAGE_URL}?cutover=error:${errorIndex}`);

  // 手順3・4: 設定の書き換えと売上の作り直しを1つのトランザクションで
  let result: { days: number; skipped: number };
  try {
    result = await transaction(
      async (tx) => {
        await saveCrossmallCutoverDate(tx, date, me.id);
        return rebuildSalesForCutover(tx, date);
      },
      { timeoutMs: 55_000 },
    );
  } catch (e) {
    console.error(
      "切替日を保存できませんでした:",
      e instanceof Error ? e.message : e,
    );
    redirect(`${PAGE_URL}?cutover=error:3`);
  }

  // 手順5
  revalidatePath("/admin/sales");
  redirect(`${PAGE_URL}?cutover=done:${date}:${result.days}:${result.skipped}`);
}
