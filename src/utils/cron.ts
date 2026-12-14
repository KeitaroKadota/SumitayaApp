// 定期実行(cron)の外枠(CMN-03 03 の 0.6、01 7.3、00_共通設計 7.1)。
// 入口は /api/cron/daily の1つだけ。毎朝7:00(日本時間)に、下の処理の表を上から順に1つずつ動かす。
// みるきーの src/app/api/cron/* の外枠(CRON_SECRET の確認・結果の記録・二重実行の防止)を参考にし、
// 二重実行の防止はシートの代わりに cron_runs の重複不可の制約で行う。
import { ATTENDANCE_CHECK_JOB, runAttendanceCheck } from "@/utils/attendanceCron";
import { CROSSMALL_API_SYNC_JOB, isCrossmallApiConfigured, runCrossmallApiSyncJob } from "@/utils/crossmallApiSync";
import { query } from "@/utils/db";
import { FORECAST_AI_REVIEW_JOB, isAiReviewDay, runForecastAiReviewJob } from "@/utils/forecastAiReview";
import { FORECAST_AUTO_JOB, runForecastAuto } from "@/utils/forecastAuto";
import { todayJST } from "@/utils/jst";
import { LEAD_FOLLOW_JOB, runLeadFollowJob } from "@/utils/leads";
import { ORDER_EXCEPTIONS_CHECK_JOB, runOrderExceptionsCheck } from "@/utils/orderNoteAi";
import { PRODUCTION_DRAFTS_JOB, runProductionDraftsJob } from "@/utils/productionOrders";
import { RAKURAKU_SYNC_JOB, isRakurakuApiConfigured, runRakurakuMailSyncJob } from "@/utils/rakurakuSync";
import { SHIPMENT_ALLOCATION_JOB, runShipmentAllocationJob } from "@/utils/shipments";
import { STOCKTAKE_SELECTION_JOB, isStocktakeDay, runStocktakeSelectionJob } from "@/utils/stocktake";
import { runTaskDigest, taskDigestRunsOn } from "@/utils/taskDigest";

export type DailyJob = {
  // 処理の名前(cron_runs.job_name。英小文字・数字・_)
  name: string;
  // 機能ID
  feature: string;
  // 動かす日か。false の日は動かさず skipped で残す。skipReason は summary に入れる理由
  runOn?: (today: string) => boolean | Promise<boolean>;
  skipReason?: string;
  // 処理の中身。戻り値は cron_runs.summary に入れる(件数など)
  run: (today: string) => Promise<Record<string, unknown>>;
};

export type JobResult = {
  name: string;
  // already: 今日はもう動いた(CH-15)
  result: "already" | "succeeded" | "failed" | "skipped";
  summary?: Record<string, unknown>;
  error?: string;
};

const ERROR_MAX = 500;

// 各機能の定期処理(まとめ通知より前に動かすもの)。足すときは 00_共通設計 7.1 と CMN-03 01 7.3 の表にも足す。
const JOBS_BEFORE_DIGEST: DailyJob[] = [
  // 1番目: E-02 勤怠のチェック(前の日まで。その日の異常のタスクをまとめ通知に載せるため先に動かす。E-02 03 EV-12)
  { name: ATTENDANCE_CHECK_JOB, feature: "E-02", run: runAttendanceCheck },
  // 2番目: B-04 循環棚卸の対象選び(【仮】月曜だけ。B-04 03 EV-01、01 10章)
  {
    name: STOCKTAKE_SELECTION_JOB,
    feature: "B-04",
    runOn: isStocktakeDay,
    skipReason: "not_run_day",
    run: runStocktakeSelectionJob,
  },
  // 2番目の続き: B-01 CROSS MALL の API で注文・在庫を取り込む(B-02 の調べ直し・引当より前。B-01 03 EV-09。2026-12-01 追加)。
  // API のキーが無い間(未接続)は動かさず skipped
  {
    name: CROSSMALL_API_SYNC_JOB,
    feature: "B-01",
    runOn: isCrossmallApiConfigured,
    skipReason: "not_configured",
    run: runCrossmallApiSyncJob,
  },
  // 3番目: B-02 例外注文の調べ直し・AIによる備考の確認・タスクの出し直し(B-02 01 9.3。2026-11-25 追加)
  { name: ORDER_EXCEPTIONS_CHECK_JOB, feature: "B-02", run: () => runOrderExceptionsCheck() },
  // 3番目の続き: B-02 在庫の引当・出荷指示の下書きとタスク(例外の調べ直しの後。B-02 01 10章。2026-12-01 追加)
  { name: SHIPMENT_ALLOCATION_JOB, feature: "B-02", run: runShipmentAllocationJob },
  // 4番目: A-03 予測の自動計算(新しい売上・在庫が取り込まれていた日だけ。A-03 01 12.1。2026-11-25 追加)
  { name: FORECAST_AUTO_JOB, feature: "A-03", run: runForecastAuto },
  // 5番目: A-04 製造指示の下書きの自動作成(工場で作る候補・受注した特注から。予測のすぐ後。A-04 01 7章。2026-12-01 追加)
  { name: PRODUCTION_DRAFTS_JOB, feature: "A-04", run: runProductionDraftsJob },
  // 6番目: D-05 見込み顧客の更新(特注の案件からの登録・見込み度の計算し直し)とフォローのタスク(D-05 03 EV-02。2026-12-01 追加)
  { name: LEAD_FOLLOW_JOB, feature: "D-05", run: runLeadFollowJob },
  // 6番目の続き: D-01 楽楽自動応対の API での問い合わせの取り込みと AI での見分け(D-01 03 EV-16。2026-12-11 追加)。
  // API の設定が無い間(未接続)は動かさず skipped
  {
    name: RAKURAKU_SYNC_JOB,
    feature: "D-01",
    runOn: isRakurakuApiConfigured,
    skipReason: "not_configured",
    run: () => runRakurakuMailSyncJob(),
  },
  // 7番目: A-03 AIによる発注の提案の見直し(【仮】月曜だけ。A-03 01 13章・03 EV-18。2026-12-14 追加)。
  // 予測の自動計算(4番目)の後、問い合わせの取り込み(D-01)の後に動かす(AIの回数を問い合わせに先に使うため)。
  // その回をもう見直していれば呼ばない。AIの回数が少ないときは呼ばない(summary に理由)
  {
    name: FORECAST_AI_REVIEW_JOB,
    feature: "A-03",
    runOn: isAiReviewDay,
    skipReason: "not_run_day",
    run: runForecastAiReviewJob,
  },
];

