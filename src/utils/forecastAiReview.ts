// A-03 AI(Gemini)による発注の提案の見直し(A-03 01 13章、03 EV-17・EV-18、04 CH-15〜CH-17。2026-12-14 補助金対応)。サーバーだけで使う。
// - 計画書 4章A「予測と在庫方針から、発注の要否・数量・時期をエージェントが判断する」に合わせ、計算の提案を AI が見直す。
// - 選ぶのは計算だけ(一番新しい予測の回の、提案数1以上で、まだ下書きにしていない提案)。AIは選ばない。
// - AIが返すのは判断(今週発注・見送り・減らす)と短い理由だけ。**数量は決めない**(提案数は計算のまま)。
// - 30品ずつ呼ぶ。1回の呼び出しが失敗しても全体は失敗にしない(その分は「AI未判定」のまま)。
// - 毎週月曜の毎朝の定期処理(src/utils/cron.ts)と、G01 の「AIで見直す」から呼ぶ。
// - AIの1日の回数は全機能で共有なので、問い合わせ(D)のための回数を残せないときは呼ばない(CH-15)。
import { query } from "@/utils/db";
import { festivalAppliesTo, forecastStartOf } from "@/utils/forecast";
import { listFestivals } from "@/utils/festivals";
import { syncForecastTasks } from "@/utils/forecastAuto";
import { getLatestForecastRun } from "@/utils/forecastServer";
import { callGeminiJson, getAiUsage } from "@/utils/gemini";
import { weekdayOfDateStr } from "@/utils/jst";
import { PRODUCT_CATEGORIES } from "@/utils/masterRules";
import {
  AI_REVIEW_REASON_MAX_CHARS,
  REPLENISHMENT_REVIEW_INSTRUCTION,
  isAiReviewDecision,
  replenishmentReviewSchema,
  reviewInputText,
  type AiReviewDecision,
  type ReplenishmentReviewAnswer,
  type ReviewFacts,
} from "@/utils/prompts/A-03";
import { addDays } from "@/utils/salesPeriod";

// 【仮】仮の値はここの1か所に置く(00_仮決め一覧 A-03-仮-19〜22)
export const AI_REVIEW_SETTINGS = {
  // 定期処理で動かす曜日(0=日曜。1=月曜)
  runWeekday: 1,
  // 1回の呼び出しで送る商品の数
  batchSize: 30,
  // 1回の見直しで呼ぶ回数の上限(30品×5回＝150品まで。残りは「AI未判定」)
  maxCalls: 5,
  // 問い合わせ(D)のために残すAIの回数。止める回数までの残りがこれ以下なら呼ばない
  reserveCalls: 10,
  // 1回の呼び出しの待ち時間(ミリ秒)
  callTimeoutMs: 40_000,
  // 見直し全体でこれを過ぎたら次の呼び出しを始めない(定期処理・画面の時間の上限300秒に、予測の計算・ほかの処理と合わせて収めるため。2026-12-14 150秒→90秒)
  timeBudgetMs: 90_000,
} as const;

// cron_runs.job_name(00_共通設計 7.1 の「A-03 AIによる発注の提案の見直し」)
export const FORECAST_AI_REVIEW_JOB = "forecast_ai_review";

// 見直し中の印が残っていても、これより古ければ無いものとみなす(画面を閉じた・時間切れで消せなかったとき)
const RUNNING_STALE_MINUTES = 10;
const WEEKS = 12;

export type AiReviewSummary = {
  // 見直した時刻(ISO文字列)
  at: string;
  // 見直す対象の数・判断が入った数・判断ごとの数・未判定の数(その回の、提案数1以上の提案で数える)
  targets: number;
  order: number;
  defer: number;
  reduce: number;
  notJudged: number;
  // 途中で止めた理由(AIが使えない・回数が少ない・時間)。全部見直せたら null
  stopped: string | null;
};

export type AiReviewResult =
  | { ok: true; summary: AiReviewSummary; calls: number; judged: number }
  | { ok: false; reason: "no_run" | "no_targets" | "busy" | "quota_low" | "ai_unavailable" | "already_reviewed"; message: string };

type TargetRow = {
  id: string;
  product_id: string;
  destination: "purchase" | "production" | "no_supplier";
  name: string;
  category_code: string | null;
  abc_rank: string | null;
  on_hand_qty: number;
  on_order_qty: number;
  lead_time_days: number;
  review_weeks: string;
  lead_time_demand: number;
  safety_stock: number;
  reorder_point: number;
  suggested_qty: number;
  reason: string;
};

const DESTINATION_LABELS: Record<TargetRow["destination"], string> = {
  purchase: "仕入先へ発注",
  production: "自社の工場で作る",
  no_supplier: "仕入先が未登録",
};

