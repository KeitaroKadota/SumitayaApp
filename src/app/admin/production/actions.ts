"use server";

// 製造指示の操作(A-04 03 EV-01 下書きを作る・EV-03 保存・EV-04 工場へ指示を出す・EV-05 完成にする・EV-06 取消)
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { MOVEMENT_ADMIN_URL } from "@/utils/inventoryMovements";
import { todayJST } from "@/utils/jst";
import {
  PRODUCTION_ADMIN_URL,
  PRODUCTION_FACTORY_URL,
  cancelProductionOrder,
  completeProductionOrder,
  createProductionDrafts,
  issueProductionOrder,
  parseReceivedQty,
  saveProductionDraft,
  validateProductionInput,
  type OperationResult,
} from "@/utils/productionOrders";
import { formText } from "@/utils/textNormalize";

const detail = (id: string) => `${PRODUCTION_ADMIN_URL}/${id}`;

const revalidateAll = (id?: string) => {
  revalidatePath(PRODUCTION_ADMIN_URL);
  if (id) revalidatePath(detail(id));
  revalidatePath(PRODUCTION_FACTORY_URL);
  revalidatePath("/");
};

// EV-01 G01「候補と受注した特注から下書きを作る」
export async function createDraftsAction(): Promise<void> {
  const me = await requireAccess("production", PRODUCTION_ADMIN_URL);
  let param: string;
  try {
    const r = await createProductionDrafts(todayJST(), me.id);
    param = `created=${r.suggestions + r.customQuotes}`;
  } catch (e) {
    console.error("製造指示の下書きを作れませんでした:", e instanceof Error ? e.message : e);
    param = "created=failed";
  }
  revalidateAll();
  redirect(`${PRODUCTION_ADMIN_URL}?${param}`);
}

export type DraftFormState = { errors: Record<string, string>; formError: string | null; values: Record<string, string>; saved: boolean };

// EV-03 下書きの保存(CH-02・CH-03)
export async function saveDraftAction(id: string, _prev: DraftFormState, formData: FormData): Promise<DraftFormState> {
  const me = await requireAccess("production", detail(id));
  const values = {
    item_description: formText(formData, "item_description"),
    quantity: formText(formData, "quantity"),
    due_on: formText(formData, "due_on"),
    instructions: formText(formData, "instructions"),
  };
  const v = validateProductionInput({
    itemDescription: values.item_description,
    quantity: values.quantity,
    dueOn: values.due_on,
    instructions: values.instructions,
  });
  if (!v.ok) return { errors: v.errors, formError: "入力を確かめてください。", values, saved: false };
  let r: OperationResult;
  try {
    r = await saveProductionDraft(id, v.value, me.id);
  } catch (e) {
    console.error("製造指示を保存できませんでした:", e instanceof Error ? e.message : e);
    return { errors: {}, formError: "保存できませんでした。時間をおいてもう一度お試しください。", values, saved: false };
  }
  if (!r.ok) return { errors: {}, formError: "今の状態ではこの操作はできません。", values, saved: false };
  revalidateAll(id);
  return { errors: {}, formError: null, values, saved: true };
}

// EV-04〜EV-06 の結果を G02 のメッセージにする
const finish = (id: string, r: OperationResult, okFlag: string): never => {
  revalidateAll(id);
  if (r.ok) redirect(`${detail(id)}?${okFlag}=1`);
  if (r.reason === "not_found") redirect(PRODUCTION_ADMIN_URL);
  redirect(`${detail(id)}?error=${r.reason}`);
};

const run = async (op: () => Promise<OperationResult>): Promise<OperationResult> => {
  try {
    return await op();
  } catch (e) {
    console.error("製造指示を更新できませんでした:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "status" };
  }
};

// EV-04 工場へ指示を出す
export async function issueAction(id: string): Promise<void> {
  const me = await requireAccess("production", detail(id));
  finish(id, await run(() => issueProductionOrder(id, me.id)), "issued");
}

// EV-05 完成にする(定番品は在庫に入れる数を B-03 の完成品の受け入れとして記録する)
export async function completeAction(id: string, formData: FormData): Promise<void> {
  const me = await requireAccess("production", detail(id));
  const received = parseReceivedQty(formText(formData, "received_qty"));
  const r: OperationResult = received === null ? { ok: false, reason: "quantity" } : await run(() => completeProductionOrder(id, me.id, received));
  if (r.ok) revalidatePath(MOVEMENT_ADMIN_URL);
  finish(id, r, "completed");
}

// EV-06 取消
export async function cancelAction(id: string): Promise<void> {
  const me = await requireAccess("production", detail(id));
  finish(id, await run(() => cancelProductionOrder(id, me.id)), "cancelled");
}
