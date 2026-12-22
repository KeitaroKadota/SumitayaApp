// G02「ネットの売上の切替日」(A-01 02 の G02 の追記・03 EV-10。2026-12-14)。
// 切替日から後(当日を含む)のネットの売上は B-01 の受注から自動で積み上げ、前は CROSS MALL の受注CSVの取り込みで入れる。
import { Alert } from "@/components/Alert";
import { Field } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { getSalesSettings } from "@/utils/appSettings";
import { formatDate } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { saveCutoverDate } from "./cutoverActions";
import { CUTOVER_ERRORS } from "./cutoverMessages";

// ?cutover=done:日付:日数:積み上げなかった組 / error:番号
function CutoverResult({ value }: { value?: string }) {
  if (!value) return null;
  const [kind, ...rest] = value.split(":");
  if (kind === "error") {
    const msg = CUTOVER_ERRORS[Number(rest[0])] ?? CUTOVER_ERRORS[3];
    return <Alert tone="error">{msg}</Alert>;
  }
  if (kind !== "done") return null;
  const [date, days, skipped] = rest;
  return (
    <Alert tone="success">
      切替日を {formatDate(date)} にしました。受注から {Number(days)}
      日分のネットの売上を作り直しました。
      {Number(skipped) > 0 && (
        <>
          売上の取り込みの行と重なった {Number(skipped)}
          組は、二重に数えないよう積み上げていません。
        </>
      )}
      ABC分析と予測は、それぞれの画面で実行し直してください。
    </Alert>
  );
}

// 2026-12-22 G02 の見直し: 右の列の小さなカードにし、今の切替日を大きく出す。「変える」で日付の欄が開く
// (結果を出すとき・まだ決めていないときは開いておく)
export async function CutoverPanel({ result }: { result?: string }) {
  const { crossmallCutoverDate } = await getSalesSettings();
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
      <h2 className="flex items-center gap-1.5 font-bold text-ink-muted">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
        ネットの売上の切替日
      </h2>
      <CutoverResult value={result} />
      <details className="group" open={!!result || !crossmallCutoverDate}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
          <span className="text-base font-bold">
            {crossmallCutoverDate ? formatDate(crossmallCutoverDate) : "まだ決めていません"}
          </span>
          <span className="text-sm font-bold text-primary underline-offset-2 group-hover:underline">
            <span className="group-open:hidden">変える</span>
            <span className="hidden group-open:inline">閉じる</span>
          </span>
        </summary>
        <form action={saveCutoverDate} className="mt-3 flex flex-wrap items-end gap-3">
          <div className="w-44">
            <Field id="cutover_date" label="切替日">
              <TextInput
                id="cutover_date"
                name="cutover_date"
                type="date"
                required
                max={todayJST()}
                defaultValue={crossmallCutoverDate ?? ""}
              />
            </Field>
          </div>
          <SubmitButton variant="secondary" pendingText="保存中…">
            切替日を保存する
          </SubmitButton>
        </form>
      </details>
      <p className="text-xs leading-relaxed text-ink-muted">
        {crossmallCutoverDate
          ? "この日から後（当日を含む）のネットの売上は、受注から自動で入ります。この日より前の分だけ、CROSS MALL の受注CSVで入れます。"
          : "決めるまで、受注はネットの売上に入りません。"}
      </p>
    </section>
  );
}