// CH-15 AIの回数: 問い合わせのための回数を残して、今使える回数(0以下なら使えない)
const usableCalls = async (): Promise<{ calls: number; low: boolean; message: string | null }> => {
  const usage = await getAiUsage();
  if (usage.state === "stopped") {
    return {
      calls: 0,
      low: false,
      message:
        usage.stoppedReason === "no_key"
          ? "AIの設定（APIキー）がないため、AIで見直せませんでした。"
          : usage.stoppedReason === "db_error"
            ? "AIの利用回数を確かめられなかったため、AIで見直せませんでした。"
            : "本日のAIの利用回数に達したため、AIで見直せませんでした。",
    };
  }
  const calls = Math.min(AI_REVIEW_SETTINGS.maxCalls, usage.remaining - AI_REVIEW_SETTINGS.reserveCalls);
  if (calls < 1) {
    return {
      calls: 0,
      low: true,
      message: `AIの残りが少ないため（本日あと${usage.remaining}回）、問い合わせの対応のために残しました。AIの回数が戻ってから見直してください。`,
    };
  }
  return { calls, low: false, message: null };
};

// 手順4 対象: その回の、提案数1以上で、まだ下書きにしていない提案。
// 呼べる回数で足りないときに大事なものから見るよう、仕入先へ発注 → 工場 → 仕入先未登録、ランク A → B(空) → C、提案数の多い順
const loadTargets = async (runId: string, limit: number): Promise<TargetRow[]> =>
  query(
    (sql) => sql<TargetRow[]>`
      select rs.id, rs.product_id, rs.destination, p.name, p.category_code, rs.abc_rank, rs.on_hand_qty, rs.on_order_qty,
             rs.lead_time_days, rs.review_weeks, rs.lead_time_demand, rs.safety_stock, rs.reorder_point, rs.suggested_qty, rs.reason
      from replenishment_suggestions rs join products p on p.id = rs.product_id
      where rs.run_id = ${runId} and rs.suggested_qty > 0 and rs.purchase_order_line_id is null
      order by array_position(array['purchase', 'production', 'no_supplier'], rs.destination),
               array_position(array['A', 'B', 'C'], coalesce(rs.abc_rank, 'B')), rs.suggested_qty desc, p.product_code
      limit ${limit}`
  );

// 手順5 商品ごとの事実(売上の生の行は送らない。週ごとに足した数だけ)
const buildFacts = async (targets: TargetRow[], runId: string, start: string, today: string): Promise<ReviewFacts[]> => {
  const ids = targets.map((t) => t.product_id);
  // 直近12週と、去年の同じ12週・去年のこれからの12週(364日前)が入る範囲: start−448日 〜 start−1日
  const from = addDays(start, -(364 + WEEKS * 7));
  const salesRows = await query(
    (sql) => sql<{ product_id: string; sales_date: string; qty: number }[]>`
      select product_id, sales_date::text as sales_date, sum(quantity)::int as qty
      from sales_daily where product_id = any(${ids}::uuid[]) and sales_date >= ${from}::date and sales_date < ${start}::date
      group by 1, 2`,
    { timeoutMs: 30_000 }
  );
  const forecastRows = await query(
    (sql) => sql<{ product_id: string; week_start: string; forecast_qty: number }[]>`
      select product_id, week_start::text as week_start, forecast_qty from demand_forecasts
      where run_id = ${runId} and product_id = any(${ids}::uuid[]) order by week_start`
  );
  const end = addDays(start, WEEKS * 7 - 1);
  const festivals = (await listFestivals(addDays(today, -31), end)).filter((f) => f.isHeld && f.endDate >= today);

  const daily = new Map<string, Map<string, number>>();
  for (const r of salesRows) {
    const m = daily.get(r.product_id) ?? new Map<string, number>();
    m.set(r.sales_date, r.qty);
    daily.set(r.product_id, m);
  }
  const weekly = (productId: string, firstMonday: string): number[] => {
    const m = daily.get(productId);
    return Array.from({ length: WEEKS }, (_, w) => {
      let total = 0;
      for (let d = 0; d < 7; d++) total += m?.get(addDays(firstMonday, w * 7 + d)) ?? 0;
      return total;
    });
  };
  const forecastBy = new Map<string, number[]>();
  for (const r of forecastRows) forecastBy.set(r.product_id, [...(forecastBy.get(r.product_id) ?? []), r.forecast_qty]);

  const recentFrom = addDays(start, -WEEKS * 7);
  return targets.map((t, i) => ({
    no: i + 1,
    商品名: t.name,
    分類: t.category_code ? (PRODUCT_CATEGORIES[t.category_code] ?? t.category_code) : null,
    ABCランク: t.abc_rank,
    行き先: DESTINATION_LABELS[t.destination],
    直近12週の販売数_古い順: weekly(t.product_id, recentFrom),
    去年の同じ12週の販売数_古い順: weekly(t.product_id, addDays(recentFrom, -364)),
    去年のこれからの12週の販売数: weekly(t.product_id, addDays(start, -364)),
    これからの12週の予測: forecastBy.get(t.product_id) ?? [],
    在庫数: t.on_hand_qty,
    発注残: t.on_order_qty,
    リードタイム_日: t.lead_time_days,
    発注の間隔_週: Number(t.review_weeks),
    リードタイムの間の予測: t.lead_time_demand,
    安全在庫: t.safety_stock,
    発注点: t.reorder_point,
    計算の提案数: t.suggested_qty,
    計算の理由: t.reason,
    近い祭り: festivals
      .filter((f) => festivalAppliesTo(f, t.category_code))
      .slice(0, 5)
      .map((f) => ({ 名前: f.name, 初日: f.startDate, 最終日: f.endDate })),
  }));
};

