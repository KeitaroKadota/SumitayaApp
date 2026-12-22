"use client";

// G02 売上の取り込み(確認→登録)の画面の部品(A-01 EV-02・EV-03。2026-12-22 に 02 G02 の見直しの形にした)。B-01 の CrossmallImportForm と同じ作り:
// 確認は同じ画面に出し、選んだファイルはそのまま残す。「この内容で登録」でファイルをもう一度送り、サーバーが読み直して確かめる。
// エラーの行は取り込まない(ほかの行は取り込める)。
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/Alert";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Button } from "@/components/Button";
import { formatDateShort, formatQuantity } from "@/utils/format";
import type { SalesImportPreview, SalesImportResponse } from "./importTypes";

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  error: { label: "エラー", tone: "danger" },
  change: { label: "変更", tone: "warning" },
  delete: { label: "削除", tone: "neutral" },
  add: { label: "追加", tone: "success" },
};

// 取り込むもののカード(02 G02 の見直し。2026-12-22)。色は売上の一覧のグラフの販路の色と同じ(店舗 青・ネット 橙)
export type ImportKindOption = { value: string; label: string; description: string; badge: string; tone: "store" | "net" };
const KIND_TONES: Record<ImportKindOption["tone"], { color: string; tint: string; badge: string }> = {
  store: { color: "#257de0", tint: "#EAF2FD", badge: "bg-[#257de0] text-white" },
  net: { color: "#f47230", tint: "#FEF0E8", badge: "bg-[#F1F0EC] text-ink-muted" },
};

function StoreIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9l1.5-5h15L21 9" />
      <path d="M4 9v11h16V9" />
      <path d="M3 9h18" />
      <path d="M9 20v-6h6v6" />
    </svg>
  );
}
function NetIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4M7 9h4M7 12h7" />
    </svg>
  );
}

