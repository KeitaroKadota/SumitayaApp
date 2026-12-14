// G01 の「楽楽自動応対の API」の枠(D-01 02 G01 の 0.3、03 EV-17)。
// 未接続なら案内の1行だけ。接続済みなら、最後に取り込んだ問い合わせの日時と「今すぐ取り込む」を出す。
import { Alert } from "@/components/Alert";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDateTime, formatQuantity } from "@/utils/format";
import { RAKURAKU_ERROR_TEXTS } from "@/utils/rakurakuApi";
import { RAKURAKU_SYNC_RULES, getRakurakuLatest, isRakurakuApiConfigured } from "@/utils/rakurakuSync";
import { syncRakurakuNow } from "./rakurakuSyncActions";

const n = (v: string | undefined) => formatQuantity(Math.max(0, Math.floor(Number(v) || 0)));

// 「今すぐ取り込む」の結果(?rr_sync=done:取り込み:読んだ:対象外:続きあり / failed:取り込み:エラーの番号 / not_configured)
const resultMessage = (param: string): { tone: "success" | "warning" | "error"; text: string } | null => {
  if (!param) return null;
  if (param === "not_configured")
    return { tone: "warning", text: "楽楽自動応対の API にはまだつないでいません。問い合わせは貼り付けで取り込んでください。" };
  const [status, added, read, excluded, more] = param.split(":");
  if (status === "done") {
    const ai =
      Number(added) > 0
        ? `AIで種類を見分けるのは最大${RAKURAKU_SYNC_RULES.manualClassifyMax}件で、少し後に一覧に出ます。`
        : "";
    return {
      tone: "success",
      text: `楽楽自動応対から${n(added)}件取り込みました（読んだメール${n(read)}通、対象外${n(excluded)}通）。${ai}${
        more === "1" ? "続きは次の取り込みで取ります。" : ""
      }`,
    };
  }
  // failed:取り込み:エラーの番号(番号の表にない値は、決まった文を出す)
  const index = Number(read);
  const reason = Number.isInteger(index) && index >= 0 ? RAKURAKU_ERROR_TEXTS[index] : undefined;
  const partial = Number(added) > 0 ? `（止まるまでに${n(added)}件取り込みました）` : "";
  return { tone: "error", text: `${reason ?? "楽楽自動応対から取り込めませんでした。時間をおいてもう一度お試しください。"}${partial}` };
};

export async function RakurakuSyncPanel({ rrSync }: { rrSync: string }) {
  const result = resultMessage(rrSync);
  const configured = isRakurakuApiConfigured();
  const latest = configured ? await getRakurakuLatest() : null;

  return (
    <div className="flex flex-col gap-2">
      {result && <Alert tone={result.tone}>{result.text}</Alert>}
      {!configured ? (
        <p className="text-sm text-ink-muted">楽楽自動応対の API: 未接続（問い合わせは貼り付けで取り込んでください）</p>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line bg-surface p-3 text-sm">
          <div>
            <p className="font-bold">楽楽自動応対（毎朝7時と、8〜20時の毎時に自動で取り込みます）</p>
            <p className="mt-1">
              最後に取り込んだ問い合わせ:{" "}
              {latest
                ? `${formatDateTime(latest.receivedAt)} 受信 ／ 取り込み ${formatDateTime(latest.createdAt)}`
                : "まだありません"}
            </p>
          </div>
          <form action={syncRakurakuNow}>
            <SubmitButton variant="secondary" pendingText="取り込んでいます…">
              今すぐ取り込む
            </SubmitButton>
          </form>
        </div>
      )}
    </div>
  );
}
