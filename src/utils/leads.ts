// D-05 見込み顧客の DB の読み書き(01 4章・7章 最小限の版、03 EV-01〜EV-06、04 CH-01・CH-03)。サーバーだけで使う。
// 権限チェックはしない(呼ぶ側の画面・操作で requireAccess("inquiries") を済ませている前提。定期処理は権限を見ない)。
// 見込み顧客は D-04 の特注の案件から自動で作る(【仮】D-05-仮-04)。見込み度・フォロー日の決まりは leadRules.ts。
import { CUSTOM_QUOTE_STATUSES, isCustomQuoteStatus } from "@/utils/customQuote";
import { isUniqueViolation } from "@/utils/dbErrors";
import { query, transaction } from "@/utils/db";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import {
  LEAD_RANKS,
  LEAD_RULES,
  LEAD_STATUSES,
  followPlan,
  isLeadRank,
  isLeadStatus,
  leadMatchKey,
  scoreLead,
  type FollowLogInput,
  type LeadInput,
  type LeadRank,
  type LeadStatus,
  type ScoreItem,
} from "@/utils/leadRules";
import { completeTasksBySource, createTask, getTasksBySource } from "@/utils/tasks";
import { escapeLike } from "@/utils/textNormalize";

// cron_runs.job_name(00_共通設計 7.1 の「D-05 見込み顧客の更新とフォローのタスク」)
export const LEAD_FOLLOW_JOB = "lead_follow";
export const LEADS_URL = "/admin/inquiries/leads";
export const leadUrl = (id: string) => `${LEADS_URL}/${id}`;

const SOURCE_FEATURE = "D-05";
const TASK_TYPE = "lead_follow";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isLeadId = (value: string): boolean => UUID.test(value);

// D-04 の状態の名前(一覧・詳細・タスクの本文で使う)
export const quoteStatusLabel = (s: string | null): string => (s && isCustomQuoteStatus(s) ? CUSTOM_QUOTE_STATUSES[s] : "−");

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---- EV-01 自動の登録と計算し直し ----

export type SyncResult = { created: number; linked: number; recalculated: number };

type UnlinkedQuote = {
  id: string;
  organization_name: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
};

// 手順1〜3 つながっていない案件を見込み顧客につなぐ(quoteId があればその1件だけ)
const linkQuotes = async (quoteId: string | null): Promise<{ created: number; linked: number }> =>
  transaction(async (tx) => {
    const quotes = await tx<UnlinkedQuote[]>`
      select id, organization_name, customer_name, customer_email, customer_phone
      from custom_quotes
      where status <> 'cancelled' and lead_id is null ${quoteId ? tx`and id = ${quoteId}` : tx``}
      order by created_at`;
    let created = 0;
    for (const q of quotes) {
      const key = leadMatchKey(q.organization_name, q.customer_email);
      const name = (q.organization_name?.trim() || q.customer_name?.trim() || q.customer_email?.trim() || "（名前なし）").slice(
        0,
        LEAD_RULES.nameMax
      );
      // CH-01 同じ団体があればつなぐ。同時に作られたときは重複不可の索引で1件にする
      let leadId: string | null = null;
      if (key) {
        const [found] = await tx<{ id: string }[]>`select id from leads where match_key = ${key}`;
        leadId = found?.id ?? null;
      }
      if (!leadId) {
        const rows = await tx<{ id: string }[]>`
          insert into leads (organization_name, match_key, contact_name, email, phone)
          values (${name}, ${key}, ${q.customer_name?.slice(0, LEAD_RULES.contactMax) ?? null}, ${q.customer_email}, ${q.customer_phone})
          on conflict (match_key) where match_key is not null do nothing
          returning id`;
        if (rows.length > 0) {
          leadId = rows[0].id;
          created++;
        } else {
          const [again] = await tx<{ id: string }[]>`select id from leads where match_key = ${key}`;
          leadId = again?.id ?? null;
        }
      }
      if (!leadId) continue;
      await tx`update custom_quotes set lead_id = ${leadId} where id = ${q.id} and lead_id is null`;
      // 空の連絡先だけ、案件の値で埋める
      await tx`
        update leads set
          contact_name = coalesce(contact_name, ${q.customer_name?.slice(0, LEAD_RULES.contactMax) ?? null}),
          email = coalesce(email, ${q.customer_email}),
          phone = coalesce(phone, ${q.customer_phone})
        where id = ${leadId} and (contact_name is null or email is null or phone is null)`;
    }
    return { created, linked: quotes.length };
  });

