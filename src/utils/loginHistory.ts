// ログインの記録(login_history)の読み書き(CMN-01 01 の 6.1、03 の 0.5・EV-13。2026-12-22 追加)。
// ログインを試すたびに、いつ・どのログインIDで・成功か失敗か・アクセス元のIPアドレス・端末を残す。パスワードは残さない。
import { headers } from "next/headers";
import { query } from "@/utils/db";

// 【仮】残す期間と、画面に出す件数(00_仮決め一覧 CMN01-仮-20・21)
export const LOGIN_HISTORY_RULES = {
  keepDays: 365,
  listLimit: 300,
} as const;

export const LOGIN_RESULTS = {
  success: "成功",
  reset: "再設定して成功",
  wrong_password: "パスワード違い",
  locked: "ロック中",
  unknown_id: "IDが無い",
  unavailable: "使えないアカウント",
} as const;
export type LoginResult = keyof typeof LOGIN_RESULTS;

export const isLoginSuccess = (result: LoginResult): boolean => result === "success" || result === "reset";

// 要求のヘッダーからアクセス元のIPアドレスを取る(Vercel が付ける x-forwarded-for の先頭。無ければ x-real-ip)
const clientIp = (h: Headers): string | null => {
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (forwarded || h.get("x-real-ip")?.trim() || null)?.slice(0, 100) ?? null;
};

// 0.5 ログインの記録を残す。失敗しても例外を投げない(ログインそのものは止めない)
export const recordLogin = async (result: LoginResult, loginId: string, employeeId: string | null): Promise<void> => {
  try {
    const h = await headers();
    const ip = clientIp(h);
    const userAgent = h.get("user-agent")?.slice(0, 400) || null;
    await query(
      (sql) => sql`
        insert into login_history (employee_id, login_id, result, ip, user_agent)
        values (${employeeId}, ${loginId.slice(0, 50)}, ${result}, ${ip}, ${userAgent})`
    );
    // 【仮】1年より古い行を消す(CMN01-仮-20)
    await query(
      (sql) => sql`delete from login_history where created_at < now() - make_interval(days => ${LOGIN_HISTORY_RULES.keepDays})`
    );
  } catch (e) {
    console.error("ログインの記録を残せませんでした:", e instanceof Error ? e.message : e);
  }
};

export type LoginHistoryRow = {
  id: string;
  createdAt: Date;
  loginId: string;
  employeeName: string | null;
  result: LoginResult;
  ip: string | null;
  userAgent: string | null;
};

// EV-13 新しい順に読む。failedOnly なら失敗だけ
export const listLoginHistory = async (failedOnly: boolean): Promise<LoginHistoryRow[]> => {
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        created_at: Date;
        login_id: string;
        last_name: string | null;
        first_name: string | null;
        result: LoginResult;
        ip: string | null;
        user_agent: string | null;
      }[]
    >`
      select h.id, h.created_at, h.login_id, e.last_name, e.first_name, h.result, h.ip, h.user_agent
      from login_history h
      left join employees e on e.id = h.employee_id
      ${failedOnly ? sql`where h.result not in ('success', 'reset')` : sql``}
      order by h.created_at desc
      limit ${LOGIN_HISTORY_RULES.listLimit}`
  );
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    loginId: r.login_id,
    employeeName: r.last_name ? `${r.last_name} ${r.first_name ?? ""}`.trim() : null,
    result: r.result,
    ip: r.ip,
    userAgent: r.user_agent,
  }));
};

// 端末の情報(user-agent)を「OS・ブラウザ」におおまかにまとめる(G08)。分からなければ「その他」
export const summarizeUserAgent = (ua: string | null): string => {
  if (!ua) return "その他";
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iPhone"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "Mac"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Line\//.test(ua)
      ? "LINE"
      : /CriOS|Chrome\//.test(ua)
        ? "Chrome"
        : /FxiOS|Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  if (!os && !browser) return "その他";
  return [os ?? "その他", browser ?? "その他"].join("・");
};