export function SalesImportForm({ kinds }: { kinds: ImportKindOption[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState(kinds[0]?.value ?? "");
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<SalesImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);

  // ファイルを選び直したら、確認をやり直す
  const onFileChanged = () => {
    setFileName(fileRef.current?.files?.[0]?.name ?? null);
    setPreview(null);
    setError(null);
  };
  // 点線の箱にファイルを落としたとき(1つ目だけ使う)
  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = e.dataTransfer.files;
    if (!files.length || !fileRef.current) return;
    const dt = new DataTransfer();
    dt.items.add(files[0]);
    fileRef.current.files = dt.files;
    onFileChanged();
  };

  const run = async (intent: "preview" | "apply") => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("CSVファイルを選んでください（4MBまで）。");
      return;
    }
    setBusy(intent);
    setError(null);
    setDone(null);
    try {
      const body = new FormData();
      body.set("intent", intent);
      body.set("kind", kind);
      body.set("file", file);
      if (intent === "apply" && preview) body.set("batch_id", preview.batchId);
      const res = await fetch("/admin/sales/import/upload", { method: "POST", body });
      // ログインが切れたときなどは、サーバーが移した先(ログイン画面など)へ移る
      if (!res.headers.get("content-type")?.includes("application/json")) {
        window.location.href = res.url;
        return;
      }
      const result = (await res.json()) as SalesImportResponse;
      if (!result.ok) setError(result.error);
      else if (result.step === "preview") setPreview(result.preview);
      else {
        setPreview(null);
        setDone(result.message);
        router.refresh();
      }
    } catch {
      setError("通信できませんでした。時間をおいてもう一度お試しください。");
    } finally {
      setBusy(null);
    }
  };

  const c = preview?.counts;
  const canApply = !!preview && !!preview.batchId && !!c && c.add + c.change + c.delete > 0;

  return (
    <div className="flex flex-col gap-6">
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="bg-primary px-5 py-3 font-bold text-white">CSVを取り込む</h2>
        <div className="flex flex-col gap-4 p-5">
          <fieldset className="flex flex-col gap-2.5">
            <legend className="mb-2.5 font-bold">取り込むもの</legend>
            {kinds.map((k) => {
              const t = KIND_TONES[k.tone];
              const selected = kind === k.value;
              return (
                <label
                  key={k.value}
                  className="flex cursor-pointer items-start gap-3.5 rounded-lg border-2 px-4 py-3.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
                  style={{ borderColor: selected ? t.color : "#D9D6CF", background: selected ? t.tint : "#FFFFFF" }}
                >
                  <input
                    type="radio"
                    name="kind"
                    value={k.value}
                    checked={selected}
                    onChange={() => {
                      setKind(k.value);
                      setPreview(null);
                    }}
                    className="mt-1 size-4"
                    style={{ accentColor: t.color }}
                  />
                  <span
                    className="inline-flex size-[42px] shrink-0 items-center justify-center rounded-lg border bg-surface"
                    style={{ borderColor: t.color }}
                  >
                    {k.tone === "store" ? <StoreIcon color={t.color} /> : <NetIcon color={t.color} />}
                  </span>
                  <span className="flex flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-bold">{k.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${t.badge}`}>{k.badge}</span>
                    </span>
                    <span className="text-xs leading-relaxed text-ink-muted">{k.description}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <div className="flex flex-col gap-2">
            <label htmlFor="file" className="font-bold">
              ファイル <span className="ml-1 rounded-full border border-danger px-1.5 text-[11px] font-normal text-danger">必須</span>
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-6 py-6 text-center ${
                dragging ? "border-primary bg-primary-soft" : "border-[#9DB3D6] bg-[#F4F7FC]"
              }`}
            >
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#1E3A6E" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 16V4" />
                <path d="M7 9l5-5 5 5" />
                <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
              </svg>
              <div className="font-bold">ここにCSVファイルをドラッグ、または</div>
              <input
                ref={fileRef}
                id="file"
                name="file"
                type="file"
                accept=".csv,.txt,text/csv"
                className="sr-only"
                onChange={onFileChanged}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex min-h-10 items-center rounded-md border border-primary bg-surface px-4 font-bold text-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                ファイルを選ぶ
              </button>
              <div className="text-sm">{fileName ? <span className="font-bold text-primary">選んだファイル: {fileName}</span> : <span className="text-ink-muted">まだ選んでいません</span>}</div>
              <div className="text-xs text-ink-muted">CSV（Shift_JIS または UTF-8、4MBまで）。数年分は1か月ずつに分けてください。</div>
            </div>
          </div>
          <div className="flex justify-end">
            <Button disabled={busy !== null} onClick={() => run("preview")}>
              {busy === "preview" ? "確認中…" : "内容を確認"}
            </Button>
          </div>
        </div>
      </section>

      {error && <Alert tone="error">{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}

      {preview && c && (
        <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5">
          <h2 className="text-lg font-bold">確認の結果（まだ保存していません）</h2>
          <p className="text-sm text-ink-muted">
            {preview.fileName}（{preview.encodingLabel}、{preview.periodLabel}、{formatQuantity(preview.dataRowCount)}行）
          </p>
          <p className="text-sm">
            {preview.kindLabel}　販路: {preview.channelLabel}
          </p>
          <p className="text-sm tabular-nums">
            追加 {formatQuantity(c.add)} / 変更 {formatQuantity(c.change)} / 変更なし {formatQuantity(c.same)} / 削除{" "}
            {formatQuantity(c.delete)} / 対象外 {formatQuantity(c.skip)} /{" "}
            <span className={c.error > 0 ? "font-bold text-danger" : ""}>エラー {formatQuantity(c.error)}</span>
          </p>
          {preview.unknownProductCount > 0 && (
            <p className="text-sm">マスタに無い商品 {formatQuantity(preview.unknownProductCount)}件（取り込みます）</p>
          )}
          {preview.warnings.map((w) => (
            <Alert key={w} tone="warning">
              {w}
            </Alert>
          ))}
          {preview.unusedColumns.length > 0 && (
            <p className="text-sm text-ink-muted">使わなかった列: {preview.unusedColumns.join("、")}</p>
          )}

          {preview.rows.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="border-b border-line bg-canvas text-left">
                  <tr>
                    <th className="px-3 py-2">状態</th>
                    <th className="px-3 py-2 text-right">行</th>
                    <th className="px-3 py-2">日付</th>
                    <th className="px-3 py-2">商品コード</th>
                    <th className="px-3 py-2">商品名</th>
                    <th className="px-3 py-2 text-right">数量</th>
                    <th className="px-3 py-2 text-right">売上（円・税込）</th>
                    <th className="px-3 py-2">内容</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r, i) => (
                    <tr key={`${r.status}-${r.line ?? ""}-${r.date ?? ""}-${r.code}-${i}`} className="border-b border-line last:border-b-0 align-top">
                      <td className="px-3 py-2">
                        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.line ?? "-"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.date ? formatDateShort(r.date) : ""}</td>
                      <td className="px-3 py-2 tabular-nums">{r.code}</td>
                      <td className="px-3 py-2">{r.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.qtyText}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.amountText}</td>
                      <td className={`px-3 py-2 ${r.status === "error" ? "text-danger" : ""}`}>{r.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-ink-muted">（エラー・変更・削除を先に、最大200行まで表示します。件数はすべて数えています）</p>
          <p className="text-sm text-ink-muted">※エラーの行は取り込みません（ほかの行は取り込めます）。</p>
          <p className="text-sm text-ink-muted">※この期間・販路の売上は、ファイルの内容で置き換えます。</p>
          {!preview.batchId && <Alert tone="error">取り込みの記録を作れませんでした。もう一度『内容を確認』してください。</Alert>}
          <div className="flex justify-end">
            <Button disabled={busy !== null || !canApply} onClick={() => run("apply")}>
              {busy === "apply" ? "登録中…" : "この内容で登録"}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
