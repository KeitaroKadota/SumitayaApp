"use client";

// G03 受注CSV・G04 在庫CSV・G06 店舗の在庫CSVの取り込みの画面の部品(B-01 EV-03〜EV-06。A-01 の共通の取り込みの流れ: 読み込む → 登録)。
// 確認は同じ画面に出し、選んだファイルはそのまま残す。「登録する」でファイルをもう一度送り、
// サーバーが読み直して確かめる(確認の結果はDBに保存しない)。エラーが1件でもあれば登録できない(02 G03)。
// 2026-12-22 管理画面の形の基準: 「1 ファイルを選ぶ」「2 確認」を藍の帯のカードにし、区分は件数付きの下線のタブ、表は共通の形にした。
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { formatQuantity } from "@/utils/format";
import type { CrossmallImportPreview, CrossmallImportResponse } from "@/utils/crossmall/importChecks";

export function CrossmallImportForm({
  uploadUrl,
  description,
  keyLabel,
  subLabel,
  cancelAction,
}: {
  uploadUrl: string;
  description: string;
  // 表の列名(受注番号・注文日時／商品コード・商品名)
  keyLabel: string;
  subLabel: string;
  cancelAction: (batchId: string) => Promise<{ error: string | null }>;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<CrossmallImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | "cancel" | null>(null);
  const [tab, setTab] = useState("all");

  const send = async (intent: "preview" | "apply"): Promise<CrossmallImportResponse | null> => {
    const file = fileRef.current?.files?.[0];
    if (!file) return { ok: false, error: "CSVファイル（4MBまで）を選んでください。" };
    const body = new FormData();
    body.set("intent", intent);
    body.set("file", file);
    if (intent === "apply" && preview) body.set("batch_id", preview.batchId);
    const res = await fetch(uploadUrl, { method: "POST", body });
    // ログインが切れたときなどは、サーバーが移した先(ログイン画面など)へ移る
    if (!res.headers.get("content-type")?.includes("application/json")) {
      window.location.href = res.url;
      return null;
    }
    return (await res.json()) as CrossmallImportResponse;
  };

  const run = async (intent: "preview" | "apply") => {
    setBusy(intent);
    setError(null);
    try {
      const result = await send(intent);
      if (!result) return;
      if (!result.ok) setError(result.error);
      else if (result.step === "preview") {
        setPreview(result.preview);
        setTab("all");
      } else router.push(result.redirectTo);
    } catch {
      setError("通信できませんでした。時間をおいてもう一度お試しください。");
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    if (!preview) return;
    setBusy("cancel");
    try {
      const result = await cancelAction(preview.batchId);
      setError(result.error);
      setPreview(null);
    } finally {
      setBusy(null);
    }
  };

  const rows = preview ? preview.rows.filter((r) => tab === "all" || r.kind === tab) : [];
  const hasErrors = (preview?.errorCount ?? 0) > 0;

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert tone="error">{error}</Alert>}

      {/* ファイルを選ぶ */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <CardBand step={1} title="CSVファイルを選ぶ" />
        <div className="flex flex-col gap-4 p-5">
        <Field id="file" label="CSVファイル" required description={description}>
          <input
            ref={fileRef}
            id="file"
            name="file"
            type="file"
            accept=".csv,.txt,text/csv"
            className="min-h-11 text-base"
            onChange={() => {
              // ファイルを選び直したら、確認をやり直す
              setPreview(null);
              setError(null);
            }}
          />
        </Field>
        <p className="text-xs text-ink-muted">※ファイルは4MBまでです。</p>
        <div className="flex justify-end">
          <Button disabled={busy !== null} onClick={() => run("preview")}>
            {busy === "preview" ? "読み込み中…" : "読み込む"}
          </Button>
        </div>
        </div>
      </section>

      {/* 確認(まだ登録していない) */}
      {preview && (
        <section className="overflow-hidden rounded-lg border border-line bg-surface">
          <CardBand step={2} title="確認（まだ登録していません）" note={`${preview.fileName}（${preview.encodingLabel}・${formatQuantity(preview.dataRowCount)}行）`} />
          <div className="flex flex-col gap-4 p-5">
          {/* 件数のタイル(区分ごと・エラー) */}
          <div className="flex flex-wrap gap-2.5">
            {preview.summary.map((s) => (
              <span key={s} className="rounded-lg border border-line bg-canvas px-3 py-2 text-sm tabular-nums">
                {s}
              </span>
            ))}
            <span
              className={`rounded-lg border px-3 py-2 text-sm font-bold tabular-nums ${hasErrors ? "border-danger bg-[#FCEDEA] text-danger" : "border-success bg-success-soft text-success"}`}
            >
              {hasErrors ? "⚠ " : "✓ "}エラー {formatQuantity(preview.errorCount)}件
            </span>
          </div>
          {preview.warnings.map((w) => (
            <Alert key={w} tone="warning">
              {w}
            </Alert>
          ))}
          {preview.unusedColumns.length > 0 && (
            <p className="text-sm text-ink-muted">使わなかった列: {preview.unusedColumns.join("、")}</p>
          )}

          <div className="flex flex-wrap gap-1 border-b border-line" role="tablist" aria-label="表示する区分">
            {[{ key: "all", label: "すべて", count: -1 }, ...preview.tabs].map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  tab === t.key ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                } ${t.key === "error" && t.count > 0 ? "text-danger!" : ""}`}
              >
                {t.label}
                {t.count >= 0 && <span className="text-xs font-normal">{formatQuantity(t.count)}</span>}
              </button>
            ))}
          </div>

          {rows.length === 0 ? (
            <p className="text-sm text-ink-muted">この区分の行はありません。</p>
          ) : (
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>行</th>
                    <th className={TABLE_HEAD_CELL}>{keyLabel}</th>
                    <th className={TABLE_HEAD_CELL}>{subLabel}</th>
                    <th className={TABLE_HEAD_CELL}>区分</th>
                    <th className={TABLE_HEAD_CELL}>内容</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.line}-${r.kind}-${r.key}`} className={`${TABLE_BODY_ROW} align-top`}>
                      {/* 店舗の在庫の「0にする」(CSV に無い行)は行番号が 0 なので「—」(G06) */}
                      <td className="px-3 py-2 text-right tabular-nums">{r.line > 0 ? r.line : "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.key || "（空）"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.sub}</td>
                      <td className={`px-3 py-2 ${r.isError ? "font-bold text-danger" : ""}`}>{r.kindLabel}</td>
                      <td className="px-3 py-2">
                        {r.isError ? <span className="text-danger">⚠ {r.detail}</span> : r.detail}
                        {r.warning && <p className="text-warning">⚠ {r.warning}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-ink-muted">区分ごとに最大200行まで表示します（件数はすべて数えています）。</p>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {hasErrors && <p className="text-sm text-ink-muted">エラーがあるため登録できません。CSVを直して読み込み直してください。</p>}
            {!hasErrors && !preview.hasChanges && <p className="text-sm text-ink-muted">登録する内容がありません。</p>}
            <Button variant="secondary" disabled={busy !== null} onClick={cancel}>
              {busy === "cancel" ? "取消中…" : "やめる"}
            </Button>
            <Button disabled={busy !== null || hasErrors || !preview.hasChanges} onClick={() => run("apply")}>
              {busy === "apply" ? "登録中…" : preview.applyLabel}
            </Button>
          </div>
          </div>
        </section>
      )}
    </div>
  );
}

// 藍の帯(番号つきの手順)
function CardBand({ step, title, note }: { step: number; title: string; note?: string }) {
  return (
    <h2 className="flex flex-wrap items-center gap-2.5 bg-primary px-5 py-3 font-bold text-white">
      <span className="inline-flex size-6 items-center justify-center rounded-full bg-white text-sm text-primary">{step}</span>
      {title}
      {note && <span className="ml-auto text-xs font-normal opacity-90">{note}</span>}
    </h2>
  );
}
