// G01 の「CROSS MALL の API」の枠(B-01 02 G01、03 EV-10)。
// 未接続なら案内だけ。接続済みなら、注文・在庫それぞれの最後に取り込んだ日時・エラーと「今すぐ取り込む」を出す。
import { Alert } from "@/components/Alert";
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

const KindLine = ({ kind, s }: { kind: keyof typeof LABELS; s: CrossmallApiKindStatus | null }) => {
  if (!s) return <li>{LABELS[kind]}: 状態が分かりません</li>;
  const failedLast = s.lastFailedAt && (!s.lastSucceededAt || s.lastFailedAt > s.lastSucceededAt);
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

export async function CrossmallApiPanel({ apiSync }: { apiSync: string }) {
  const status = await getCrossmallApiStatus();
  const result = resultMessage(apiSync);

  return (
    <div className="flex flex-col gap-2">
      {result && <Alert tone={result.tone}>{result.text}</Alert>}
      {!status.configured ? (
        <p className="text-sm text-ink-muted">CROSS MALL の API: 未接続（受注・在庫はCSVで取り込んでください）</p>
      ) : status.tableMissing ? (
        <Alert tone="warning">CROSS MALL の API の状態を読めません。SQL 0054 を実行したか確かめてください。</Alert>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line bg-surface p-3 text-sm">
          <div>
            <p className="font-bold">CROSS MALL の API（毎朝7時と、8〜20時の毎時に自動で取り込みます）</p>
            <ul className="mt-1 flex flex-col gap-1">
              <KindLine kind="orders" s={status.orders} />
              <KindLine kind="stock" s={status.stock} />
            </ul>
          </div>
          <form action={syncCrossmallNow}>
            <SubmitButton
              variant="secondary"
              pendingText="取り込んでいます…"
              disabled={Boolean(status.orders?.running || status.stock?.running)}
            >
              今すぐ取り込む
            </SubmitButton>
          </form>
        </div>
      )}
    </div>
  );
}
