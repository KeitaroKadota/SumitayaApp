"use server";

// 見込み顧客の操作(D-05 03 EV-04 詳細の保存・EV-05 フォローの記録を足す・EV-06 取り込み直す)。機能キー inquiries(社長・店舗)。
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { todayJST } from "@/utils/jst";
import { validateFollowLogInput, validateLeadInput, type LeadRaw } from "@/utils/leadRules";
import { LEADS_URL, addFollowLog, leadUrl, saveLead, syncLeads, type LeadOpResult } from "@/utils/leads";
import { formText } from "@/utils/textNormalize";

export type LeadFormState = { errors: Record<string, string>; formError: string | null; values: Record<string, string>; saved: boolean };

const SAVE_FAILED = "保存できませんでした。時間をおいてもう一度お試しください。";

const revalidateAll = (id?: string) => {
  revalidatePath(LEADS_URL);
  if (id) revalidatePath(leadUrl(id));
};

// EV-06 G01「特注の案件から取り込み直す」(タスクは出さない。タスクは毎朝の定期処理で出す)
export async function resyncLeadsAction(): Promise<void> {
  await requireAccess("inquiries", LEADS_URL);
  let param: string;
  try {
    const r = await syncLeads(todayJST());
    param = new URLSearchParams({ synced: "1", created: String(r.created), linked: String(r.linked) }).toString();
  } catch (e) {
    console.error("見込み顧客を取り込み直せませんでした:", e instanceof Error ? e.message : e);
    param = "synced=failed";
  }
  revalidateAll();
  redirect(`${LEADS_URL}?${param}`);
}

// EV-04 詳細を保存する(CH-02・CH-03)
export async function saveLeadAction(id: string, _prev: LeadFormState, formData: FormData): Promise<LeadFormState> {
  const me = await requireAccess("inquiries", leadUrl(id));
  const values: LeadRaw = {
    organization_name: formText(formData, "organization_name"),
    contact_name: formText(formData, "contact_name"),
    email: formText(formData, "email"),
    phone: formText(formData, "phone"),
    area: formText(formData, "area"),
    status: formText(formData, "status"),
    next_follow_on: formText(formData, "next_follow_on"),
    memo: formText(formData, "memo"),
  };
  const v = validateLeadInput(values);
  if (!v.ok) return { errors: v.errors, formError: "入力を確かめてください。", values, saved: false };
  let r: LeadOpResult;
  try {
    r = await saveLead(id, v.value, me.id);
  } catch (e) {
    console.error("見込み顧客を保存できませんでした:", e instanceof Error ? e.message : e);
    return { errors: {}, formError: SAVE_FAILED, values, saved: false };
  }
  if (!r.ok) {
    if (r.reason === "duplicate") {
      const msg = "同じ団体名の見込み顧客がすでにあります。";
      return { errors: { organization_name: msg }, formError: msg, values, saved: false };
    }
    redirect(LEADS_URL);
  }
  revalidateAll(id);
  // 見込み度・タスクの表示を新しくするため、詳細を開き直す
  redirect(`${leadUrl(id)}?saved=1`);
}

// EV-05 フォローの記録を足す(CH-04)
export async function addFollowLogAction(id: string, _prev: LeadFormState, formData: FormData): Promise<LeadFormState> {
  const me = await requireAccess("inquiries", leadUrl(id));
  const values = {
    followed_on: formText(formData, "followed_on"),
    note: formText(formData, "note"),
    next_follow_on: formText(formData, "next_follow_on"),
  };
  const v = validateFollowLogInput(values, todayJST());
  if (!v.ok) return { errors: v.errors, formError: "入力を確かめてください。", values, saved: false };
  let r: LeadOpResult;
  try {
    r = await addFollowLog(id, v.value, me.id);
  } catch (e) {
    console.error("フォローの記録を足せませんでした:", e instanceof Error ? e.message : e);
    return { errors: {}, formError: SAVE_FAILED, values, saved: false };
  }
  if (!r.ok) redirect(LEADS_URL);
  revalidateAll(id);
  redirect(`${leadUrl(id)}?followed=1`);
}