type RecalcRow = {
  id: string;
  area: string | null;
  phone: string | null;
  status: LeadStatus;
  next_follow_on: string | null;
  follow_basis: string | null;
  score: number;
  rank: LeadRank;
  score_detail: ScoreItem[];
  quote_id: string | null;
  quote_status: string | null;
  quantity: number | null;
  desired_date: string | null;
  quote_created_on: string | null;
  reply_id: string | null;
  sent_on: string | null;
  answered: boolean;
};

// 手順4〜7 見込み度とフォロー日を計算し直す(leadIds が null なら全件)
const recalcLeads = async (leadIds: string[] | null, today: string): Promise<number> => {
  if (leadIds && leadIds.length === 0) return 0;
  const rows = await query(
    (sql) => sql<RecalcRow[]>`
      select l.id, l.area, l.phone, l.status, to_char(l.next_follow_on, 'YYYY-MM-DD') as next_follow_on, l.follow_basis,
             l.score, l.rank, l.score_detail,
             q.id as quote_id, q.status as quote_status, q.quantity, to_char(q.desired_date, 'YYYY-MM-DD') as desired_date,
             to_char(q.created_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD') as quote_created_on,
             r.id as reply_id, to_char(r.sent_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD') as sent_on,
             coalesce(r.id is not null and exists (
               select 1 from inquiries i
               where (i.id = q.inquiry_id or i.parent_inquiry_id = q.inquiry_id) and i.received_at > r.sent_at
             ), false) as answered
      from leads l
      left join lateral (
        select q.id, q.status, q.quantity, q.desired_date, q.created_at, q.inquiry_id
        from custom_quotes q
        where q.lead_id = l.id and q.status <> 'cancelled'
        order by q.created_at desc
        limit 1
      ) q on true
      left join lateral (
        select r.id, r.sent_at
        from inquiry_replies r join inquiries i on i.id = r.inquiry_id
        where (i.id = q.inquiry_id or i.parent_inquiry_id = q.inquiry_id)
          and r.kind in ('custom_ask', 'custom_estimate') and r.status = 'sent'
        order by r.sent_at desc
        limit 1
      ) r on true
      ${leadIds ? sql`where l.id = any(${leadIds}::uuid[])` : sql``}`
  );
  let changed = 0;
  for (const l of rows) {
    const s = scoreLead(
      {
        quote: l.quote_id && l.quote_status ? { status: l.quote_status, quantity: l.quantity, desiredDate: l.desired_date } : null,
        area: l.area,
        phone: l.phone,
      },
      today
    );
    let nextFollowOn = l.next_follow_on;
    let status = l.status;
    let basis = l.follow_basis;
    // 手順6 フォローの元が変わったときだけ決め直す(追いかけないは変えない。【仮】D-05-仮-08)
    if (l.quote_id && l.quote_status && l.quote_created_on && l.status !== "closed") {
      const plan = followPlan({
        quoteId: l.quote_id,
        quoteStatus: l.quote_status,
        quoteCreatedOn: l.quote_created_on,
        lastSentReplyId: l.reply_id,
        lastSentOn: l.sent_on,
        answeredAfterSent: l.answered,
      });
      if (plan.basis !== l.follow_basis) {
        nextFollowOn = plan.nextFollowOn;
        status = plan.status;
        basis = plan.basis;
      }
    }
    const followChanged = nextFollowOn !== l.next_follow_on;
    const scoreChanged = s.score !== l.score || s.rank !== l.rank || JSON.stringify(s.detail) !== JSON.stringify(l.score_detail);
    if (!followChanged && !scoreChanged && status === l.status && basis === l.follow_basis) continue;
    await query(
      (sql) => sql`
        update leads set
          score = ${s.score}, rank = ${s.rank}, score_detail = ${JSON.stringify(s.detail)}::text::jsonb,
          next_follow_on = ${nextFollowOn}, status = ${status}, follow_basis = ${basis}
        where id = ${l.id}`
    );
    changed++;
    // 手順7 フォロー日が先・空になったら、未完了のフォローのタスクを閉じる
    if (followChanged && (!nextFollowOn || nextFollowOn > today)) {
      await closeFollowTask(l.id, "done", "次のフォロー日が変わりました");
    }
  }
  return changed;
};

