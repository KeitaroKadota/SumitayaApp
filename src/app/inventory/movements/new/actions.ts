"use server";

// G01 在庫の増減の登録(B-03 03 EV-04、04 CH-01〜CH-09)
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/utils/auth";
import { formatQuantity } from "@/utils/format";
import {
  MOVEMENT_ADMIN_URL,
  MOVEMENT_NEW_URL,
  MOVEMENT_RULES,
  registerManualMovement,
  registerReturnArrival,
} from "@/utils/inventoryMovements";
import { formText } from "@/utils/textNormalize";

export type MovementFormState = { error: string | null; message: string | null; values: Record<string, string> };

// 画面の種類 → 記録の種類と向き
const KINDS = {
  production: { type: "production_receipt", direction: 1, label: "完成品の受け入れ" },
  return_ok: { type: "return_receipt", direction: 1, label: "返品の入荷" },
  return_ng: { type: "return_damaged", direction: 0, label: "返品（戻せない）" },
  adjust_plus: { type: "manual_adjust", direction: 1, label: "調整で増やす" },
  adjust_minus: { type: "manual_adjust", direction: -1, label: "調整で減らす" },
} as const;
type Kind = keyof typeof KINDS;
const isKind = (v: string): v is Kind => Object.hasOwn(KINDS, v);

// CH-03 画面では正の数だけ(1〜9,999)
const parseQty = (raw: string): number | null => {
  const n = Number(raw);
  return /^\d+$/.test(raw) && n >= 1 && n <= MOVEMENT_RULES.quantityMax ? n : null;
};
const QTY_ERROR = `数は1〜${MOVEMENT_RULES.quantityMax.toLocaleString()}の整数で入力してください。`;

const signed = (n: number, direction: number) => (direction === 0 ? `${formatQuantity(n)}（在庫は増えません）` : `${direction > 0 ? "＋" : "−"}${formatQuantity(n)}`);
const NOT_APPLIED = "在庫の取り込みがまだの商品のため、アプリの在庫の数は変わりません。";

const revalidate = () => {
  revalidatePath(MOVEMENT_NEW_URL);
  revalidatePath(MOVEMENT_ADMIN_URL);
  revalidatePath("/admin/inventory");
};

// 商品を選んで登録する(製造指示の無い完成品の受け入れ・返品依頼の無い返品・手での調整)
export async function registerManualAction(
  productId: string,
  productName: string,
  _prev: MovementFormState,
  formData: FormData
): Promise<MovementFormState> {
  const me = await requireAccess("inventory", MOVEMENT_NEW_URL);
  const values = {
    kind: formText(formData, "kind"),
    quantity: formText(formData, "quantity"),
    occurred_on: formText(formData, "occurred_on"),
    reason: formText(formData, "reason"),
  };
  if (!isKind(values.kind)) return { error: "種類を選んでください。", message: null, values };
  const qty = parseQty(values.quantity);
  if (qty === null) return { error: QTY_ERROR, message: null, values };
  const k = KINDS[values.kind];
  const r = await registerManualMovement({
    productId,
    type: k.type,
    quantity: qty,
    direction: k.direction === -1 ? -1 : 1,
    occurredOn: values.occurred_on,
    reason: values.reason || null,
    by: me.id,
  });
  if (!r.ok) return { error: r.error, message: null, values };
  revalidate();
  return {
    error: null,
    message: `登録しました：${productName} ${k.label} ${signed(qty, k.direction)}${r.applied || k.direction === 0 ? "" : `。${NOT_APPLIED}`}`,
    values: { kind: values.kind, quantity: "", occurred_on: values.occurred_on, reason: "" },
  };
}

// 返品依頼の明細から返品の入荷を登録する
export async function registerReturnAction(
  itemId: string,
  productName: string,
  _prev: MovementFormState,
  formData: FormData
): Promise<MovementFormState> {
  const me = await requireAccess("inventory", MOVEMENT_NEW_URL);
  const values = {
    quantity: formText(formData, "quantity"),
    resellable: formText(formData, "resellable"),
    occurred_on: formText(formData, "occurred_on"),
    reason: formText(formData, "reason"),
  };
  const qty = parseQty(values.quantity);
  if (qty === null) return { error: QTY_ERROR, message: null, values };
  if (values.resellable !== "yes" && values.resellable !== "no") return { error: "売り物に戻せるかを選んでください。", message: null, values };
  const resellable = values.resellable === "yes";
  const r = await registerReturnArrival({ itemId, quantity: qty, resellable, occurredOn: values.occurred_on, reason: values.reason || null, by: me.id });
  if (!r.ok) return { error: r.error, message: null, values };
  revalidate();
  revalidatePath("/admin/inquiries/returns");
  return {
    error: null,
    message: `登録しました：${productName} ${resellable ? "返品の入荷" : "返品（戻せない）"} ${signed(qty, resellable ? 1 : 0)}${
      !resellable || r.applied ? "" : `。${NOT_APPLIED}`
    }`,
    values: { quantity: "", resellable: "yes", occurred_on: values.occurred_on, reason: "" },
  };
}
