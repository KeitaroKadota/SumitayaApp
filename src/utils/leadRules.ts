// D-05 見込み顧客の決まった値と計算(01 4.1 見込み度・4.2 フォローの時期、04 CH-01〜CH-04)。
// DBを読まない計算だけのファイルなので、画面の部品からも使える。
// 見込み度・フォロー日は決まりで計算する(AIは使わない)。この計算が計画書の「エージェントの判断」にあたる。
import { isValidDateStr, isValidEmail, toHalfWidth } from "@/utils/textNormalize";

// ---- 定数(値は 00_仮決め一覧 D-05 で確かめる。設定画面は作らない) ----

export const LEAD_RULES = {
  // 【仮】D-05-仮-01 数量規模(最新の案件の枚数)
  qtyHigh: 30,
  qtyHighPoints: 2,
  qtyMid: 10,
  qtyMidPoints: 1,
  // 【仮】D-05-仮-01 希望納期(今日から数えた日数)
  dueNearDays: 92,
  dueNearPoints: 2,
  dueFarDays: 183,
  dueFarPoints: 1,
  // 【仮】D-05-仮-05 商圏(浜松市内)
  localPoints: 1,
  localAreaWord: "浜松",
  localPhonePrefix: "053",
  // 【仮】D-05-仮-01 見込み度の分け方
  rankA: 5,
  rankB: 3,
  // 【仮】D-05-仮-02 フォローの時期
  noReplyFollowDays: 7,
  lostFollowMonths: 12,
  wonFollowMonths: 10,
  // CH-02・CH-04
  nameMax: 100,
  contactMax: 100,
  emailMax: 254,
  phoneMax: 20,
  areaMax: 50,
  memoMax: 2000,
  noteMax: 500,
  // 一覧の1ページの件数
  pageSize: 50,
} as const;

// 【仮】D-05-仮-01 問い合わせ内容(最新の案件の状態)の点数。D-04 の状態の値(customQuote.ts)と同じ
const QUOTE_STATUS_POINTS: Record<string, { label: string; points: number }> = {
  hearing: { label: "聞き取り中", points: 1 },
  estimated: { label: "概算済み", points: 2 },
  factory_requested: { label: "工場に依頼済み", points: 2 },
  won: { label: "受注", points: 2 },
  lost: { label: "失注", points: -2 },
};

// ---- 状態・見込み度 ----

export const LEAD_STATUSES = { active: "追いかける", dormant: "来年まで休む", closed: "追いかけない" } as const;
export type LeadStatus = keyof typeof LEAD_STATUSES;
export const isLeadStatus = (v: string): v is LeadStatus => Object.hasOwn(LEAD_STATUSES, v);
export const LEAD_STATUS_TONES: Record<LeadStatus, "warning" | "neutral"> = { active: "warning", dormant: "neutral", closed: "neutral" };

export const LEAD_RANKS = ["A", "B", "C"] as const;
export type LeadRank = (typeof LEAD_RANKS)[number];
export const isLeadRank = (v: string): v is LeadRank => (LEAD_RANKS as readonly string[]).includes(v);
export const LEAD_RANK_TONES: Record<LeadRank, "success" | "warning" | "neutral"> = { A: "success", B: "warning", C: "neutral" };

// ---- 日付(YYYY-MM-DD の文字列のまま計算する) ----

const toUtc = (d: string): number => {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
};
const fromUtc = (t: number): string => new Date(t).toISOString().slice(0, 10);
const DAY_MS = 24 * 60 * 60 * 1000;

export const daysBetween = (from: string, to: string): number => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
export const plusDays = (d: string, n: number): string => fromUtc(toUtc(d) + n * DAY_MS);
// d の月から months か月後の月の1日
export const firstOfMonthAfter = (d: string, months: number): string => {
  const [y, m] = d.split("-").map(Number);
  return fromUtc(Date.UTC(y, m - 1 + months, 1));
};

// ---- CH-01 同じ団体の見分け方(【仮】D-05-仮-03) ----