const closeFollowTask = async (leadId: string, status: "done" | "cancelled", note: string): Promise<void> => {
  try {
    await completeTasksBySource(SOURCE_FEATURE, leadId, { types: [TASK_TYPE], status, note });
  } catch (e) {
    console.error("見込み顧客のフォローのタスクを閉じられませんでした:", errorText(e));
  }
};

// EV-01 (b)(c) 全件
export const syncLeads = async (today: string): Promise<SyncResult> => {
  const { created, linked } = await linkQuotes(null);
  const recalculated = await recalcLeads(null, today);
  return { created, linked, recalculated };
};

// EV-01 (a) D-04 の操作の後に1件の案件で。例外を外に出さない(D-04 の操作を止めない。翌朝やり直される)
export const syncLeadForQuote = async (quoteId: string): Promise<void> => {
  try {
    if (!UUID.test(quoteId)) return;
    await linkQuotes(quoteId);
    const [q] = await query((sql) => sql<{ lead_id: string | null }[]>`select lead_id from custom_quotes where id = ${quoteId}`);
    if (q?.lead_id) await recalcLeads([q.lead_id], todayJST());
  } catch (e) {
    console.error("見込み顧客を更新できませんでした:", errorText(e));
  }
};

// ---- EV-02 毎朝の定期処理 ----

type FollowTarget = {
  id: string;
  organization_name: string;
  rank: LeadRank;
  score: number;
  status: LeadStatus;
  next_follow_on: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  quote_number: string | null;
  item_type: string | null;
  quantity: number | null;
  quote_status: string | null;
  assigned_to: string | null;
  log_on: string | null;
  log_note: string | null;
};

export const issueFollowTasks = async (today: string): Promise<number> => {
  const targets = await query(
    (sql) => sql<FollowTarget[]>`
      select l.id, l.organization_name, l.rank, l.score, l.status, to_char(l.next_follow_on, 'YYYY-MM-DD') as next_follow_on,
             l.contact_name, l.email, l.phone,
             q.quote_number, q.item_type, q.quantity, q.status as quote_status, q.assigned_to,
             to_char(g.followed_on, 'YYYY-MM-DD') as log_on, g.note as log_note
      from leads l
      left join lateral (
        select q.quote_number, q.item_type, q.quantity, q.status, q.assigned_to
        from custom_quotes q where q.lead_id = l.id and q.status <> 'cancelled'
        order by q.created_at desc limit 1
      ) q on true
      left join lateral (
        select g.followed_on, g.note from lead_follow_logs g where g.lead_id = l.id
        order by g.followed_on desc, g.created_at desc limit 1
      ) g on true
      where l.status in ('active', 'dormant') and l.next_follow_on <= ${today}::date
      order by l.next_follow_on, l.organization_name`
  );
  let issued = 0;
  for (const t of targets) {
    try {
      const quote = t.quote_number
        ? `${t.quote_number} ${t.item_type ?? "特注"}${t.quantity ? ` ${formatQuantity(t.quantity)}枚` : ""}（${quoteStatusLabel(t.quote_status)}）`
        : "−";
      const contact = [t.contact_name, t.phone, t.email].filter(Boolean).join("／") || "−";
      await createTask({
        type: TASK_TYPE,
        title: `【見込み顧客】${t.organization_name}へのフォロー（${t.rank}）`,
        body: [
          `見込み度: ${t.rank}（${t.score}点）`,
          `次のフォロー日: ${formatDateShort(t.next_follow_on)}`,
          `最新の案件: ${quote}`,
          `前回の記録: ${t.log_on ? `${formatDateShort(t.log_on)} ${t.log_note ?? ""}` : "なし"}`,
          `連絡先: ${contact}`,
          "",
          "連絡したら、見込み顧客の画面で「フォローの記録を足す」を押してください（このタスクは自動で完了になります）。",
        ].join("\n"),
        // 【仮】D-05-仮-09 最新の案件の担当者、いなければ問い合わせを使える人
        ...(t.assigned_to ? { assigneeEmployeeId: t.assigned_to } : { assigneeFeatureKey: "inquiries" as const }),
        dueDate: t.next_follow_on,
        sourceFeature: SOURCE_FEATURE,
        sourceId: t.id,
        linkUrl: leadUrl(t.id),
      });
      issued++;
      if (t.status === "dormant") {
        await query((sql) => sql`update leads set status = 'active' where id = ${t.id} and status = 'dormant'`);
      }
    } catch (e) {
      console.error(`見込み顧客 ${t.id} のフォローのタスクを出せませんでした:`, errorText(e));
    }
  }
  return issued;
};

