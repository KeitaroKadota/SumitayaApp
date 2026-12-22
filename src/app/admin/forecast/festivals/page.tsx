import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { festivalCategoryOptions, getFestival, listFestivals } from "@/utils/festivals";
import { formatDateShort } from "@/utils/format";
import { addDays } from "@/utils/salesPeriod";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { todayJST } from "@/utils/jst";
import { Alert } from "@/components/Alert";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { Modal } from "@/components/Modal";
import { deleteFestivalAction, saveFestivalAction } from "./actions";
import { FestivalForm } from "./FestivalForm";
import { FestivalYearChart } from "./FestivalYearChart";

const BASE = "/admin/forecast/festivals";

// G03 祭礼カレンダー(A-03 EV-05)。追加・編集は小窓(?new=1・?edit=ID)
export default async function FestivalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await requireAccess("sales", BASE);
  const yearParam = Number(params.year);
  const year = Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100 ? yearParam : Number(todayJST().slice(0, 4));
  const yearUrl = (y: number) => `${BASE}?year=${y}`;

  const today = todayJST();
  const nextYear = Number(today.slice(0, 4)) + 1;
  const [festivals, upcoming, nextYearList] = await Promise.all([
    listFestivals(`${year}-01-01`, `${year}-12-31`),
    listFestivals(today, addDays(today, 400)),
    listFestivals(`${nextYear}-01-01`, `${nextYear}-12-31`),
  ]);
  // 次に売れ始める(または売れ始めている)祭り: 今日以降に初日がある、開催する祭りのうち最初のもの
  const next = upcoming.find((f) => f.isHeld) ?? null;
  const nextLead = next ? addDays(next.startDate, -next.influenceDaysBefore) : null;
  const cancelled = festivals.filter((f) => !f.isHeld).length;
  const categories = festivalCategoryOptions();
  const categoryLabel = (codes: string[]) =>
    codes.length === 0 ? "すべて" : codes.map((c) => categories.find((o) => o.value === c)?.label ?? c).join("・");

  const editId = typeof params.edit === "string" ? params.edit : null;
  const editing = editId ? await getFestival(editId) : null;
  const isNew = params.new === "1";
  const initial = editing
    ? {
        series_key: editing.seriesKey,
        name: editing.name,
        start_date: editing.startDate,
        end_date: editing.endDate,
        region: editing.region ?? "",
        category_codes: editing.categoryCodes.join(","),
        influence_days_before: String(editing.influenceDaysBefore),
        influence_days_after: String(editing.influenceDaysAfter),
        adjust_factor: editing.adjustFactor.toFixed(2),
        is_held: editing.isHeld ? "1" : "",
        note: editing.note ?? "",
      }
    : {
        // 【仮】売れ始めの既定 28日前(00_仮決め一覧 A-03-仮-02)
        series_key: "",
        name: "",
        start_date: "",
        end_date: "",
        region: "",
        category_codes: "",
        influence_days_before: "28",
        influence_days_after: "0",
        adjust_factor: "1.00",
        is_held: "1",
        note: "",
      };
  const saved = params.saved === "1" ? "保存しました。次に予測を計算したときから使われます。" : params.saved === "deleted" ? "削除しました。" : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">祭礼カレンダー</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={`${yearUrl(year)}&new=1`} variant="primary">
            祭礼を追加
          </LinkButton>
          <LinkButton href="/admin/forecast">予測と発注の提案へ</LinkButton>
        </div>
      </div>
      {saved && <Alert tone="success">{saved}</Alert>}
      {params.same_year === "1" && <Alert tone="warning">同じつなぐ名前の祭礼が、同じ年にもう1件あります（年に2回ある祭りなら、そのままで大丈夫です）。</Alert>}

      {/* タイル: その年の件数・次に売れ始める祭り・来年の登録 */}
      <div className="flex flex-wrap gap-3">
        <Stat label={`${year}年の祭礼`} value={`${festivals.length}件`} sub={`中止 ${cancelled}件`} />
        <Stat
          label="次に売れ始める祭り"
          value={next ? next.name : "なし"}
          sub={
            next && nextLead
              ? `${formatDateShort(next.startDate)}〜。${nextLead <= today ? "もう売れ始めの期間です" : `売れ始め ${formatDateShort(nextLead)} から`}`
              : "これからの祭りが登録されていません"
          }
        />
        <Stat
          label={`${nextYear}年の登録`}
          value={`${nextYearList.length}件`}
          sub={nextYearList.length === 0 ? "予測は12週先まで見ます。早めに日程を入れてください" : "登録があります"}
          warn={nextYearList.length === 0}
        />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="bg-primary px-5 py-3 font-bold text-white">{year}年の祭礼</h2>
        <div className="flex flex-col gap-4 px-5 py-4">
          <nav aria-label="年の切り替え" className="inline-flex self-start overflow-hidden rounded-md border border-line-strong text-sm tabular-nums">
            <Link href={yearUrl(year - 1)} className="inline-flex min-h-10 items-center px-3 text-primary hover:bg-primary-soft">
              ‹ {year - 1}年
            </Link>
            <span className="inline-flex min-h-10 items-center bg-primary px-4 font-bold text-white">{year}年</span>
            <Link href={yearUrl(year + 1)} className="inline-flex min-h-10 items-center border-l border-line-strong px-3 text-primary hover:bg-primary-soft">
              {year + 1}年 ›
            </Link>
          </nav>

          {festivals.length === 0 ? (
            <EmptyState message="この年の祭礼はまだありません。「祭礼を追加」から登録してください。" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <FestivalYearChart
                  year={year}
                  today={today}
                  festivals={festivals.map((f) => ({
                    id: f.id,
                    name: f.name,
                    startDate: f.startDate,
                    endDate: f.endDate,
                    influenceDaysBefore: f.influenceDaysBefore,
                    influenceDaysAfter: f.influenceDaysAfter,
                    isHeld: f.isHeld,
                    editHref: `${yearUrl(year)}&edit=${f.id}`,
                  }))}
                />
              </div>
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>名前</th>
                      <th className={TABLE_HEAD_CELL}>地域</th>
                      <th className={TABLE_HEAD_CELL}>日程</th>
                      <th className={TABLE_HEAD_CELL}>売れ始め</th>
                      <th className={TABLE_HEAD_CELL}>対象の分類</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>倍率</th>
                      <th className={TABLE_HEAD_CELL}>開催</th>
                      <th className={TABLE_HEAD_CELL}>
                        <span className="sr-only">操作</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {festivals.map((f) => (
                      <tr key={f.id} className={TABLE_BODY_ROW}>
                        <td className="px-3 py-2">
                          <span className="font-bold">{f.name}</span>
                          {f.seriesKey !== f.name && <span className="block text-xs text-ink-muted">つなぐ名前: {f.seriesKey}</span>}
                        </td>
                        <td className="px-3 py-2">{f.region ?? "−"}</td>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                          {formatDateShort(f.startDate)}〜{formatDateShort(f.endDate)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                          {formatDateShort(addDays(f.startDate, -f.influenceDaysBefore))} から（{f.influenceDaysBefore}日前）
                        </td>
                        <td className="px-3 py-2">{categoryLabel(f.categoryCodes)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{f.adjustFactor.toFixed(2)}</td>
                        <td className="px-3 py-2">
                          {f.isHeld ? "○" : <span className="rounded-full bg-[#EEEDEA] px-2 py-0.5 text-xs font-bold text-ink-muted">中止</span>}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-2">
                            <LinkButton href={`${yearUrl(year)}&edit=${f.id}`}>編集</LinkButton>
                            <form action={deleteFestivalAction.bind(null, f.id)}>
                              <ConfirmSubmitButton
                                variant="secondary"
                                pendingText="削除中…"
                                confirmMessage={`「${f.name}」を削除してよいですか？次に予測を計算したときから使われなくなります。`}
                              >
                                削除
                              </ConfirmSubmitButton>
                            </form>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>

      {(isNew || editing) && (
        <Modal title={editing ? "祭礼の編集" : "祭礼の追加"} closeHref={yearUrl(year)}>
          <FestivalForm
            key={editing?.id ?? "new"}
            action={saveFestivalAction.bind(null, editing?.id ?? null)}
            initial={initial}
            categories={categories}
            closeHref={yearUrl(year)}
          />
        </Modal>
      )}
    </div>
  );
}

// 数字のタイル(warn のときは黄色。発注の一覧と同じ形)
function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`}>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
