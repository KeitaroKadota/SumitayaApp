"use server";

import { redirect } from "next/navigation";
import { verifyPassword } from "@/utils/password";
import { createSession } from "@/utils/session";
import { safeNextPath } from "@/utils/loginNext";
import { normalizeLoginId } from "@/utils/accountRules";
import { findAccountByLoginId, recordLoginFailure, recordLoginSuccess } from "@/utils/employeeAccount";
import { recordLogin } from "@/utils/loginHistory";

// EV-02 「ログインする」。失敗の理由は画面に出さず、どれも同じ ?error=1 で戻す(CH-03)
// 手順3〜7 の結果は、ログインの記録(login_history)に残す(03 の 0.5。2026-12-22)
export async function login(formData: FormData) {
  const loginId = normalizeLoginId(String(formData.get("login_id") ?? ""));
  const password = String(formData.get("password") ?? "");
  // CH-09 戻り先はアプリ内のパスだけ(失敗してログイン画面に戻るときも引き継ぐ)
  const next = safeNextPath(String(formData.get("next") ?? ""));
  const errorUrl = next ? `/login?error=1&next=${encodeURIComponent(next)}` : "/login?error=1";

  // CH-01 入力がある(入力が無いときは記録しない)
  if (!loginId || !password) redirect(errorUrl);

  const account = await findAccountByLoginId(loginId);
  if (!account) {
    await recordLogin("unknown_id", loginId, null);
    redirect(errorUrl);
  }
  // CH-10 在籍中、パスワードが発行済みか
  if (!account.isActive || !account.passwordHash) {
    await recordLogin("unavailable", loginId, account.id);
    redirect(errorUrl);
  }

  const now = new Date();
  // CH-02 ロック中でない
  if (account.lockedUntil && account.lockedUntil > now) {
    await recordLogin("locked", loginId, account.id);
    redirect(errorUrl);
  }

  if (!(await verifyPassword(password, account.passwordHash))) {
    await recordLoginFailure(account.id, now);
    await recordLogin("wrong_password", loginId, account.id);
    redirect(errorUrl);
  }

  await recordLoginSuccess(account.id, now);
  await recordLogin("success", loginId, account.id);
  await createSession(account.id);
  // 初期パスワードのままなら、戻り先より変更を先にする(変更後はホームへ)
  redirect(account.mustChangePassword ? "/change-password?forced=1" : (next ?? "/"));
}