// 毎朝の定期処理の本体(00_共通設計 7.1。結果は cron_runs の summary に残る)
export const runLeadFollowJob = async (today: string): Promise<Record<string, unknown>> => {
  const s = await syncLeads(today);
  const tasks = await issueFollowTasks(today);
  return { ...s, tasks };
};

// ---- EV-03 一覧 ----

export type LeadListStatus = "following" | "all" | LeadStatus;
export type LeadListFilter = { status: LeadListStatus; rank: LeadRank | ""; q: string; page: number };

export const parseLeadListFilter = (params: Record<string, string | string[] | undefined>): LeadListFilter => {
  const s = typeof params.status === "string" ? params.status : "";
  const status: LeadListStatus = s === "all" || isLeadStatus(s) ? s : "following";
  const r = typeof params.rank === "string" ? params.rank : "";
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const p = typeof params.page === "string" && /^\d+$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  return { status, rank: isLeadRank(r) ? r : "", q, page: p };
};

export type LeadRow = {
  id: string;
  organizationName: string;
  area: string | null;
  score: number;
  rank: LeadRank;
  status: LeadStatus;
  nextFollowOn: string | null;
  quoteCount: number;
  latestQuoteStatus: string | null;
  assigneeName: string | null;
};

export const listLeads = async (f: LeadListFilter): Promise<{ total: number; rows: LeadRow[] }> => {
  const statuses: LeadStatus[] =
    f.status === "following" ? ["active", "dormant"] : f.status === "all" ? (Object.keys(LEAD_STATUSES) as LeadStatus[]) : [f.status];
  const ranks: string[] = f.rank ? [f.rank] : [...LEAD_RANKS];
  const like = f.q ? `%${escapeLike(f.q)}%` : null;
  const size = LEAD_RULES.pageSize;
  return query(async (sql) => {
    const where = sql`
      l.status = any(${statuses}::text[]) and l.rank = any(${ranks}::text[])
      ${like ? sql`and l.organization_name ilike ${like}` : sql``}`;
    const [count] = await sql<{ n: number }[]>`select count(*)::int as n from leads l where ${where}`;
    const rows = await sql<
      {
        id: string;
        organization_name: string;
        area: string | null;
        score: number;
        rank: LeadRank;
        status: LeadStatus;
        next_follow_on: string | null;
        quote_count: number;
        latest_status: string | null;
        assignee_name: string | null;
      }[]
    >`
      select l.id, l.organization_name, l.area, l.score, l.rank, l.status, to_char(l.next_follow_on, 'YYYY-MM-DD') as next_follow_on,
             (select count(*)::int from custom_quotes c where c.lead_id = l.id) as quote_count,
             lq.status as latest_status, lq.assignee_name
      from leads l
      left join lateral (
        select q.status, nullif(trim(concat_ws(' ', e.last_name, e.first_name)), '') as assignee_name
        from custom_quotes q left join employees e on e.id = q.assigned_to
        where q.lead_id = l.id
        order by (q.status = 'cancelled'), q.created_at desc
        limit 1
      ) lq on true
      where ${where}
      order by l.next_follow_on asc nulls last, l.updated_at desc
      limit ${size} offset ${(f.page - 1) * size}`;
    return {
      total: count?.n ?? 0,
      rows: rows.map((r) => ({
        id: r.id,
        organizationName: r.organization_name,
        area: r.area,
        score: r.score,
        rank: r.rank,
        status: r.status,
        nextFollowOn: r.next_follow_on,
        quoteCount: r.quote_count,
        latestQuoteStatus: r.latest_status,
        assigneeName: r.assignee_name,
      })),
    };
  });
};

// 状態のタブの件数(見込み度・団体名の絞り込みは効かせる。2026-12-23 G01 の見直し 案1)
export const countLeadsByStatus = async (rank: LeadRank | "", q: string): Promise<Record<LeadStatus, number>> => {
  const ranks: string[] = rank ? [rank] : [...LEAD_RANKS];
  const like = q ? `%${escapeLike(q)}%` : null;
  const rows = await query(
    (sql) => sql<{ status: LeadStatus; n: number }[]>`
      select l.status, count(*)::int as n from leads l
      where l.rank = any(${ranks}::text[]) ${like ? sql`and l.organization_name ilike ${like}` : sql``}
      group by l.status`
  );
  const out: Record<LeadStatus, number> = { active: 0, dormant: 0, closed: 0 };
  for (const r of rows) if (isLeadStatus(r.status)) out[r.status] = r.n;
  return out;
};