// CH-16 AIの答えを、送った商品に結び付ける(番号が範囲外・重複・判断の値が違うものは捨てる＝AI未判定)
export const matchAnswers = (
  count: number,
  answer: ReplenishmentReviewAnswer
): (null | { decision: AiReviewDecision; reason: string })[] => {
  const out: (null | { decision: AiReviewDecision; reason: string })[] = Array.from({ length: count }, () => null);
  for (const r of answer.results ?? []) {
    if (!Number.isInteger(r.no) || r.no < 1 || r.no > count || out[r.no - 1]) continue;
    if (!isAiReviewDecision(r.decision)) continue;
    const reason = (r.reason ?? "").replace(/\s+/g, " ").trim().slice(0, AI_REVIEW_REASON_MAX_CHARS);
    out[r.no - 1] = { decision: r.decision, reason };
  }
  return out;
};

// 手順8 その回の、提案数1以上の提案の判断ごとの数
const countDecisions = async (runId: string): Promise<Omit<AiReviewSummary, "at" | "stopped">> => {
  const [row] = await query(
    (sql) => sql<{ targets: number; n_order: number; n_defer: number; n_reduce: number }[]>`
      select count(*)::int as targets,
             count(*) filter (where ai_decision = 'order')::int as n_order,
             count(*) filter (where ai_decision = 'defer')::int as n_defer,
             count(*) filter (where ai_decision = 'reduce')::int as n_reduce
      from replenishment_suggestions where run_id = ${runId} and suggested_qty > 0`
  );
  const judged = row.n_order + row.n_defer + row.n_reduce;
  return { targets: row.targets, order: row.n_order, defer: row.n_defer, reduce: row.n_reduce, notJudged: row.targets - judged };
};

