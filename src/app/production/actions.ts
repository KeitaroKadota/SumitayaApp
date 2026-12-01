"use server";

// G03 製造指示(工場)の「できた」(A-04 03 EV-05、04 CH-03)。
// 定番品は「在庫に入れる数」を B-03 の完成品の受け入れとして記録し、理論在庫に足す(B-03 03 EV-08)
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { MOVEMENT_ADMIN_URL } from "@/utils/inventoryMovements";
import { PRODUCTION_ADMIN_URL, PRODUCTION_FACTORY_URL, completeProductionOrder, parseReceivedQty } from "@/utils/productionOrders";
import { formText } from "@/utils/textNormalize";

export async function markDoneAction(id: string, formData: FormData): Promise<void> {
  const me = await requireAccess("production", PRODUCTION_FACTORY_URL);
  const received = parseReceivedQty(formText(formData, "received_qty"));
  let param: string;
  if (received === null) {
    param = "error=quantity";
  } else {
    try {
      const r = await completeProductionOrder(id, me.id, received);
      param = r.ok ? `done=1&received=${received}` : r.reason === "quantity" || r.reason === "movement" ? `error=${r.reason}` : "error=status";
    } catch (e) {
      console.error("製造指示を完成にできませんでした:", e instanceof Error ? e.message : e);
      param = "error=failed";
    }
  }
  revalidatePath(PRODUCTION_FACTORY_URL);
  revalidatePath(PRODUCTION_ADMIN_URL);
  revalidatePath(MOVEMENT_ADMIN_URL);
  revalidatePath("/");
  redirect(`${PRODUCTION_FACTORY_URL}?${param}`);
}