// 一覧のタイル(絞り込みに関係なく全体の数)。今年の受注は、受注の案件がある団体の数(年は日本時間)
export type LeadOverview = { due: number; active: number; activeA: number; dormant: number; wonThisYear: number };

export const getLeadOverview = async (today: string): Promise<LeadOverview> => {
  const [r] = await query(
    (sql) => sql<LeadOverview[]>`
      select
        (select count(*)::int from leads where status in ('active', 'dormant') and next_follow_on <= ${today}::date) as due,
        (select count(*)::int from leads where status = 'active') as active,
        (select count(*)::int from leads where status = 'active' and rank = 'A') as "activeA",
        (select count(*)::int from leads where status = 'dormant') as dormant,
        (select count(distinct lead_id)::int from custom_quotes
          where status = 'won' and lead_id is not null
            and date_trunc('year', won_at at time zone 'Asia/Tokyo') = date_trunc('year', now() at time zone 'Asia/Tokyo')) as "wonThisYear"`
  );
  return r ?? { due: 0, active: 0, activeA: 0, dormant: 0, wonThisYear: 0 };
};

// ---- EV-03 詳細 ----

export type LeadDetail = {
  id: string;
  organizationName: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  area: string | null;
  score: number;
  rank: LeadRank;
  scoreDetail: ScoreItem[];
  status: LeadStatus;
  nextFollowOn: string | null;
  memo: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type LeadQuote = {
  id: string;
  quoteNumber: string;
  itemType: string | null;
  quantity: number | null;
  desiredDate: string | null;
  status: string;
  assigneeName: string | null;
  createdAt: Date;
};

export type FollowLog = { id: string; followedOn: string; note: string; nextFollowOn: string | null; createdByName: string | null };

export const getLead = async (
  id: string
): Promise<{ lead: LeadDetail; quotes: LeadQuote[]; logs: FollowLog[]; hasOpenTask: boolean } | null> => {
  if (!isLeadId(id)) return null;
  const [l] = await query(
    (sql) => sql<
      {
        id: string;
        organization_name: string;
        contact_name: string | null;
        email: string | null;
        phone: string | null;
        area: string | null;
        score: number;
        rank: LeadRank;
        score_detail: ScoreItem[];
        status: LeadStatus;
        next_follow_on: string | null;
        memo: string | null;
        created_at: Date;
        updated_at: Date;
      }[]
    >`
      select id, organization_name, contact_name, email, phone, area, score, rank, score_detail, status,
             to_char(next_follow_on, 'YYYY-MM-DD') as next_follow_on, memo, created_at, updated_at
      from leads where id = ${id}`
  );
  if (!l) return null;
  const quotes = await query(
    (sql) => sql<
      {
        id: string;
        quote_number: string;
        item_type: string | null;
        quantity: number | null;
        desired_date: string | null;
        status: string;
        assignee_name: string | null;
        created_at: Date;
      }[]
    >`
      select q.id, q.quote_number, q.item_type, q.quantity, to_char(q.desired_date, 'YYYY-MM-DD') as desired_date, q.status,
             nullif(trim(concat_ws(' ', e.last_name, e.first_name)), '') as assignee_name, q.created_at
      from custom_quotes q left join employees e on e.id = q.assigned_to
      where q.lead_id = ${id}
      order by q.created_at desc`
  );
  const logs = await query(
    (sql) => sql<{ id: string; followed_on: string; note: string; next_follow_on: string | null; created_by_name: string | null }[]>`
      select g.id, to_char(g.followed_on, 'YYYY-MM-DD') as followed_on, g.note, to_char(g.next_follow_on, 'YYYY-MM-DD') as next_follow_on,
             nullif(trim(concat_ws(' ', e.last_name, e.first_name)), '') as created_by_name
      from lead_follow_logs g left join employees e on e.id = g.created_by
      where g.lead_id = ${id}
      order by g.followed_on desc, g.created_at desc`
  );
  let hasOpenTask = false;
  try {
    hasOpenTask = (await getTasksBySource(SOURCE_FEATURE, id, { types: [TASK_TYPE] })).some((t) => t.status === "open");
  } catch (e) {
    console.error("見込み顧客のフォローのタスクを読めませんでした:", errorText(e));
  }
  return {
    lead: {
      id: l.id,
      organizationName: l.organization_name,
      contactName: l.contact_name,
      email: l.email,
      phone: l.phone,
      area: l.area,
      score: l.score,
      rank: l.rank,
      scoreDetail: Array.isArray(l.score_detail) ? l.score_detail : [],
      status: l.status,
      nextFollowOn: l.next_follow_on,
      memo: l.memo,
      createdAt: l.created_at,
      updatedAt: l.updated_at,
    },
    quotes: quotes.map((q) => ({
      id: q.id,
      quoteNumber: q.quote_number,
      itemType: q.item_type,
      quantity: q.quantity,
      desiredDate: q.desired_date,
      status: q.status,
      assigneeName: q.assignee_name,
      createdAt: q.created_at,
    })),
    logs: logs.map((g) => ({
      id: g.id,
      followedOn: g.followed_on,
      note: g.note,
      nextFollowOn: g.next_follow_on,
      createdByName: g.created_by_name,
    })),
    hasOpenTask,
  };
};

// ---- EV-04 詳細を保存する ----

export type LeadOpResult = { ok: true } | { ok: false; reason: "not_found" | "duplicate" };

export const saveLead = async (id: string, v: LeadInput, by: string): Promise<LeadOpResult> => {
  if (!isLeadId(id)) return { ok: false, reason: "not_found" };
  const today = todayJST();
  const [cur] = await query(
    (sql) => sql<{ organization_name: string; match_key: string | null; status: LeadStatus; next_follow_on: string | null }[]>`
      select organization_name, match_key, status, to_char(next_follow_on, 'YYYY-MM-DD') as next_follow_on from leads where id = ${id}`
  );
  if (!cur) return { ok: false, reason: "not_found" };
  // 手順2 CH-03 団体名を変えたときだけ見分ける値を作り直す
  let key = cur.match_key;
  if (v.organizationName !== cur.organization_name) {
    key = leadMatchKey(v.organizationName, null);
    if (key) {
      const [dup] = await query((sql) => sql<{ id: string }[]>`select id from leads where match_key = ${key} and id <> ${id}`);
      if (dup) return { ok: false, reason: "duplicate" };
    }
  }
  try {
    await query(
      (sql) => sql`
        update leads set
          organization_name = ${v.organizationName}, match_key = ${key}, contact_name = ${v.contactName}, email = ${v.email},
          phone = ${v.phone}, area = ${v.area}, status = ${v.status}, next_follow_on = ${v.nextFollowOn}, memo = ${v.memo},
          updated_by = ${by}
        where id = ${id}`
    );
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, reason: "duplicate" };
    throw e;
  }
  // 手順3 地域・電話が点数に入るので計算し直す
  await recalcLeads([id], today);
  // 手順4
  if (v.status === "closed" && cur.status !== "closed") {
    await closeFollowTask(id, "cancelled", "追いかけないにしました");
  } else if (v.nextFollowOn !== cur.next_follow_on && (!v.nextFollowOn || v.nextFollowOn > today)) {
    await closeFollowTask(id, "done", "次のフォロー日が変わりました");
  }
  return { ok: true };
};

// ---- EV-05 フォローの記録を足す ----

export const addFollowLog = async (id: string, v: FollowLogInput, by: string): Promise<LeadOpResult> => {
  if (!isLeadId(id)) return { ok: false, reason: "not_found" };
  const done = await transaction(async (tx) => {
    const rows = await tx<{ id: string }[]>`
      update leads set
        next_follow_on = ${v.nextFollowOn},
        status = case when status = 'dormant' then 'active' else status end,
        updated_by = ${by}
      where id = ${id}
      returning id`;
    if (rows.length === 0) return false;
    await tx`
      insert into lead_follow_logs (lead_id, followed_on, note, next_follow_on, created_by)
      values (${id}, ${v.followedOn}, ${v.note}, ${v.nextFollowOn}, ${by})`;
    return true;
  });
  if (!done) return { ok: false, reason: "not_found" };
  await closeFollowTask(id, "done", v.note);
  return { ok: true };
};