// 本体(EV-17・EV-18)。by: 押した人(定期処理から呼ぶときは null)。skipIfReviewed: その回をもう見直していれば呼ばない(定期処理)
export const runForecastAiReview = async (
  today: string,
  by: string | null,
  { skipIfReviewed = false }: { skipIfReviewed?: boolean } = {}
): Promise<AiReviewResult> => {
  const started = Date.now();
  // 手順1 一番新しい予測の回
  const run = await getLatestForecastRun();
  if (!run) return { ok: false, reason: "no_run", message: "まだ予測を計算していません。先に「予測を計算する」を押してください。" };
  if (skipIfReviewed && run.summary.aiReview) {
    return { ok: false, reason: "already_reviewed", message: "この予測の回は、もうAIで見直しています。" };
  }

  // 手順2 CH-15 AIの回数(問い合わせのための回数を残す)
  const first = await usableCalls();
  if (first.calls < 1) return { ok: false, reason: first.low ? "quota_low" : "ai_unavailable", message: first.message ?? "" };

  // 手順3 CH-17 二重に動かさない(見直し中の印を、その回の summary に付ける。古い印は無いものとみなす)
  const locked = await query(
    (sql) => sql<{ id: string }[]>`
      update analysis_runs set summary = summary || jsonb_build_object('aiReviewRunningAt', now())
      where id = ${run.id} and (summary->>'aiReviewRunningAt' is null
        or (summary->>'aiReviewRunningAt')::timestamptz < now() - make_interval(mins => ${RUNNING_STALE_MINUTES}))
      returning id`
  );
  if (locked.length === 0) return { ok: false, reason: "busy", message: "ほかの人がAIで見直し中です。しばらくしてから開き直してください。" };

  try {
    // 手順4 対象(呼べる回数ぶんだけ)
    const s = AI_REVIEW_SETTINGS;
    const capacity = first.calls * s.batchSize;
    // 1品多く読んで、呼べる回数で見きれない商品があるかを知る
    const loaded = await loadTargets(run.id, capacity + 1);
    const partial = loaded.length > capacity;
    const targets = loaded.slice(0, capacity);
    if (targets.length === 0) return { ok: false, reason: "no_targets", message: "AIで見直す提案がありません（提案数が1以上で、まだ下書きにしていない商品がありません）。" };

    // 手順5 事実を作る
    const start = run.forecastFrom ?? forecastStartOf(today);
    const facts = await buildFacts(targets, run.id, start, today);

    // 手順6・7 30品ずつ呼び、答えを保存する
    let stopped: string | null = null;
    let calls = 0;
    let judged = 0;
    for (let i = 0; i < targets.length; i += s.batchSize) {
      if (i > 0) {
        if (Date.now() - started > s.timeBudgetMs) {
          stopped = "時間がかかったため、残りは次の機会に見直します";
          break;
        }
        // 呼び出しの間にほかの機能が回数を使っていることがあるので、毎回確かめ直す(CH-15)
        const again = await usableCalls();
        if (again.calls < 1) {
          stopped = again.message;
          break;
        }
      }
      const batch = targets.slice(i, i + s.batchSize);
      const batchFacts = facts.slice(i, i + s.batchSize).map((f, j) => ({ ...f, no: j + 1 }));
      const ai = await callGeminiJson<ReplenishmentReviewAnswer>({
        featureId: "A-03",
        purpose: "replenishment_review",
        targetTable: "analysis_runs",
        targetId: run.id,
        instruction: REPLENISHMENT_REVIEW_INSTRUCTION,
        input: reviewInputText(today, start, batchFacts),
        schema: replenishmentReviewSchema,
        requestedBy: by,
        timeoutMs: s.callTimeoutMs,
      });
      calls++;
      // 1回の失敗で全体を止めない。ただし回数・設定の問題(quota・disabled)なら次も使えないので止める
      if (!ai.ok) {
        if (ai.reason === "quota" || ai.reason === "disabled") {
          stopped = ai.message;
          break;
        }
        stopped = "AIで見直せなかった商品があります（AI未判定のまま）";
        continue;
      }
      const matched = matchAnswers(batch.length, ai.data);
      judged += matched.filter(Boolean).length;
      // 送った商品はすべて書き直す(答えが無かった商品は空＝AI未判定。前の判断を残さない)
      await query(
        (sql) => sql`
          update replenishment_suggestions rs
          set ai_decision = nullif(d.decision, ''), ai_reason = nullif(d.reason, ''),
              ai_reviewed_at = case when d.decision = '' then null else now() end
          from unnest(${batch.map((t) => t.id)}::uuid[], ${matched.map((m) => m?.decision ?? "")}::text[],
                      ${matched.map((m) => m?.reason ?? "")}::text[]) as d(id, decision, reason)
          where rs.id = d.id`
      );
    }
    // 呼べる回数(上限 maxCalls・問い合わせのための残し)で見きれない商品があった
    if (!stopped && partial) stopped = "AIの回数を残すため、一部の商品だけを見直しました（残りはAI未判定）";

    // 1品も判断が入らなかったときは、回の記録を書き換えない(前の見直しの結果を残す)
    if (judged === 0) {
      return { ok: false, reason: "ai_unavailable", message: stopped ?? "AIで見直せませんでした。計算の提案のまま、内容を確かめてください。" };
    }

    // 手順8 回の記録(summary.aiReview)
    const summary: AiReviewSummary = { at: new Date().toISOString(), ...(await countDecisions(run.id)), stopped };
    await query(
      (sql) => sql`
        update analysis_runs set summary = summary || jsonb_build_object('aiReview', ${JSON.stringify(summary)}::text::jsonb)
        where id = ${run.id}`
    );
    // 手順9 未完了の「発注の提案の確認」のタスクの内容に、判断ごとの数を書き足す(失敗してもエラーにしない)
    await syncForecastTasks({ onlyOpen: true });
    return { ok: true, summary, calls, judged };
  } finally {
    // 見直し中の印を消す(失敗しても、古い印は RUNNING_STALE_MINUTES で無いものとみなす)
    try {
      await query((sql) => sql`update analysis_runs set summary = summary - 'aiReviewRunningAt' where id = ${run.id}`);
    } catch (e) {
      console.error("AIの見直し中の印を消せませんでした:", e instanceof Error ? e.message : e);
    }
  }
};

// ---- 毎朝の定期処理(00_共通設計 7.1。月曜だけ) ----

export const isAiReviewDay = (today: string): boolean => weekdayOfDateStr(today) === AI_REVIEW_SETTINGS.runWeekday;

// 結果は cron_runs の summary に残る。使えない・対象なしは失敗にしない(理由を残す)
export const runForecastAiReviewJob = async (today: string): Promise<Record<string, unknown>> => {
  const result = await runForecastAiReview(today, null, { skipIfReviewed: true });
  if (!result.ok) return { reason: result.reason, message: result.message };
  return { calls: result.calls, judged: result.judged, ...result.summary };
};
