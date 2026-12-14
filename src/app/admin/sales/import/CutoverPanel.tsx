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

export async function CutoverPanel({ result }: { result?: string }) {
  const { crossmallCutoverDate } = await getSalesSettings();
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <h2 className="text-lg font-bold">ネットの売上の切替日</h2>
      <CutoverResult value={result} />
      <p className="text-sm text-ink-muted">
        この日から後（当日を含む）のネットの売上は、受注から自動で入ります。この日より前のネットの売上は、CROSS
        MALL
        の受注CSVを下の取り込みで入れてください（同じ日を二重に数えないため、日付で分けています）。
      </p>
      <p className="text-sm">
        今の切替日：
        <span className="font-bold">
          {crossmallCutoverDate
            ? formatDate(crossmallCutoverDate)
            : "まだ決めていません（受注は売上に入りません）"}
        </span>
      </p>
      <form action={saveCutoverDate} className="flex flex-wrap items-end gap-3">
        <div className="w-48">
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
    </section>
  );
}
