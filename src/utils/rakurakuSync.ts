// 楽楽自動応対の API での問い合わせの取り込み(D-01 01 11章、03 EV-16・EV-17、04 CH-14・CH-15)。
// 毎朝の定期処理(cron.ts の rakuraku_mail_sync)と、問い合わせの一覧(G01)の「今すぐ取り込む」から呼ぶ。
// 状態を残すテーブルは作らない。前回の続きは inquiries の source = 'api' のいちばん新しい受信日時から決め、
// 重なって読んだメールはメールID(external_id)の重複不可の制約で除く。
// 呼ぶ側で requireAccess("inquiries", …) を済ませておくこと(定期処理は CRON_SECRET で確かめ済み)。
import { query, transaction } from "@/utils/db";
import { toCrossmallDateTime } from "@/utils/crossmall/apiMapping";
import { parseJstDateTime } from "@/utils/crossmall/csvSource";
import { classifyInquiry, inquiryContentHash } from "@/utils/inquiries";
import { INQUIRY_LIMITS } from "@/utils/inquiryRules";
import {
  RAKURAKU_PAGE_SIZE,
  RakurakuApiError,
  fetchRakurakuMails,
  firstAddress,
  getRakurakuApiConfig,
  isRakurakuApiConfigured,
  type RakurakuMail,
} from "@/utils/rakurakuApi";
import { isValidEmail } from "@/utils/textNormalize";

export const RAKURAKU_SYNC_RULES = {
  // 【仮】前回のいちばん新しい受信日時から、さかのぼって読み直す分(D-01-仮-20)
  overlapMinutes: 10,
  // 【仮】初めての取り込みで、さかのぼる日数(その日の0時から。D-01-仮-20)
  initialDays: 1,
  // 【仮】API を呼んでよい時間(D-01-仮-21)
  manualBudgetMs: 30_000,
  cronBudgetMs: 45_000,
  // 【仮】AI で見分ける件数(D-01-仮-23)
  manualClassifyMax: 5,
  cronClassifyMax: 10,
  // 1時間おきの取り込み(00_共通設計 7.1.1)
  hourlyClassifyMax: 5,
  // 【仮】取り込まないメール(CH-15。D-01-仮-19)
  ownDomains: ["sumitaya.co.jp"],
  excludedFolders: ["/【ネット】CROSSMALL配信メール/"],
} as const;

export const RAKURAKU_SYNC_JOB = "rakuraku_mail_sync";

export { isRakurakuApiConfigured };

export type RakurakuSyncResult =
  | { status: "not_configured" }
  | {
      status: "succeeded" | "failed";
      // 読んだ通数・取り込んだ件数・対象外・保存に失敗した件数
      read: number;
      added: number;
      excluded: number;
      skipped: number;
      // 時間で止めて、続きが残っているか
      more: boolean;
      // 新しく入れた問い合わせのID(古い順。AIで見分けるため)
      newIds: string[];
      error: string | null;
    };

const isTrue = (v: string) => v.toLowerCase() === "true" || v === "1";

// CH-15 取り込む対象か
const isTarget = (m: RakurakuMail): boolean => {
  if (!m.mailId || m.mailId.length > INQUIRY_LIMITS.externalId) return false;
  if (isTrue(m.trash) || isTrue(m.spam)) return false;
  if ((RAKURAKU_SYNC_RULES.excludedFolders as readonly string[]).includes(m.folder.trim())) return false;
  const domain = firstAddress(m.from).split("@")[1] ?? "";
  if (RAKURAKU_SYNC_RULES.ownDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) return false;
  return true;
};

