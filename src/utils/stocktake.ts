// B-04 循環棚卸の DB の読み書き(B-04 03 EV-01〜EV-03、04 CH-01〜CH-06、01 10章の最小限の版)。サーバーだけで使う。
// 権限チェックはしない(呼ぶ側の画面・操作で requireAccess("inventory") を済ませている前提)。
// 最小限の版: 差は stocktake_counts にだけ残す(B-03 の在庫の増減の記録はまだ無い)。置き場所は main だけ。
import type { AbcRank } from "@/utils/abc";
import { query, transaction } from "@/utils/db";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { addDays } from "@/utils/holidays";
import { weekdayOfDateStr } from "@/utils/jst";
import { getShipmentCounts } from "@/utils/orders";
import { STOCK_STALE_HOURS } from "@/utils/inventoryLevels";
import {
  STOCKTAKE_RULES,
  isLargeDifference,
  pickTop,
  scoreCandidates,
  type ScoreDetail,
  type StocktakeCandidate,
} from "@/utils/stocktakeScoring";
import { completeTasksBySource, createTask } from "@/utils/tasks";

// cron_runs.job_name(00_共通設計 7.1 の「B-04 循環棚卸の対象選び」)
export const STOCKTAKE_SELECTION_JOB = "stocktake_selection";
export const STOCKTAKE_ADMIN_URL = "/admin/stocktake";
export const STOCKTAKE_COUNT_URL = "/stocktake";

const SOURCE_FEATURE = "B-04";
const TASK_TYPE = "stocktake";
const LOCATION = "main";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// その日を含む週の月曜日
export const weekStartOf = (date: string): string => addDays(date, -((weekdayOfDateStr(date) + 6) % 7));

// 定期実行で動かす日か(【仮】月曜。B-04-仮-01)
export const isStocktakeDay = (today: string): boolean => weekdayOfDateStr(today) === STOCKTAKE_RULES.runWeekday;

// ---- EV-01 今週の対象を選ぶ ----

export type SelectionResult =
  | { ok: true; roundStart: string; selected: number; candidates: number }
  | { ok: false; reason: "already" | "no_candidates"; roundStart: string };

type CandidateRow = {
  product_id: string;
  product_code: string;
  abc_rank: AbcRank | null;
  quantity: number;
  days_since_counted: number | null;
};

