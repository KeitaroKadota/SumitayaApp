// G01 の「楽楽自動応対の API」(D-01 02 G01 の 0.3、03 EV-17)。
// 2026-12-23 G01 の見直し(案1): 枠をやめ、ボタンの段の右の端のボタンにした(受注の「CROSS MALL」と同じ形)。
// 止まっている(定期の取り込みの最後が失敗)ときは赤、動いているときは灰。カーソルを合わせる・押すと、状態と「今すぐ取り込む」を出す。
import { Alert } from "@/components/Alert";
import { PopoverButton } from "@/components/PopoverButton";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDateTime, formatQuantity } from "@/utils/format";
import { RAKURAKU_ERROR_TEXTS } from "@/utils/rakurakuApi";
import { RAKURAKU_SYNC_RULES, getRakurakuLatest, getRakurakuSyncStatus, isRakurakuApiConfigured } from "@/utils/rakurakuSync";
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

// 「今すぐ取り込む」の結果の知らせ(ボタンとは別に、知らせの場所に出す)
export function RakurakuSyncResult({ rrSync }: { rrSync: string }) {
  const result = resultMessage(rrSync);
  return result ? <Alert tone={result.tone}>{result.text}</Alert> : null;
}

export async function RakurakuSyncButton() {
  if (!isRakurakuApiConfigured())
    return (
      <PopoverButton tone="neutral" panelLabel="楽楽自動応対の API" label="楽楽自動応対: 未接続">
        <span>楽楽自動応対の API にはまだつないでいません。問い合わせは［＋ 問い合わせを登録］で貼り付けてください。</span>
      </PopoverButton>
    );
  const [latest, status] = await Promise.all([getRakurakuLatest(), getRakurakuSyncStatus()]);
  const stopped = !!status.lastFailedAt && (!status.lastSucceededAt || status.lastFailedAt > status.lastSucceededAt);
  return (
    <PopoverButton
      tone={stopped ? "danger" : "neutral"}
      panelLabel="楽楽自動応対からの自動の取り込み"
      label={
        stopped ? (
          <>
            <span aria-hidden="true">⚠</span>楽楽自動応対: 止まっています
          </>
        ) : (
          <>
            <span aria-hidden="true" className="text-success">
              ✓
            </span>
            楽楽自動応対: {status.lastSucceededAt ? `${formatDateTime(status.lastSucceededAt)} に取り込み` : "取り込み待ち"}
          </>
        )
      }
    >
      <strong className={stopped ? "text-danger" : ""}>楽楽自動応対からの自動の取り込み{stopped ? "が止まっています" : ""}</strong>
      <span className="text-xs text-ink-muted">毎朝7時と、8〜20時の毎時に自動で取り込みます。</span>
      <ul className="flex flex-col gap-1">
        <li>最後にうまく取り込んだ日時: {status.lastSucceededAt ? formatDateTime(status.lastSucceededAt) : "まだありません"}</li>
        <li>
          いちばん新しい問い合わせ:{" "}
          {latest ? `${formatDateTime(latest.receivedAt)} 受信（${formatDateTime(latest.createdAt)} 取り込み）` : "まだありません"}
        </li>
        {stopped && status.lastError && (
          <li className="text-danger">
            ⚠ {formatDateTime(status.lastFailedAt!)} にエラー: {status.lastError}
          </li>
        )}
      </ul>
      {stopped && <span className="text-xs">その間の問い合わせは［＋ 問い合わせを登録］で貼り付けてください。</span>}
      <form action={syncRakurakuNow} className="pt-1">
        <SubmitButton variant="secondary" pendingText="取り込んでいます…">
          今すぐ取り込む
        </SubmitButton>
      </form>
    </PopoverButton>
  );
}
