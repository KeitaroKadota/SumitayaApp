"use server";

// G01 循環棚卸の「今週の対象を選ぶ」(B-04 03 EV-01。定期実行が動かなかったときの予備。曜日に関係なく押せる)
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { todayJST } from "@/utils/jst";
import { STOCKTAKE_ADMIN_URL, STOCKTAKE_COUNT_URL, runStocktakeSelection } from "@/utils/stocktake";

export async function selectStocktakeAction(): Promise<void> {
  const me = await requireAccess("inventory", STOCKTAKE_ADMIN_URL);
  let param: string;
  try {
    const result = await runStocktakeSelection(todayJST(), me.id);
    param = result.ok ? `selected=${result.selected}` : `selected=${result.reason}`;
  } catch (e) {
    console.error("棚卸の対象を選べませんでした:", e instanceof Error ? e.message : e);
    param = "selected=failed";
  }
  revalidatePath(STOCKTAKE_ADMIN_URL);
  revalidatePath(STOCKTAKE_COUNT_URL);
  redirect(`${STOCKTAKE_ADMIN_URL}?${param}`);
}