export const runStocktakeSelection = async (today: string, by: string | null): Promise<SelectionResult> => {
  const r = STOCKTAKE_RULES;
  // 手順2 今週の月曜日・CH-01 その週の対象がまだ無い
  const roundStart = weekStartOf(today);
  const [exists] = await query(
    (sql) => sql<{ n: number }[]>`select count(*)::int as n from stocktake_counts where round_start_on = ${roundStart}`
  );
  if ((exists?.n ?? 0) > 0) return { ok: false, reason: "already", roundStart };

  // 手順3 ①② 候補: 在籍中の商品で在庫の行があり、直近28日に数えていないもの
  const rows = await query(
    (sql) => sql<CandidateRow[]>`
      select p.id as product_id, p.product_code, p.abc_rank, l.quantity,
             case when l.last_counted_at is null then null
                  else greatest(0, (now()::date - (l.last_counted_at at time zone 'Asia/Tokyo')::date))::int end as days_since_counted
      from products p join inventory_levels l on l.product_id = p.id and l.location_code = ${LOCATION}
      where p.is_active
        and (l.last_counted_at is null or l.last_counted_at < now() - make_interval(days => ${r.recentCountedDays}))`
  );
  if (rows.length === 0) return { ok: false, reason: "no_candidates", roundStart };

  // 手順4 出荷の回数(30日・90日)と、過去の棚卸の差(新しい順に最大5回)
  const sumByProduct = (list: Awaited<ReturnType<typeof getShipmentCounts>>) => {
    const m = new Map<string, number>();
    for (const s of list) if (s.productId) m.set(s.productId, (m.get(s.productId) ?? 0) + s.orderCount);
    return m;
  };
  const ship30 = sumByProduct(await getShipmentCounts(addDays(today, -(r.movementDays - 1)), today));
  const ship90 = sumByProduct(await getShipmentCounts(addDays(today, -(r.idleDays - 1)), today));
  const ids = rows.map((x) => x.product_id);
  const histRows = await query(
    (sql) => sql<{ product_id: string; book_quantity: number; counted_quantity: number }[]>`
      select product_id, book_quantity, counted_quantity from (
        select product_id, book_quantity, counted_quantity,
               row_number() over (partition by product_id order by counted_at desc) as rn
        from stocktake_counts
        where product_id = any(${ids}::uuid[]) and status <> 'planned' and book_quantity is not null
      ) h where rn <= ${r.historyRounds}`
  );
  const history = new Map<string, { book: number; counted: number }[]>();
  for (const h of histRows) {
    const list = history.get(h.product_id) ?? [];
    list.push({ book: h.book_quantity, counted: h.counted_quantity });
    history.set(h.product_id, list);
  }

  // ① 在庫0で直近90日に出荷が無い商品は外す
  const candidates: StocktakeCandidate[] = rows
    .filter((x) => !(x.quantity === 0 && (ship90.get(x.product_id) ?? 0) === 0))
    .map((x) => ({
      productId: x.product_id,
      productCode: x.product_code,
      abcRank: x.abc_rank,
      history: history.get(x.product_id) ?? [],
      orderCount: ship30.get(x.product_id) ?? 0,
      daysSinceCounted: x.days_since_counted,
    }));
  // 手順5 点数を付けて、高い順に選ぶ
  const picked = pickTop(scoreCandidates(candidates));
  if (picked.length === 0) return { ok: false, reason: "no_candidates", roundStart };

  // 手順6 予定として入れる(同時に選ばれても重複不可の制約で1回分だけ)
  const inserted = await transaction(async (tx) => {
    const res = await tx<{ id: string }[]>`
      insert into stocktake_counts (round_start_on, product_id, location_code, score, score_detail, status, created_by, updated_by)
      select ${roundStart}, t.product_id, ${LOCATION}, t.score, t.detail::jsonb, 'planned', ${by}, ${by}
      from unnest(${picked.map((p) => p.productId)}::uuid[], ${picked.map((p) => p.score)}::int[],
                  ${picked.map((p) => JSON.stringify(p.detail))}::text[]) as t(product_id, score, detail)
      on conflict (round_start_on, product_id, location_code) do nothing
      returning id`;
    return res.length;
  });
  if (inserted === 0) return { ok: false, reason: "already", roundStart };

  // 手順7 タスク(失敗しても対象は残す)
  try {
    const task = await createTask({
      type: TASK_TYPE,
      title: `今週の棚卸 ${formatQuantity(inserted)}品（${formatDateShort(roundStart)}の週）`,
      body: "エージェントが、帳簿と実物がずれやすい商品を選びました。スマホの「棚卸」から、1品ずつ数えて登録してください。",
      // 【仮】担当は在庫の増減・棚卸の権限の人(B-04-仮-07。B-04-未-01 が決まったら直す)
      assigneeFeatureKey: "inventory",
      dueDate: addDays(roundStart, r.dueOffsetDays),
      sourceFeature: SOURCE_FEATURE,
      sourceId: roundStart,
      linkUrl: STOCKTAKE_COUNT_URL,
      createdBy: by,
    });
    await query((sql) => sql`update stocktake_counts set task_id = ${task.id} where round_start_on = ${roundStart}`);
  } catch (e) {
    console.error("棚卸のタスクを出せませんでした:", e instanceof Error ? e.message : e);
  }
  return { ok: true, roundStart, selected: inserted, candidates: candidates.length };
};

// 定期実行の本体(月曜だけ。ほかの曜日は cron.ts の runOn で飛ばす)
export const runStocktakeSelectionJob = async (today: string): Promise<Record<string, unknown>> => {
  const result = await runStocktakeSelection(today, null);
  return result.ok
    ? { roundStart: result.roundStart, selected: result.selected, candidates: result.candidates }
    : { roundStart: result.roundStart, reason: result.reason };
};

