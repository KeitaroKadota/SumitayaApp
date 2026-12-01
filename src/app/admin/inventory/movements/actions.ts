"use server";

// G02 増減の履歴の「取消」(B-03 03 EV-07、04 CH-07・CH-08)
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/utils/auth";
import { MOVEMENT_ADMIN_URL, MOVEMENT_NEW_URL, cancelMovementFromScreen } from "@/utils/inventoryMovements";
import { formText } from "@/utils/textNormalize";

export type CancelState = { error: string | null; done: boolean };

export async function cancelMovementAction(id: string, _prev: CancelState, formData: FormData): Promise<CancelState> {
  const me = await requireAccess("inventory", MOVEMENT_ADMIN_URL);
  const r = await cancelMovementFromScreen(id, formText(formData, "cancel_reason"), me.id);
  if (!r.ok) return { error: r.error, done: false };
  revalidatePath(MOVEMENT_ADMIN_URL);
  revalidatePath(MOVEMENT_NEW_URL);
  revalidatePath("/admin/inventory");
  revalidatePath("/admin/production");
  revalidatePath("/admin/inquiries/returns");
  return { error: null, done: true };
}