// 最後は必ず毎朝のまとめ通知(その日のチェックで出たタスクもまとめに入れるため)
const TASK_DIGEST_JOB: DailyJob = {
  name: "task_digest",
  feature: "CMN-03",
  runOn: taskDigestRunsOn,
  skipReason: "closed_day",
  run: runTaskDigest,
};

export const DAILY_JOBS: readonly DailyJob[] = [...JOBS_BEFORE_DIGEST, TASK_DIGEST_JOB];

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, ERROR_MAX);

// 1つの処理を動かす。例外は外に出さない(次の処理を止めないため)
export const runJob = async (job: DailyJob, today: string = todayJST()): Promise<JobResult> => {
  let runId: string;
  try {
    // 手順1 CH-15: 今日の行を作れなければ(もうある)動かさない
    const rows = await query(
      (sql) => sql<{ id: string }[]>`
        insert into cron_runs (job_name, run_on, status) values (${job.name}, ${today}, 'running')
        on conflict (job_name, run_on) do nothing
        returning id`
    );
    if (rows.length === 0) return { name: job.name, result: "already" };
    runId = rows[0].id;
  } catch (e) {
    // 記録を作れない(DBにつながらないなど)ときは動かさない
    console.error(`定期実行 ${job.name} を始められませんでした:`, errorText(e));
    return { name: job.name, result: "failed", error: errorText(e) };
  }

  const finish = async (status: "succeeded" | "failed" | "skipped", summary: Record<string, unknown> | null, error: string | null) => {
    try {
      await query(
        (sql) => sql`
          update cron_runs
          set status = ${status}, finished_at = now(), summary = ${summary ? JSON.stringify(summary) : null}::text::jsonb, error = ${error}
          where id = ${runId}`
      );
    } catch (e) {
      console.error(`定期実行 ${job.name} の記録を書けませんでした:`, errorText(e));
    }
  };

  try {
    // 手順3: 動かす日でなければ skipped
    if (job.runOn && !(await job.runOn(today))) {
      const summary = { reason: job.skipReason ?? "not_run_day" };
      await finish("skipped", summary, null);
      return { name: job.name, result: "skipped", summary };
    }
    // 手順4
    const summary = await job.run(today);
    await finish("succeeded", summary, null);
    return { name: job.name, result: "succeeded", summary };
  } catch (e) {
    // 手順5
    const error = errorText(e);
    console.error(`定期実行 ${job.name} が失敗しました:`, error);
    await finish("failed", null, error);
    return { name: job.name, result: "failed", error };
  }
};

// 処理の表を上から順に動かす(同時には動かさない。DB の接続1本の決まりのため)
export const runDailyJobs = async (): Promise<JobResult[]> => {
  const today = todayJST();
  const results: JobResult[] = [];
  for (const job of DAILY_JOBS) {
    results.push(await runJob(job, today));
  }
  return results;
};