// ---- G01 循環棚卸の一覧 ----

export type StocktakeStatus = "planned" | "matched" | "adjusted";
export const STOCKTAKE_STATUS_LABELS: Record<StocktakeStatus, string> = { planned: "予定", matched: "一致", adjusted: "差あり" };

export type StocktakeRow = {
  id: string;
  productCode: string;
  productName: string;
  score: number;
  detail: ScoreDetail;
  status: StocktakeStatus;
  bookQuantity: number | null;
  countedQuantity: number | null;
  difference: number | null;
  countedByName: string | null;
  countedAt: Date | null;
  note: string | null;
};

// G01 のタイル(2026-12-23 G01 の見直し): ネットの在庫のうち、一度も数えていない品数と全体の品数
export const countNeverCounted = async (): Promise<{ never: number; total: number }> => {
  const [r] = await query(
    (sql) => sql<{ never: number; total: number }[]>`
      select count(*) filter (where last_counted_at is null)::int as never, count(*)::int as total
      from inventory_levels where location_code = ${LOCATION}`
  );
  return r ?? { never: 0, total: 0 };
};

// 一番新しい回(無ければ null)と、その回の対象
export const getLatestRound = async (): Promise<{ roundStart: string; rows: StocktakeRow[] } | null> => {
  const [latest] = await query(
    (sql) => sql<{ round_start_on: string }[]>`
      select round_start_on::text as round_start_on from stocktake_counts order by round_start_on desc limit 1`
  );
  if (!latest) return null;
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        product_code: string;
        name: string;
        score: number;
        score_detail: ScoreDetail;
        status: StocktakeStatus;
        book_quantity: number | null;
        counted_quantity: number | null;
        difference: number | null;
        counted_by_name: string | null;
        counted_at: Date | null;
        note: string | null;
      }[]
    >`
      select s.id, p.product_code, p.name, s.score, s.score_detail, s.status, s.book_quantity, s.counted_quantity, s.difference,
             case when e.id is null then null else e.last_name || ' ' || e.first_name end as counted_by_name, s.counted_at, s.note
      from stocktake_counts s join products p on p.id = s.product_id left join employees e on e.id = s.counted_by
      where s.round_start_on = ${latest.round_start_on}
      order by s.score desc, p.product_code`
  );
  return {
    roundStart: latest.round_start_on,
    rows: rows.map((x) => ({
      id: x.id,
      productCode: x.product_code,
      productName: x.name,
      score: x.score,
      detail: x.score_detail,
      status: x.status,
      bookQuantity: x.book_quantity,
      countedQuantity: x.counted_quantity,
      difference: x.difference,
      countedByName: x.counted_by_name,
      countedAt: x.counted_at,
      note: x.note,
    })),
  };
};

// ---- G02 数える(帳簿の数は返さない。CH-03) ----

export type CountItem = {
  id: string;
  roundStart: string;
  productCode: string;
  productName: string;
  status: StocktakeStatus;
  // 出荷待ち(引当済み)の数(CSVにあれば)
  allocatedQuantity: number | null;
  // 在庫の時点が24時間より古いか
  stockStale: boolean;
  stockSyncedAt: Date | null;
};

// 予定の対象(過去の週の予定も含む。CH-02)と、一番新しい回で数え終わった対象
export const listCountItems = async (): Promise<{ planned: CountItem[]; done: CountItem[] }> => {
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        round_start_on: string;
        product_code: string;
        name: string;
        status: StocktakeStatus;
        allocated_quantity: number | null;
        synced_at: Date | null;
      }[]
    >`
      select s.id, s.round_start_on::text as round_start_on, p.product_code, p.name, s.status, l.allocated_quantity, l.synced_at
      from stocktake_counts s
      join products p on p.id = s.product_id
      left join inventory_levels l on l.product_id = s.product_id and l.location_code = s.location_code
      where s.status = 'planned'
         or s.round_start_on = (select max(round_start_on) from stocktake_counts)
      order by s.status = 'planned' desc, s.round_start_on, s.score desc, p.product_code`
  );
  const staleBefore = Date.now() - STOCK_STALE_HOURS * 60 * 60 * 1000;
  const items = rows.map((x) => ({
    id: x.id,
    roundStart: x.round_start_on,
    productCode: x.product_code,
    productName: x.name,
    status: x.status,
    allocatedQuantity: x.allocated_quantity,
    stockStale: !x.synced_at || x.synced_at.getTime() < staleBefore,
    stockSyncedAt: x.synced_at,
  }));
  return { planned: items.filter((i) => i.status === "planned"), done: items.filter((i) => i.status !== "planned") };
};

