"use client";

// D-03 G04 よくある質問のCSV取り込みの画面の部品(03 EV-07。A-01 の共通の取り込みの流れ: 確認 → 登録)。
// 商品の取り込み(ProductImportForm)と同じ作り。「登録する」でファイルをもう一度送り、サーバーが読み直して確かめる。
// エラーの行は登録しない(EV-07 手順1)。
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/Button";
import { NumberedBand } from "@/components/NumberedBand";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { Field } from "@/components/Field";
import { formatQuantity } from "@/utils/format";
import type { FaqPlannedKind } from "@/utils/faqCsv";
import { cancelFaqImport } from "./actions";
import type { FaqImportPreview, FaqImportResponse } from "./importTypes";

const KIND_LABELS: Record<FaqPlannedKind, string> = { add: "新規", update: "更新", error: "エラー" };
const TABS = [
  { key: "all", label: "すべて" },
  { key: "add", label: "新規" },
  { key: "update", label: "更新" },
  { key: "error", label: "エラー" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const UPLOAD_URL = "/admin/inquiries/faq/import/upload";
// 区分ごとに200行まで表示(商品の取り込みと同じ)
const ROWS_PER_VIEW = 200;

export function FaqImportForm({ columnsText }: { columnsText: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<FaqImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | "cancel" | null>(null);
  const [tab, setTab] = useState<TabKey>("all");

  const send = async (intent: "preview" | "apply"): Promise<FaqImportResponse | null> => {
    const file = fileRef.current?.files?.[0];
    if (!file) return { ok: false, error: "CSVファイル（4MBまで）を選んでください。" };
    const body = new FormData();
    body.set("intent", intent);
    body.set("file", file);
    if (intent === "apply" && preview) body.set("batch_id", preview.batchId);
    const res = await fetch(UPLOAD_URL, { method: "POST", body });
    // ログインが切れたときなどは、サーバーが移した先(ログイン画面など)へ移る
    if (!res.headers.get("content-type")?.includes("application/json")) {
      window.location.href = res.url;
      return null;
    }
    return (await res.json()) as FaqImportResponse;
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
      const result = await cancelFaqImport(preview.batchId);
      setError(result.error);
      setPreview(null);
    } finally {
      setBusy(null);
    }
  };

  const rows = preview ? preview.rows.filter((r) => tab === "all" || r.kind === tab).slice(0, ROWS_PER_VIEW) : [];
  const hasErrors = (preview?.counts.error ?? 0) > 0;
  const nothingToApply = preview ? preview.counts.add + preview.counts.update === 0 : true;

  const countOf = (k: TabKey): number =>
    !preview ? 0 : k === "all" ? preview.counts.add + preview.counts.update + preview.counts.error : preview.counts[k];

  // 2026-12-23 G04 の見直し(案1): ① ファイルを選ぶ ② 確かめる(区分のタブ)、右に CSV の形、［登録する］は下に固定
  return (
    <div className="flex flex-col gap-4">
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <NumberedBand n={1} title="ファイルを選ぶ">
            <Field id="file" label="CSVファイル" required>
              <input
                ref={fileRef}
                id="file"
                name="file"
                type="file"
                accept=".csv,text/csv"
                className="min-h-11 text-base"
                onChange={() => {
                  // ファイルを選び直したら、確認をやり直す
                  setPreview(null);
                  setError(null);
                }}
              />
            </Field>
            <div>
              <Button disabled={busy !== null} onClick={() => run("preview")}>
                {busy === "preview" ? "確認中…" : "内容を確認する"}
              </Button>
            </div>
          </NumberedBand>

          {preview && (
            <NumberedBand
              n={2}
              title="確かめる"
              right={`新規 ${formatQuantity(preview.counts.add)}・更新 ${formatQuantity(preview.counts.update)}・エラー ${formatQuantity(preview.counts.error)}`}
            >
              <p className="text-sm font-bold">
                {preview.fileName}（{preview.encodingLabel}・{formatQuantity(preview.dataRowCount)}行）
              </p>
              {preview.warnings.map((w) => (
                <Alert key={w} tone="warning">
                  {w}
                </Alert>
              ))}
              {preview.unusedColumns.length > 0 && <p className="text-sm text-ink-muted">使わなかった列: {preview.unusedColumns.join("、")}</p>}

              <div className="flex flex-wrap gap-1 border-b border-line" role="tablist" aria-label="表示する区分">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.key}
                    onClick={() => setTab(t.key)}
                    className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      tab === t.key ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                    } ${t.key === "error" && countOf("error") > 0 && tab !== t.key ? "text-danger" : ""}`}
                  >
                    {t.label}
                    <span className="text-xs font-normal">{formatQuantity(countOf(t.key))}</span>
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
                        <th className={TABLE_HEAD_CELL}>区分</th>
                        <th className={TABLE_HEAD_CELL}>質問</th>
                        <th className={TABLE_HEAD_CELL}>内容</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={`${r.line}-${r.kind}`} className={`${TABLE_BODY_ROW} align-top`}>
                          <td className="px-3 py-2 text-right tabular-nums">{r.line}</td>
                          <td className={`px-3 py-2 whitespace-nowrap ${r.kind === "error" ? "font-bold text-danger" : ""}`}>{KIND_LABELS[r.kind]}</td>
                          <td className="px-3 py-2">{r.question || "（空）"}</td>
                          <td className="px-3 py-2">{r.kind === "error" ? <span className="text-danger">⚠ {r.detail}</span> : r.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-ink-muted">区分ごとに最大{ROWS_PER_VIEW}行まで表示します（件数はすべて数えています）。</p>
            </NumberedBand>
          )}
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 lg:max-w-[360px]">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">CSVの形</h2>
            <div className="flex flex-col gap-2 p-4 text-sm">
              <p>{columnsText}</p>
              <p className="text-ink-muted">更新の行は、空欄の項目も空にします。ファイルは4MBまでです。</p>
            </div>
          </section>
        </aside>
      </div>

      {preview && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-line-strong bg-surface p-3 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]">
          {hasErrors && !nothingToApply && <p className="text-sm text-ink-muted">エラーの行は登録しません。</p>}
          {nothingToApply && <p className="text-sm text-ink-muted">登録する内容がありません。</p>}
          <Button variant="secondary" disabled={busy !== null} onClick={cancel}>
            {busy === "cancel" ? "取消中…" : "取り消す"}
          </Button>
          <Button disabled={busy !== null || nothingToApply} onClick={() => run("apply")}>
            {busy === "apply"
              ? "登録中…"
              : `${formatQuantity(preview.counts.add + preview.counts.update)}件を登録する`}
          </Button>
        </div>
      )}
    </div>
  );
}