// 01 11.3 読み始めの日時(日本時間 "YYYY-MM-DD HH:MM:SS")
const startFrom = async (): Promise<string> => {
  const [row] = await query(
    (sql) => sql<{ latest: Date | null }[]>`
      select max(received_at) as latest from inquiries where source = 'api' and channel = 'email'`
  );
  if (row?.latest) return toCrossmallDateTime(new Date(row.latest.getTime() - RAKURAKU_SYNC_RULES.overlapMinutes * 60_000));
  const start = new Date(Date.now() - RAKURAKU_SYNC_RULES.initialDays * 86_400_000);
  return `${toCrossmallDateTime(start).slice(0, 10)} 00:00:00`;
};

// EV-16 手順5: 1通を保存する。入れたらID、既にあれば null
const saveMail = async (m: RakurakuMail, receivedAt: Date): Promise<string | null> => {
  const address = firstAddress(m.from);
  const email = address && isValidEmail(address) ? address.slice(0, INQUIRY_LIMITS.email) : null;
  const subject = m.subject.trim().slice(0, INQUIRY_LIMITS.subject) || null;
  const body = m.body.trim().slice(0, INQUIRY_LIMITS.body) || "（本文なし）";
  const contentHash = inquiryContentHash({ channel: "email", email, subject, body });
  // D-01-仮-22 同じやり取り(メールIDの「-」より前が同じ)の問い合わせ
  const thread = m.mailId.match(/^(\d+)-\d+$/)?.[1] ?? null;

  return transaction(async (tx) => {
    let parentId: string | null = null;
    if (thread) {
      const [p] = await tx<{ root_id: string }[]>`
        select coalesce(parent_inquiry_id, id) as root_id from inquiries
        where channel = 'email' and source = 'api' and external_id like ${`${thread}-%`} and external_id <> ${m.mailId}
        order by received_at, created_at
        limit 1`;
      parentId = p?.root_id ?? null;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into inquiries (parent_inquiry_id, channel, source, external_id, content_hash, received_at,
                             customer_name, customer_email, subject, body, status, created_by, updated_by)
      values (${parentId}, 'email', 'api', ${m.mailId}, ${contentHash}, ${receivedAt},
              null, ${email}, ${subject}, ${body}, 'new', null, null)
      on conflict (channel, external_id) where external_id is not null do nothing
      returning id`;
    if (!row) return null;
    // つないだ先が返事待ち・返信済みなら対応中に戻す(EV-03 手順4 と同じ)
    if (parentId) {
      await tx`update inquiries set status = 'in_progress' where id = ${parentId} and status in ('waiting', 'replied')`;
    }
    return row.id;
  });
};

// EV-16 楽楽から新しいメールを読んで取り込む。例外は投げない(失敗は status = failed)
export const runRakurakuMailSync = async (budgetMs: number): Promise<RakurakuSyncResult> => {
  // 手順1 CH-14
  const config = getRakurakuApiConfig();
  if (!config) return { status: "not_configured" };

  const result = { read: 0, added: 0, excluded: 0, skipped: 0, more: false, newIds: [] as string[] };
  const deadline = Date.now() + budgetMs;
  try {
    // 手順2
    const dateFrom = await startFrom();
    // 手順3: 古い順に100通ずつ
    // offset は1から数える(1＝1通目。0 は「下限値（1）」のエラーになる。2026-12-11 に確かめた)
    for (let offset = 1; ; offset += RAKURAKU_PAGE_SIZE) {
      if (Date.now() >= deadline) {
        result.more = true;
        break;
      }
      const mails = await fetchRakurakuMails(config, { dateFrom, offset });
      for (const m of mails) {
        result.read += 1;
        // 手順4 CH-15
        const receivedAt = parseJstDateTime(m.date);
        if (!receivedAt || !isTarget(m)) {
          result.excluded += 1;
          continue;
        }
        // 手順5
        try {
          const id = await saveMail(m, receivedAt);
          if (id) {
            result.added += 1;
            result.newIds.push(id);
          }
        } catch (e) {
          result.skipped += 1;
          console.error(`楽楽のメール(${m.mailId})を保存できませんでした:`, e instanceof Error ? e.message : e);
        }
      }
      if (mails.length < RAKURAKU_PAGE_SIZE) break;
    }
  } catch (e) {
    const error =
      e instanceof RakurakuApiError ? e.message : "楽楽自動応対から取り込めませんでした。時間をおいてもう一度お試しください。";
    if (!(e instanceof RakurakuApiError)) console.error("楽楽自動応対から取り込めませんでした:", e instanceof Error ? e.message : e);
    return { status: "failed", ...result, error };
  }
  return { status: "succeeded", ...result, error: null };
};

// 01 11.5 新しく入れた問い合わせを、古い順に max 件まで AI で見分ける(残りわずかなら classifyInquiry が見分けない)
export const classifyNewInquiries = async (ids: string[], max: number): Promise<number> => {
  let done = 0;
  for (const id of ids.slice(0, max)) {
    try {
      const r = await classifyInquiry(id, null, { auto: true });
      if (r.ok) done += 1;
      // 上限・停止中・残りわずかなら、続けても見分けられないのでやめる
      else if (r.reason === "disabled" || r.reason === "quota" || r.reason === "skipped") break;
    } catch (e) {
      console.error("問い合わせの種類を見分けられませんでした:", e instanceof Error ? e.message : e);
    }
  }
  return done;
};

// 毎朝の定期処理(00_共通設計 7.1 の 6-2)と1時間おきの取り込み(7.1.1)。未接続の日は runOn で skipped。失敗は例外にして cron_runs に残す。
// classifyMax: AI で見分ける件数(毎朝10件・1時間おき5件)
export const runRakurakuMailSyncJob = async (
  classifyMax: number = RAKURAKU_SYNC_RULES.cronClassifyMax
): Promise<Record<string, unknown>> => {
  const r = await runRakurakuMailSync(RAKURAKU_SYNC_RULES.cronBudgetMs);
  if (r.status === "not_configured") return { reason: "not_configured" };
  if (r.status === "failed") throw new Error(`楽楽自動応対から取り込めませんでした: ${r.error ?? ""}（取り込んだ ${r.added}件）`);
  const classified = await classifyNewInquiries(r.newIds, classifyMax);
  return { read: r.read, added: r.added, excluded: r.excluded, skipped: r.skipped, more: r.more, classified };
};

// G01 の枠: いちばん新しく取り込んだ問い合わせの受信日時と取り込んだ日時
export const getRakurakuLatest = async (): Promise<{ receivedAt: Date; createdAt: Date } | null> => {
  const [row] = await query(
    (sql) => sql<{ received_at: Date; created_at: Date }[]>`
      select received_at, created_at from inquiries
      where source = 'api' and channel = 'email'
      order by received_at desc
      limit 1`
  );
  return row ? { receivedAt: row.received_at, createdAt: row.created_at } : null;
};

// G01 右上のボタン(2026-12-23 G01 の見直し): 定期の取り込み(毎朝・毎時)の、最後の成功と最後の失敗
// cron_runs の job_name は rakuraku_mail_sync と rakuraku_mail_sync_hNN
export type RakurakuSyncStatus = { lastSucceededAt: Date | null; lastFailedAt: Date | null; lastError: string | null };
export const getRakurakuSyncStatus = async (): Promise<RakurakuSyncStatus> => {
  const prefix = RAKURAKU_SYNC_JOB;
  const rows = await query(
    (sql) => sql<{ status: string; at: Date; error: string | null }[]>`
      select distinct on (status) status, coalesce(finished_at, started_at) as at, error
      from cron_runs
      where left(job_name, ${prefix.length}) = ${prefix} and status in ('succeeded', 'failed')
      order by status, started_at desc`
  );
  const ok = rows.find((r) => r.status === "succeeded");
  const ng = rows.find((r) => r.status === "failed");
  return { lastSucceededAt: ok?.at ?? null, lastFailedAt: ng?.at ?? null, lastError: ng?.error ?? null };
};