// ホームのタイルの件数(予定の残り)
export const countPlannedStocktake = async (): Promise<number> => {
  const [row] = await query((sql) => sql<{ n: number }[]>`select count(*)::int as n from stocktake_counts where status = 'planned'`);
  return row?.n ?? 0;
};

// ---- EV-03 「この数で登録する」 ----

export type RecordCountResult =
  | { ok: true; status: "matched" | "adjusted" }
  | { ok: false; reason: "not_found" | "already" | "confirm" };

export const STOCKTAKE_COUNT_MAX = 99_999;
export const STOCKTAKE_NOTE_MAX = 500;

export const recordStocktakeCount = async (
  id: string,
  counted: number,
  note: string | null,
  force: boolean,
  by: string
): Promise<RecordCountResult> => {
  if (!UUID_PATTERN.test(id)) return { ok: false, reason: "not_found" };
  const result = await transaction(async (tx) => {
    // CH-02 予定のままか(行を押さえて、同時に2人が登録しても1回だけ)
    const [row] = await tx<{ id: string; product_id: string; location_code: string; round_start_on: string; status: string; note: string | null }[]>`
      select id, product_id, location_code, round_start_on::text as round_start_on, status, note
      from stocktake_counts where id = ${id} for update`;
    if (!row) return { ok: false, reason: "not_found" } as const;
    if (row.status !== "planned") return { ok: false, reason: "already" } as const;

    // 手順3 その時点の帳簿の数(在庫の行が無ければ 0、メモに「帳簿なし」)
    const [level] = await tx<{ quantity: number; synced_at: Date }[]>`
      select quantity, synced_at from inventory_levels where product_id = ${row.product_id} and location_code = ${row.location_code}`;
    const book = level?.quantity ?? 0;
    // CH-06 差が大きいときは確認を求める(帳簿の数は返さない)
    if (!force && isLargeDifference(book, counted)) return { ok: false, reason: "confirm" } as const;

    const difference = counted - book;
    const status = difference === 0 ? "matched" : "adjusted";
    const fullNote = [level ? null : "帳簿なし", note].filter(Boolean).join("／") || null;
    // 手順4 数えた結果(最小限の版: 差はここにだけ残す。B-04 01 10章)
    await tx`
      update stocktake_counts set
        status = ${status}, book_quantity = ${book}, book_synced_at = ${level?.synced_at ?? null},
        counted_quantity = ${counted}, difference = ${difference}, counted_by = ${by}, counted_at = now(),
        note = ${fullNote}, updated_by = ${by}
      where id = ${id}`;
    // 手順6 最後に数えた日時
    await tx`update inventory_levels set last_counted_at = now() where product_id = ${row.product_id} and location_code = ${row.location_code}`;
    return { ok: true, status, roundStart: row.round_start_on } as const;
  });
  if (!result.ok) return result;

  // 手順7 その回が全部済んだらタスクを完了にする(失敗しても数えた結果は残す)
  try {
    const [left] = await query(
      (sql) => sql<{ n: number }[]>`
        select count(*)::int as n from stocktake_counts where round_start_on = ${result.roundStart} and status = 'planned'`
    );
    if ((left?.n ?? 0) === 0) await completeTasksBySource(SOURCE_FEATURE, result.roundStart, { types: [TASK_TYPE], note: "全部数えました" });
  } catch (e) {
    console.error("棚卸のタスクを完了にできませんでした:", e instanceof Error ? e.message : e);
  }
  return { ok: true, status: result.status };
};
