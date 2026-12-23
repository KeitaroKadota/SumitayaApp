import { requireAccess } from "@/utils/auth";
import { formatDateShort } from "@/utils/format";
import { yearHolidayCandidates } from "@/utils/holidays";
import { HOLIDAY_KINDS } from "@/utils/masterRules";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { BandCard, ChipLinks, StatRow, StatTile, TwoColumn } from "@/components/MasterParts";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { addHoliday, deleteHolidayAction, generateYearHolidays, saveHoliday } from "./actions";
import { existingDatesOfYear, listHolidays } from "./holidayData";
import { HolidayAddForm, HolidayEditButton } from "./HolidayForms";
import { holidaysUrl, MAX_YEAR, MIN_YEAR, parseYear } from "./holidayYear";

// G11 祝日・休業日(CMN-02 EV-17〜EV-21)
export default async function HolidaysPage({ searchParams }: PageProps<"/admin/holidays">) {
  const params = await searchParams;
  const year = parseYear(params.year);
  await requireAccess("holidays", holidaysUrl(year));
  const monthParam = Number(params.month);
  const month = Number.isInteger(monthParam) && monthParam >= 1 && monthParam <= 12 ? monthParam : null;

  const [holidays, existing] = [await listHolidays(year, month), await existingDatesOfYear(year)];
  // タイルと月の札の数(2026-12-23 マスタの見直し)。その年の全部から数える
  const yearAll = month ? await listHolidays(year, null) : holidays;
  const countOf = (pred: (h: (typeof yearAll)[number]) => boolean) => yearAll.filter(pred).length;
  const monthOf = (date: string) => Number(date.slice(5, 7));

  // 「この年の休日を作る」で作る件数(すでにある日は作らない。CH-28)。確認のダイアログに出す
  const candidates = yearHolidayCandidates(year).filter((c) => !existing.has(c.date));
  const nationalCount = candidates.filter((c) => c.kind === "national").length;
  const regularCount = candidates.filter((c) => c.kind === "regular").length;
  const generateConfirm = `${year}年の祝日 ${nationalCount} 日と定休日（水・木）${regularCount} 日を作ってよいですか？すでにある日は変えません。`;

  const created = typeof params.created === "string" ? params.created : null;
  const saved = params.saved === "1" ? "保存しました。" : params.saved === "deleted" ? "削除しました。" : null;

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 マスタの見直し: 年送り・タイル・月の札・共通の表、右の脇に休業日の追加 */}
      <PageHeading title="祝日・休業日">
        <form action={generateYearHolidays.bind(null, year)}>
          <ConfirmSubmitButton variant="primary" confirmMessage={generateConfirm} pendingText="作成中…" disabled={candidates.length === 0}>
            この年の休日を作る
          </ConfirmSubmitButton>
        </form>
        <span className="text-xs text-ink-muted">
          {candidates.length === 0 ? "この年の祝日と定休日は、すべて作ってあります。" : "祝日と定休日（水・木）を一括で作ります。"}
        </span>
      </PageHeading>
      <nav aria-label="年の切り替え" className="flex flex-wrap items-center gap-2">
        {year > MIN_YEAR && <LinkButton href={holidaysUrl(year - 1)}>‹ {year - 1}年</LinkButton>}
        <span className="px-2 text-lg font-bold tabular-nums">{year}年</span>
        {year < MAX_YEAR && <LinkButton href={holidaysUrl(year + 1)}>{year + 1}年 ›</LinkButton>}
      </nav>

      {created !== null && <Alert tone="success">{created}件を作りました。すでにあった日は変えていません。</Alert>}
      {saved && <Alert tone="success">{saved}</Alert>}

      <StatRow>
        <StatTile label="祝日" value={`${countOf((h) => h.kind === "national")}日`} sub={`うち営業する日 ${countOf((h) => h.kind === "national" && !h.isClosed)}日`} />
        <StatTile label="定休日（水・木）" value={`${countOf((h) => h.kind === "regular")}日`} sub={`うち臨時営業 ${countOf((h) => h.kind === "regular" && !h.isClosed)}日`} />
        <StatTile label="臨時休業" value={`${countOf((h) => h.kind === "temporary" && h.isClosed)}日`} sub="年末年始・棚卸など" />
        <StatTile label="店が休みの日" value={`${countOf((h) => h.isClosed)}日`} sub="勤怠・シフト・休日出勤の判定に使います" />
      </StatRow>

      <TwoColumn
        main={
          <BandCard title={`${year}年の休日`} right="変更・削除は行の右のボタン">
            <ChipLinks
              label="月で絞り込む"
              caption="月"
              current={month ? String(month) : ""}
              chips={[
                { key: "", label: "すべて", href: holidaysUrl(year), count: yearAll.length },
                ...Array.from({ length: 12 }, (_, i) => ({
                  key: String(i + 1),
                  label: `${i + 1}月`,
                  href: holidaysUrl(year, `&month=${i + 1}`),
                  count: yearAll.filter((h) => monthOf(h.date) === i + 1).length,
                })),
              ]}
            />
            {holidays.length === 0 ? (
              <EmptyState message={month ? "この月の休日はありません。" : "この年の休日はまだありません。"} />
            ) : (
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>日付</th>
                      <th className={TABLE_HEAD_CELL}>名前</th>
                      <th className={TABLE_HEAD_CELL}>種別</th>
                      <th className={TABLE_HEAD_CELL}>店は</th>
                      <th className={TABLE_HEAD_CELL}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {holidays.map((h) => {
                      // 休業日は「休」、祝日で営業する日は「祝」の文字を付ける(色だけにしない)
                      const mark = h.isClosed ? "休" : h.kind === "national" ? "祝" : "";
                      const dateLabel = formatDateShort(h.date);
                      const auto = h.kind === "national" || h.kind === "regular";
                      return (
                        <tr key={h.id} className={TABLE_BODY_ROW}>
                          <td className="px-3 py-2 tabular-nums">
                            {dateLabel}
                            {mark && <span className="ml-1 font-bold">{mark}</span>}
                          </td>
                          <td className="px-3 py-2">
                            {h.name}
                            {h.note && <span className="ml-2 text-xs text-ink-muted">{h.note}</span>}
                          </td>
                          <td className="px-3 py-2">{HOLIDAY_KINDS[h.kind]}</td>
                          <td className="px-3 py-2">{h.isClosed ? <Badge tone="danger">休み</Badge> : <Badge tone="success">営業</Badge>}</td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap gap-2">
                              <HolidayEditButton label={dateLabel} holiday={h} action={saveHoliday.bind(null, h.id)} />
                              <form action={deleteHolidayAction.bind(null, h.id)}>
                                <ConfirmSubmitButton
                                  variant="secondary"
                                  pendingText="削除中…"
                                  confirmMessage={
                                    auto
                                      ? "自動で作った日です。営業にするなら『変更する』をお使いください。削除してよいですか？"
                                      : `${dateLabel}の「${h.name}」を削除してよいですか？`
                                  }
                                >
                                  削除する
                                </ConfirmSubmitButton>
                              </form>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </BandCard>
        }
        aside={
          <>
            <HolidayAddForm action={addHoliday.bind(null, year)} />
            <BandCard title="この画面について">
              <p className="text-sm text-ink-muted">
                休みの日は、勤怠のチェック・シフトのまとめて入力・給与CSVの休日出勤・在庫の問い合わせへの回答（お届けの目安）などで使います。祝日に店を開けるときは、その行の「変更する」で営業にします。
              </p>
            </BandCard>
          </>
        }
      />
    </div>
  );
}