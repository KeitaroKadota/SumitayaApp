"use server";

// 出荷指示の操作(B-02 03 EV-11「引き当て直す」)。機能キー orders(社長・店舗)。
// CROSS MALL の在庫・注文は変えない(このシステムの中で確保した数を持つだけ)。
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { SHIPPING_URL, runShipmentAllocation, syncShipmentTask, type AllocationResult } from "@/utils/shipments";

export async function reallocateShipments(): Promise<void> {
  await requireAccess("orders", SHIPPING_URL);
  let result: AllocationResult;
  try {
    result = await runShipmentAllocation();
  } catch (e) {
    console.error("在庫を引き当てられませんでした:", e instanceof Error ? e.message : e);
    redirect(`${SHIPPING_URL}?allocated=failed`);
  }
  await syncShipmentTask();
  revalidatePath(SHIPPING_URL);
  // ?allocated=確保した数,在庫不足の数,引当を解いた数
  redirect(`${SHIPPING_URL}?allocated=${result.allocated},${result.short},${result.released}`);
}
