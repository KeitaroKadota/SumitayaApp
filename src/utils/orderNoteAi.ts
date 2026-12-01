// B-02 お客様の備考を AI(Gemini)で読み、出荷の前に人が確かめるべきことを見つける(B-02 01 9.2。0.5 補助金対応)。
// サーバーだけで使う。受注CSVの登録の後(1回まで)と、毎朝の定期処理(2回まで)から呼ぶ。
// AIが使えないときは何もしない(決まった言葉のルールは orderExceptionRules.ts で今までどおり動く)。
import { callGeminiJson } from "@/utils/gemini";
import { query, transaction } from "@/utils/db";
import { addDays } from "@/utils/holidays";
import { combineDateTimeJST, todayJST } from "@/utils/jst";
import { RECHECK_DAYS, recheckRecentOrders, syncExceptionTask } from "@/utils/orderExceptions";
import { NOTE_CHECK_CATEGORIES, NOTE_CHECK_INSTRUCTION, noteCheckSchema, notesInputText, type NoteCheckAnswer } from "@/utils/prompts/B-02";

// 【仮】1回の呼び出しで送る備考の数(00_仮決め一覧 B-02-仮-20)
export const NOTE_AI_BATCH_SIZE = 20;
// 【仮】1回の処理で呼ぶ回数(受注CSVの登録の後・毎朝の定期処理)
export const NOTE_AI_CALLS_AFTER_IMPORT = 1;
export const NOTE_AI_CALLS_DAILY = 2;
// 1件の備考で送る文字数の上限(長い備考は先頭だけ)
const NOTE_MAX_CHARS = 1000;
const REASON_MAX_CHARS = 60;

export type NoteAiResult = {
  // AIに送った注文の数・確認が要るとされた注文の数
  checked: number;
  flagged: number;
  // AIが使えずに止めたときの理由(AI_UNAVAILABLE の文)
  stoppedReason: string | null;
};

type TargetRow = { id: string; customer_note: string };

// 対象: キャンセルでなく、未出荷で、直近7日の注文で、備考があり、まだ AI で調べていない注文(注文日の古い順)
const loadTargets = async (limit: number): Promise<TargetRow[]> => {
  const from = combineDateTimeJST(addDays(todayJST(), -(RECHECK_DAYS - 1)), "00:00");
  return query(
    (sql) => sql<TargetRow[]>`
      select id, customer_note from orders
      where not is_cancelled and shipped_on is null and ordered_at >= ${from}
        and note_ai_checked_at is null and coalesce(btrim(customer_note), '') <> ''
      order by ordered_at, id
      limit ${limit}`
  );
};

export const checkOrderNotesWithAi = async (maxCalls: number): Promise<NoteAiResult> => {
  const result: NoteAiResult = { checked: 0, flagged: 0, stoppedReason: null };
  for (let call = 0; call < maxCalls; call++) {
    const targets = await loadTargets(NOTE_AI_BATCH_SIZE);
    if (targets.length === 0) break;

    // 手順3: 送るのは通し番号と備考の文だけ
    const notes = targets.map((t) => t.customer_note.trim().slice(0, NOTE_MAX_CHARS));
    const ai = await callGeminiJson<NoteCheckAnswer>({
      featureId: "B-02",
      purpose: "order_note_check",
      instruction: NOTE_CHECK_INSTRUCTION,
      input: notesInputText(notes),
      schema: noteCheckSchema,
      requestedBy: null,
    });
    // 手順6: 使えなければ何もしない(次の機会に調べる)
    if (!ai.ok) {
      result.stoppedReason = ai.message;
      break;
    }

    // 手順4・5: 確認が要る備考の注文に理由 ai_note を足し、送った注文に調べた時刻を入れる
    const flagged: { orderId: string; reason: string; category: string }[] = [];
    for (const r of ai.data.results ?? []) {
      const target = Number.isInteger(r.no) ? targets[r.no - 1] : undefined;
      if (!target || !r.needs_check) continue;
      const label = r.category ? NOTE_CHECK_CATEGORIES[r.category] : NOTE_CHECK_CATEGORIES.other;
      const text = (r.reason ?? "").trim().slice(0, REASON_MAX_CHARS) || "備考に確認が要りそうな依頼があります";
      flagged.push({ orderId: target.id, reason: `AI（${label}）: ${text}`, category: r.category ?? "other" });
    }
    const ids = targets.map((t) => t.id);
    await transaction(async (tx) => {
      if (flagged.length > 0) {
        await tx`
          insert into order_exceptions (order_id, rule_code, reason, detail)
          select t.order_id, 'ai_note', t.reason, jsonb_build_object('category', t.category, 'aiRequestId', ${ai.requestId}::text)
          from unnest(${flagged.map((f) => f.orderId)}::uuid[], ${flagged.map((f) => f.reason)}::text[],
                      ${flagged.map((f) => f.category)}::text[]) as t(order_id, reason, category)
          on conflict (order_id, rule_code) do update
            set reason = excluded.reason, detail = excluded.detail, still_matches = true`;
        await tx`
          update orders o set exception_status = 'open'
          where o.id = any(${flagged.map((f) => f.orderId)}::uuid[]) and o.exception_status <> 'open'
            and exists (select 1 from order_exceptions e where e.order_id = o.id and e.status = 'open')`;
      }
      await tx`update orders set note_ai_checked_at = now() where id = any(${ids}::uuid[])`;
    });
    result.checked += targets.length;
    result.flagged += flagged.length;
    if (targets.length < NOTE_AI_BATCH_SIZE) break;
  }
  return result;
};

// ---- 毎朝の定期処理(B-02 01 9.3。00_共通設計 7.1 の処理の表の3番目) ----

export const ORDER_EXCEPTIONS_CHECK_JOB = "order_exceptions_check";

// ①直近7日の注文の調べ直し → ②AIによる備考の確認 → ③タスクの出し直し。結果は cron_runs の summary に残る
export const runOrderExceptionsCheck = async (): Promise<Record<string, unknown>> => {
  const recheck = await recheckRecentOrders();
  const ai = await checkOrderNotesWithAi(NOTE_AI_CALLS_DAILY);
  const openOrders = await syncExceptionTask();
  return {
    checked: recheck.checked,
    newExceptions: recheck.newExceptions,
    aiChecked: ai.checked,
    aiFlagged: ai.flagged,
    aiStopped: ai.stoppedReason,
    openOrders,
  };
};