// 全角・半角をそろえ、空白を除き、小文字にし、末尾の「様」「御中」「殿」を除く
export const normalizeOrgName = (name: string): string =>
  toHalfWidth(name)
    .replace(/\s+/g, "")
    .toLowerCase()
    .replace(/(様|御中|殿)+$/u, "");

export const leadMatchKey = (organizationName: string | null, email: string | null): string | null => {
  const org = organizationName ? normalizeOrgName(organizationName) : "";
  if (org) return `org:${org}`.slice(0, 300);
  const mail = email?.trim().toLowerCase() ?? "";
  return mail ? `mail:${mail}`.slice(0, 300) : null;
};

// ---- 4.1 見込み度 ----

export type ScoreItem = { label: string; points: number };
export type LeadScore = { score: number; rank: LeadRank; detail: ScoreItem[] };

export type ScoreInput = {
  // 最新の案件(取消でないもの)。無ければ null
  quote: { status: string; quantity: number | null; desiredDate: string | null } | null;
  area: string | null;
  phone: string | null;
};

export const isLocalLead = (area: string | null, phone: string | null): boolean => {
  const a = area?.trim() ?? "";
  if (a) return toHalfWidth(a).includes(LEAD_RULES.localAreaWord);
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.startsWith(LEAD_RULES.localPhonePrefix);
};

export const rankOf = (score: number): LeadRank => (score >= LEAD_RULES.rankA ? "A" : score >= LEAD_RULES.rankB ? "B" : "C");

export const scoreLead = (input: ScoreInput, today: string): LeadScore => {
  const r = LEAD_RULES;
  const detail: ScoreItem[] = [];
  const q = input.quote;
  if (q) {
    const qty = q.quantity ?? 0;
    if (qty >= r.qtyHigh) detail.push({ label: `枚数 ${r.qtyHigh}枚以上`, points: r.qtyHighPoints });
    else if (qty >= r.qtyMid) detail.push({ label: `枚数 ${r.qtyMid}〜${r.qtyHigh - 1}枚`, points: r.qtyMidPoints });
    if (q.desiredDate && isValidDateStr(q.desiredDate)) {
      const days = daysBetween(today, q.desiredDate);
      if (days >= 0 && days <= r.dueNearDays) detail.push({ label: `希望納期 ${r.dueNearDays}日以内`, points: r.dueNearPoints });
      else if (days >= 0 && days <= r.dueFarDays) detail.push({ label: `希望納期 ${r.dueFarDays}日以内`, points: r.dueFarPoints });
    }
  }
  if (isLocalLead(input.area, input.phone)) detail.push({ label: "浜松市内", points: r.localPoints });
  if (q && QUOTE_STATUS_POINTS[q.status]) {
    const s = QUOTE_STATUS_POINTS[q.status];
    detail.push({ label: `案件の状態 ${s.label}`, points: s.points });
  }
  const score = detail.reduce((sum, d) => sum + d.points, 0);
  return { score, rank: rankOf(score), detail };
};

// ---- 4.2 フォローの時期 ----

export type FollowInput = {
  quoteId: string;
  quoteStatus: string;
  // 案件を作った日(日本時間)
  quoteCreatedOn: string;
  // 最後に送信済みにした聞き返し・概算の返信(無ければ null)
  lastSentReplyId: string | null;
  lastSentOn: string | null;
  // 送った後に、お客様から続きのメッセージが届いたか
  answeredAfterSent: boolean;
};

export type FollowPlan = { basis: string; nextFollowOn: string | null; status: "active" | "dormant" };

// 【仮】D-05-仮-02・06・08。basis(フォローの元)が前回と違うときだけ、呼ぶ側で次のフォロー日・状態を入れ直す
export const followPlan = (f: FollowInput): FollowPlan => {
  const r = LEAD_RULES;
  if (f.quoteStatus === "won") {
    return { basis: `${f.quoteId}:won`, nextFollowOn: firstOfMonthAfter(f.quoteCreatedOn, r.wonFollowMonths), status: "dormant" };
  }
  if (f.quoteStatus === "lost") {
    return { basis: `${f.quoteId}:lost`, nextFollowOn: firstOfMonthAfter(f.quoteCreatedOn, r.lostFollowMonths), status: "dormant" };
  }
  // 聞き取り中・概算済み・工場に依頼済み
  if (f.lastSentReplyId && f.lastSentOn && !f.answeredAfterSent) {
    return {
      basis: `${f.quoteId}:open:${f.lastSentReplyId}`,
      nextFollowOn: plusDays(f.lastSentOn, r.noReplyFollowDays),
      status: "active",
    };
  }
  return {
    basis: `${f.quoteId}:open:${f.lastSentReplyId ?? "-"}:${f.answeredAfterSent ? "answered" : "unsent"}`,
    nextFollowOn: null,
    status: "active",
  };
};

