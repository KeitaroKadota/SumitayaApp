// 1時間おきの取り込み(00_共通設計 7.1.1。2026-12-11 角田さん決定)。
// 入口は /api/cron/hourly。Vercel の定期実行(vercel.json の crons)が、日本時間 8:00〜20:00 の毎時0分に GET で呼ぶ。
// 毎朝の入口(cron.ts)の runJob をそのまま使い、処理名に時(hHH)を入れて、二重実行を cron_runs の「処理名＋日付」で防ぐ。
import { CROSSMALL_API_SYNC_JOB, isCrossmallApiConfigured, runCrossmallApiSyncJob } from "@/utils/crossmallApiSync";
import { runJob, type DailyJob, type JobResult } from "@/utils/cron";
import { todayJST } from "@/utils/jst";
import { syncExceptionTask } from "@/utils/orderExceptions";
import { RAKURAKU_SYNC_JOB, RAKURAKU_SYNC_RULES, isRakurakuApiConfigured, runRakurakuMailSyncJob } from "@/utils/rakurakuSync";
import { allocateAndSyncTask } from "@/utils/shipments";

// 【仮】動かす時間帯(日本時間。両端を含む。共通-仮-23)
export const HOURLY_RULES = { startHour: 8, endHour: 20 } as const;

// 日本時間の時(0〜23)
export const hourJST = (now: Date = new Date()): number =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "2-digit", hourCycle: "h23" }).format(now));

export const isHourlyWindow = (hour: number): boolean => hour >= HOURLY_RULES.startHour && hour <= HOURLY_RULES.endHour;

// その時の処理の表(上から順に動かす。同時には動かさない)
const hourlyJobs = (hour: number): DailyJob[] => {
  const hh = String(hour).padStart(2, "0");
  return [
    // 1. B-01 CROSS MALL の取り込み。取り込めたら、例外注文のタスクの出し直しと引当(画面の「今すぐ取り込む」と同じ。AIの備考の確認は毎朝だけ)
    {
      name: `${CROSSMALL_API_SYNC_JOB}_h${hh}`,
      feature: "B-01",
      runOn: isCrossmallApiConfigured,
      skipReason: "not_configured",
      run: async () => {
        const summary = await runCrossmallApiSyncJob();
        await syncExceptionTask();
        await allocateAndSyncTask();
        return summary;
      },
    },
    // 2. D-01 楽楽自動応対の取り込み(AI で見分けるのは5件まで)
    {
      name: `${RAKURAKU_SYNC_JOB}_h${hh}`,
      feature: "D-01",
      runOn: isRakurakuApiConfigured,
      skipReason: "not_configured",
      run: () => runRakurakuMailSyncJob(RAKURAKU_SYNC_RULES.hourlyClassifyMax),
    },
  ];
};

// 時間帯の外なら何もしない(設定の間違いへの備え)
export const runHourlyJobs = async (now: Date = new Date()): Promise<{ hour: number; results: JobResult[] | "outside_hours" }> => {
  const hour = hourJST(now);
  if (!isHourlyWindow(hour)) return { hour, results: "outside_hours" };
  const today = todayJST();
  const results: JobResult[] = [];
  for (const job of hourlyJobs(hour)) {
    results.push(await runJob(job, today));
  }
  return { hour, results };
};
