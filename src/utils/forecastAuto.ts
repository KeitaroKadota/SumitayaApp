// A-03 予測の自動計算と、発注の提案・工場で作る候補のタスク(A-03 01 12章。0.5 補助金対応)。サーバーだけで使う。
// - 毎朝の定期処理(/api/cron/daily。src/utils/cron.ts の DAILY_JOBS)から runForecastAuto を呼ぶ。
// - 前の予測の計算より後に、売上・在庫の取り込みが登録されていたときだけ計算する(【仮】A-03-仮-17)。
// - 計算の後(定期処理でも画面の「予測を計算する」でも)、syncForecastTasks でタスクを出し直す。
import { query } from "@/utils/db";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { runForecast } from "@/utils/forecastServer";
import { completeTasksBySource, createTask } from "@/utils/tasks";

// cron_runs.job_name(00_共通設計 7.1 の「A-03 予測の自動計算」)
export const FORECAST_AUTO_JOB = "forecast_auto";

const SOURCE_FEATURE = "A-03";
// 新しいデータとみなす取り込みの種類(売上と、在庫数)
// 2026-12-14: 店舗の在庫(store_stock)も足した(予測の在庫数は店舗＋ネットの合計。A-03-仮-18)
const TRIGGER_IMPORT_KINDS = ["sales_pos", "sales_crossmall", "crossmall_stock", "store_stock"];
// タスクの内容に書く商品の数
const TASK_TOP_ITEMS = 5;

const TASKS = {
  purchase: {
    type: "order_suggestion",
    sourceId: "purchase",
    title: (n: number, date: string) => `【発注の提案】発注が要りそうな商品が ${formatQuantity(n)} 品あります（${date} の予測）`,
    linkUrl: "/admin/forecast?tab=purchase",
  },
  production: {
    type: "production_suggestion",
    sourceId: "production",
    title: (n: number, date: string) => `【工場で作る候補】${formatQuantity(n)} 品あります（${date} の予測）`,
    linkUrl: "/admin/forecast?tab=production",
  },
} as const;

// 前の予測の計算より後に、売上・在庫の取り込みが登録されているか(予測がまだ1回も無ければ、取り込みがあれば true)
export const hasNewDataSinceLastForecast = async (): Promise<boolean> => {
  const [row] = await query(
    (sql) => sql<{ has_new: boolean }[]>`
      select exists (
        select 1 from import_batches b
        where b.status = 'applied' and b.kind = any(${TRIGGER_IMPORT_KINDS}::text[])
          and b.applied_at > coalesce((select max(created_at) from analysis_runs where kind = 'forecast'), '-infinity'::timestamptz)
      ) as has_new`
  );
  return row?.has_new ?? false;
};

type SuggestionRow = { destination: "purchase" | "production"; product_code: string; name: string; suggested_qty: number };

// 一番新しい予測の回の提案から、発注の提案・工場で作る候補のタスクを出し直す。0品なら未完了のタスクを完了にする。
// 失敗してもエラーにしない(予測の結果は残っているため)。出した・閉じた数を返す
export const syncForecastTasks = async (): Promise<{ purchase: number; production: number }> => {
  const counts = { purchase: 0, production: 0 };
  try {
    const [run] = await query(
      (sql) => sql<{ id: string; created_at: Date }[]>`
        select id, created_at from analysis_runs where kind = 'forecast' order by created_at desc limit 1`
    );
    if (!run) return counts;
    const rows = await query(
      (sql) => sql<SuggestionRow[]>`
        select s.destination, p.product_code, p.name, s.suggested_qty
        from replenishment_suggestions s join products p on p.id = s.product_id
        where s.run_id = ${run.id} and s.suggested_qty > 0 and s.destination in ('purchase', 'production')
        order by s.suggested_qty desc, p.product_code`
    );
    const date = formatDateShort(run.created_at);
    for (const key of ["purchase", "production"] as const) {
      const def = TASKS[key];
      const items = rows.filter((r) => r.destination === key);
      counts[key] = items.length;
      if (items.length === 0) {
        await completeTasksBySource(SOURCE_FEATURE, def.sourceId, { types: [def.type], note: "次の予測で対象が0品になりました" });
        continue;
      }
      const top = items.slice(0, TASK_TOP_ITEMS).map((r) => `・${r.product_code} ${r.name}：${formatQuantity(r.suggested_qty)}`);
      const rest = items.length > TASK_TOP_ITEMS ? [`ほか ${formatQuantity(items.length - TASK_TOP_ITEMS)} 品`] : [];
      await createTask({
        type: def.type,
        title: def.title(items.length, date),
        body: ["予測と在庫から、エージェントが次の商品を選びました（提案数の多い順）。", ...top, ...rest, "", "画面で内容を確かめ、発注の下書きを作ってください。"].join("\n"),
        // 【仮】工場で作る候補も、A-04 ができるまでは売上・予測の権限の人(社長)あて(A-03 01 12.2)
        assigneeFeatureKey: "sales",
        sourceFeature: SOURCE_FEATURE,
        sourceId: def.sourceId,
        linkUrl: def.linkUrl,
      });
    }
  } catch (e) {
    console.error("発注の提案のタスクを出せませんでした:", e instanceof Error ? e.message : e);
  }
  return counts;
};

// 毎朝の定期処理の本体。結果は cron_runs の summary に残る
export const runForecastAuto = async (today: string): Promise<Record<string, unknown>> => {
  if (!(await hasNewDataSinceLastForecast())) return { reason: "no_new_data" };
  const result = await runForecast(today, null);
  if (!result.ok) return { reason: "not_calculated", error: result.error };
  const tasks = await syncForecastTasks();
  return { products: result.products, needOrder: result.needOrder, production: result.production, failed: result.failed, tasks };
};