// ---- CH-02 詳細の入力 ----

export type LeadInput = {
  organizationName: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  area: string | null;
  status: LeadStatus;
  nextFollowOn: string | null;
  memo: string | null;
};

export type LeadRaw = Record<"organization_name" | "contact_name" | "email" | "phone" | "area" | "status" | "next_follow_on" | "memo", string>;

export const validateLeadInput = (raw: LeadRaw): { ok: true; value: LeadInput } | { ok: false; errors: Record<string, string> } => {
  const r = LEAD_RULES;
  const errors: Record<string, string> = {};
  const name = raw.organization_name;
  if (!name) errors.organization_name = "団体名を入力してください。";
  else if (name.length > r.nameMax) errors.organization_name = `団体名は${r.nameMax}文字以内で入力してください。`;
  if (raw.contact_name.length > r.contactMax) errors.contact_name = `ご担当は${r.contactMax}文字以内で入力してください。`;
  const email = raw.email.toLowerCase();
  if (email && !isValidEmail(email)) errors.email = "メールアドレスの形を確かめてください（例: yamada@example.com）。";
  const phone = toHalfWidth(raw.phone).replace(/[‐－ー−]/g, "-");
  if (phone && (!/^[\d\- ]+$/.test(phone) || phone.length > r.phoneMax))
    errors.phone = `電話は数字・ハイフン・空白の${r.phoneMax}文字以内で入力してください。`;
  if (raw.area.length > r.areaMax) errors.area = `地域は${r.areaMax}文字以内で入力してください。`;
  if (!isLeadStatus(raw.status)) errors.status = "状態を選んでください。";
  if (raw.next_follow_on && !isValidDateStr(raw.next_follow_on)) errors.next_follow_on = "次のフォロー日を正しい日付で入力してください。";
  if (raw.memo.length > r.memoMax) errors.memo = `メモは${r.memoMax.toLocaleString()}文字以内で入力してください。`;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      organizationName: name,
      contactName: raw.contact_name || null,
      email: email || null,
      phone: phone || null,
      area: raw.area || null,
      status: raw.status as LeadStatus,
      nextFollowOn: raw.next_follow_on || null,
      memo: raw.memo || null,
    },
  };
};

// ---- CH-04 フォローの記録の入力 ----

export type FollowLogInput = { followedOn: string; note: string; nextFollowOn: string | null };

export const validateFollowLogInput = (
  raw: Record<"followed_on" | "note" | "next_follow_on", string>,
  today: string
): { ok: true; value: FollowLogInput } | { ok: false; errors: Record<string, string> } => {
  const errors: Record<string, string> = {};
  if (!raw.followed_on || !isValidDateStr(raw.followed_on)) errors.followed_on = "連絡した日を正しい日付で入力してください。";
  else if (raw.followed_on > today) errors.followed_on = "連絡した日は今日以前の日付にしてください。";
  if (!raw.note) errors.note = "内容を入力してください。";
  else if (raw.note.length > LEAD_RULES.noteMax) errors.note = `内容は${LEAD_RULES.noteMax}文字以内で入力してください。`;
  if (raw.next_follow_on) {
    if (!isValidDateStr(raw.next_follow_on)) errors.next_follow_on = "次のフォロー日を正しい日付で入力してください。";
    else if (raw.next_follow_on <= today) errors.next_follow_on = "次のフォロー日は明日以後の日付にしてください。";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { followedOn: raw.followed_on, note: raw.note, nextFollowOn: raw.next_follow_on || null } };
};
