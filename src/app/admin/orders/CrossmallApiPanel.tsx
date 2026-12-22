// G01 の「CROSS MALL の API」(B-01 02 G01、03 EV-10)。
// 2026-12-22 G01 の見直し: 枠をやめ、ボタンの段の右の端のボタンにした(在庫の指標の「数字の注意」と同じ形)。
// 止まっている(最後がエラー)ときは赤、動いているときは灰。カーソルを合わせる・押すと、注文・在庫それぞれの状態と「今すぐ取り込む」を出す。
import { Alert } from "@/components/Alert";
import { PopoverButton } from "@/components/PopoverButton";
import { SubmitButton } from "@/components/SubmitButton";
import { getCrossmallApiStatus, type CrossmallApiKindStatus } from "@/utils/crossmallApiSync";
import { formatDateTime, formatQuantity } from "@/utils/format";
import { syncCrossmallNow } from "./apiSyncActions";

const LABELS = { orders: "注文", stock: "在庫" } as const;

// 「今すぐ取り込む」の結果(?api_sync=注文,在庫。各 done:新規:更新:続きあり / busy / failed、または not_configured・failed)
const resultMessage = (param: string): { tone: "success" | "warning" | "error"; text: string } | null => {
  if (!param) return null;
  if (param === "not_configured") return { tone: "warning", text: "CROSS MALL の API にはまだつないでいません。CSVで取り込んでください。" };
  const parts = param.split(",");
  if (parts.length !== 2) return { tone: "error", text: "CROSS MALL から取り込めませんでした。時間をおいてもう一度お試しください。" };
  const texts: string[] = [];
  let tone: "success" | "warning" | "error" = "success";
  (["orders", "stock"] as const).forEach((kind, i) => {
    const [status, added, updated, more] = parts[i].split(":");
    if (status === "done") {
      const unit = kind === "orders" ? "件" : "品";
      texts.push(
        `${LABELS[kind]}: 新規${formatQuantity(Number(added) || 0)}${unit}・更新${formatQuantity(Number(updated) || 0)}${unit}${more === "1" ? "（続きは次の取り込みで取ります）" : ""}`
      );
    } else if (status === "busy") {
      texts.push(`${LABELS[kind]}: ほかの取り込みが動いているため、取り込みませんでした`);
      if (tone === "success") tone = "warning";
    } else {
      texts.push(`${LABELS[kind]}: 取り込めませんでした（下のエラーを確かめてください）`);
      tone = "error";
    }
  });
  return { tone, text: `${tone === "success" ? "CROSS MALL から取り込みました。" : "CROSS MALL の取り込みの結果: "}${texts.join("／")}` };
};

const failedLastOf = (s: CrossmallApiKindStatus | null | undefined): boolean =>
  !!s && !!s.lastFailedAt && (!s.lastSucceededAt || s.lastFailedAt > s.lastSucceededAt);

const KindLine = ({ kind, s }: { kind: keyof typeof LABELS; s: CrossmallApiKindStatus | null }) => {
  if (!s) return <li>{LABELS[kind]}: 状態が分かりません</li>;
  const failedLast = failedLastOf(s);
  return (
    <li>
      {LABELS[kind]}: 最後に取り込んだ日時 {s.lastSucceededAt ? formatDateTime(s.lastSucceededAt) : "まだありません"}
      {s.running && "（取り込み中）"}
      {s.pending && "（続きが残っています）"}
      {failedLast && s.lastError && (
        <span className="block text-danger">
          ⚠ {formatDateTime(s.lastFailedAt!)} にエラー: {s.lastError}
        </span>
      )}
    </li>
  );
};

// 「今すぐ取り込む」の結果の知らせ(ボタンとは別に、知らせの場所に出す)
export function CrossmallApiResult({ apiSync }: { apiSync: string }) {
  const result = resultMessage(apiSync);
  return result ? <Alert tone={result.tone}>{result.text}</Alert> : null;
}

export async function CrossmallApiButton() {
  const status = await getCrossmallApiStatus();
  if (!status.configured)
    return (
      <PopoverButton tone="neutral" panelLabel="CROSS MALL の API" label="CROSS MALL: 未接続">
        <span>CROSS MALL の API にはまだつないでいません。受注・在庫はCSVで取り込んでください。</span>
      </PopoverButton>
    );
  if (status.tableMissing)
    return (
      <PopoverButton tone="warning" panelLabel="CROSS MALL の API" label={<><span aria-hidden="true">⚠</span>CROSS MALL: 状態を読めません</>}>
        <span>CROSS MALL の API の状態を読めません。SQL 0054 を実行したか確かめてください。</span>
      </PopoverButton>
    );
  const stopped = failedLastOf(status.orders) || failedLastOf(status.stock);
  const lastOk = [status.orders?.lastSucceededAt, status.stock?.lastSucceededAt]
    .filter((d): d is Date => !!d)
    .sort((x, y) => x.getTime() - y.getTime())[0];
  return (
    <PopoverButton
      tone={stopped ? "danger" : "neutral"}
      panelLabel="CROSS MALL との自動の取り込み"
      label={
        stopped ? (
          <>
            <span aria-hidden="true">⚠</span>CROSS MALL: 止まっています
          </>
        ) : (
          <>
            <span aria-hidden="true" className="text-success">
              ✓
            </span>
            CROSS MALL: {lastOk ? `${formatDateTime(lastOk)} に取り込み` : "取り込み待ち"}
          </>
        )
      }
    >
      <strong className={stopped ? "text-danger" : ""}>CROSS MALL との自動の取り込み{stopped ? "が止まっています" : ""}</strong>
      <span className="text-xs text-ink-muted">毎朝7時と、8〜20時の毎時に自動で取り込みます。</span>
      <ul className="flex flex-col gap-1">
        <KindLine kind="orders" s={status.orders} />
        <KindLine kind="stock" s={status.stock} />
      </ul>
      <form action={syncCrossmallNow} className="pt-1">
        <SubmitButton variant="secondary" pendingText="取り込んでいます…" disabled={Boolean(status.orders?.running || status.stock?.running)}>
          今すぐ取り込む
        </SubmitButton>
      </form>
    </PopoverButton>
  );
}
