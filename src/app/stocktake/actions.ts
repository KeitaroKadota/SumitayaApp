"use server";

// G02 数える「この数で登録する」(B-04 03 EV-03、04 CH-02・CH-04・CH-06)。帳簿の数は返さない(CH-03)
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/utils/auth";
import { STOCKTAKE_ADMIN_URL, STOCKTAKE_COUNT_MAX, STOCKTAKE_COUNT_URL, STOCKTAKE_NOTE_MAX, recordStocktakeCount } from "@/utils/stocktake";
import { formText } from "@/utils/textNormalize";

// result: 一致・差あり(登録できた) / confirm: 差が大きいので確認を求める
export type CountState = { error: string | null; result: "matched" | "adjusted" | "confirm" | null; quantity: string; note: string };

export async function recordCountAction(id: string, _prev: CountState, formData: FormData): Promise<CountState> {
  const me = await requireAccess("inventory", STOCKTAKE_COUNT_URL);
  const quantity = formText(formData, "quantity");
  const note = formText(formData, "note");
  const force = formData.get("force") === "1";

  // CH-04 数えた数の範囲(0〜99,999 の整数)
  const n = Number(quantity);
  if (!/^\d+$/.test(quantity) || !Number.isInteger(n) || n < 0 || n > STOCKTAKE_COUNT_MAX)
    return { error: `数えた数は0〜${STOCKTAKE_COUNT_MAX.toLocaleString()}の整数で入力してください。`, result: null, quantity, note };
  if (note.length > STOCKTAKE_NOTE_MAX) return { error: `メモは${STOCKTAKE_NOTE_MAX}文字以内で入力してください。`, result: null, quantity, note };

  let r: Awaited<ReturnType<typeof recordStocktakeCount>>;
  try {
    r = await recordStocktakeCount(id, n, note || null, force, me.id);
  } catch (e) {
    console.error("棚卸の数を登録できませんでした:", e instanceof Error ? e.message : e);
    return { error: "登録できませんでした。時間をおいてもう一度お試しください。", result: null, quantity, note };
  }
  if (!r.ok) {
    if (r.reason === "confirm") return { error: null, result: "confirm", quantity, note };
    revalidatePath(STOCKTAKE_COUNT_URL);
    return { error: r.reason === "already" ? "すでに数えてあります。" : "対象が見つかりません。", result: null, quantity, note };
  }
  revalidatePath(STOCKTAKE_COUNT_URL);
  revalidatePath(STOCKTAKE_ADMIN_URL);
  revalidatePath("/");
  return { error: null, result: r.status, quantity: "", note: "" };
}
