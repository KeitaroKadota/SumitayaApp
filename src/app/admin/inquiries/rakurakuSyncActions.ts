"use server";

// G01 の「今すぐ取り込む」(D-01 03 EV-17)。機能キー inquiries(社長・店舗)。
// 楽楽自動応対の API で新しいメールを取り込み(EV-16)、応答を返した後に AI で種類を見分ける。
// 時間の上限は G01(page.tsx)の maxDuration。
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAccess } from "@/utils/auth";
import { rakurakuErrorIndex } from "@/utils/rakurakuApi";
import { RAKURAKU_SYNC_RULES, classifyNewInquiries, isRakurakuApiConfigured, runRakurakuMailSync } from "@/utils/rakurakuSync";

const LIST_URL = "/admin/inquiries";

export async function syncRakurakuNow(): Promise<void> {
  // 手順1
  await requireAccess("inquiries", LIST_URL);
  // 手順2 CH-14
  if (!isRakurakuApiConfigured()) redirect(`${LIST_URL}?rr_sync=not_configured`);

  // 手順3(EV-16。例外は投げない)
  const r = await runRakurakuMailSync(RAKURAKU_SYNC_RULES.manualBudgetMs);
  if (r.status === "not_configured") redirect(`${LIST_URL}?rr_sync=not_configured`);

  // 手順4: 応答を返した後に AI で見分ける
  const ids = r.newIds;
  if (ids.length > 0) {
    after(async () => {
      await classifyNewInquiries(ids, RAKURAKU_SYNC_RULES.manualClassifyMax);
    });
  }

  // 手順5: G01 に結果(?rr_sync=done:取り込み:読んだ:対象外:続きあり、または failed:取り込み:エラーの番号)
  revalidatePath(LIST_URL);
  const sp = new URLSearchParams();
  if (r.status === "succeeded") {
    sp.set("rr_sync", `done:${r.added}:${r.read}:${r.excluded}:${r.more ? 1 : 0}`);
  } else {
    sp.set("rr_sync", `failed:${r.added}:${rakurakuErrorIndex(r.error)}`);
  }
  redirect(`${LIST_URL}?${sp}`);
}
