"use client";

// C-01 G02B 納品書をまとめて上げる(03 EV-13)。選んだ写真・PDFを1件ずつ送って納品書を作り(全部作り終えてから)、
// そのあと1件ずつ AI で読み取る(1件10〜30秒)。途中で画面を閉じても、作った納品書は残る。
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/Alert";
import { Button, buttonClassName } from "@/components/Button";
import { Field } from "@/components/Field";
import { FileUploader, uploadPreparedFile, type PreparedFile } from "@/components/FileUploader";
import { Select } from "@/components/Select";
import { SLIP_BATCH_MAX } from "@/utils/deliverySlipRules";
import { FILE_MESSAGES } from "@/utils/storageRules";
import type { BatchCreateResult, BatchReadResult } from "../actions";

type ItemState = "waiting" | "sending" | "created" | "reading" | "done" | "manual" | "failed" | "error";
type Item = { file: PreparedFile; state: ItemState; slipId?: string; detail?: string; warning?: string };

const STATE_VIEW: Record<ItemState, { label: string; tone: string }> = {
  waiting: { label: "待っています", tone: "bg-[#EEEDEA] text-ink-muted" },
  sending: { label: "送っています…", tone: "bg-primary-soft text-primary" },
  created: { label: "読み取り待ち", tone: "bg-[#EEEDEA] text-ink-muted" },
  reading: { label: "読み取り中…", tone: "bg-primary-soft text-primary" },
  done: { label: "読み取り済み", tone: "bg-success-soft text-success" },
  manual: { label: "手で入力", tone: "bg-warning-soft text-warning" },
  failed: { label: "読み取れませんでした", tone: "bg-[#FCEDEA] text-danger" },
  error: { label: "送れませんでした", tone: "bg-[#FCEDEA] text-danger" },
};
const FINISHED: ItemState[] = ["done", "manual", "failed", "error"];

export function BatchCapture({
  create,
  read,
  duplicateNote,
  suppliers,
  configured,
  endpoint,
  slipsUrl,
}: {
  create: (fileId: string, supplierId: string) => Promise<BatchCreateResult>;
  read: (id: string) => Promise<BatchReadResult>;
  duplicateNote: (duplicateOf: string) => Promise<string | null>;
  suppliers: { id: string; name: string }[];
  configured: boolean;
  endpoint: string;
  slipsUrl: string;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(false);
  const runningRef = useRef(false);

  const patch = (key: string, p: Partial<Item>) => setItems((prev) => prev.map((it) => (it.file.key === key ? { ...it, ...p } : it)));

  // 送っている・読み取っている間は、画面を閉じる前に確かめる
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const onPicked = (added: PreparedFile[]) => setItems((prev) => [...prev, ...added.map((file) => ({ file, state: "waiting" as const }))]);
  const remove = (key: string) =>
    setItems((prev) => {
      const target = prev.find((it) => it.file.key === key);
      if (target?.file.previewUrl) URL.revokeObjectURL(target.file.previewUrl);
      return prev.filter((it) => it.file.key !== key);
    });

  const start = async () => {
    if (runningRef.current || items.length === 0) return;
    runningRef.current = true;
    setRunning(true);
    setStarted(true);
    const list = items.filter((it) => it.state === "waiting");
    // 手順1: 全部を送って納品書を作る(ここまで済めば、画面を閉じても残る)
    const created: { key: string; id: string }[] = [];
    for (const it of list) {
      const key = it.file.key;
      patch(key, { state: "sending" });
      const up = await uploadPreparedFile(endpoint, it.file);
      if (!up.ok) {
        patch(key, { state: "error", detail: up.error });
        continue;
      }
      const warning = up.duplicateOf ? ((await duplicateNote(up.duplicateOf).catch(() => null)) ?? undefined) : undefined;
      const r = await create(up.id, supplierId).catch(() => ({ ok: false as const, error: "登録できませんでした。" }));
      if (!r.ok) {
        patch(key, { state: "error", detail: r.error, warning });
        continue;
      }
      patch(key, { state: "created", slipId: r.id, warning });
      created.push({ key, id: r.id });
    }
    // 手順2: 1件ずつ読み取る
    for (const c of created) {
      patch(c.key, { state: "reading" });
      const r = await read(c.id).catch((): BatchReadResult => ({ outcome: "failed", summary: "" }));
      if (r.outcome === "done") patch(c.key, { state: "done", detail: r.summary });
      else if (r.outcome === "manual") patch(c.key, { state: "manual", detail: "AIを使えないため、開いて手で入力してください" });
      else patch(c.key, { state: "failed", detail: "開いて、もう一度AIで読み取るか、手で入力してください" });
    }
    runningRef.current = false;
    setRunning(false);
  };

  const reset = () => {
    for (const it of items) if (it.file.previewUrl) URL.revokeObjectURL(it.file.previewUrl);
    setItems([]);
    setStarted(false);
  };

  const finished = items.filter((it) => FINISHED.includes(it.state)).length;
  const allFinished = started && !running && items.length > 0 && finished === items.length;
  const okCount = items.filter((it) => it.state === "done").length;
  const remaining = SLIP_BATCH_MAX - items.length;

  if (!configured) return <Alert tone="warning">{FILE_MESSAGES.notConfigured}納品書を上げられません（担当者に連絡してください）。</Alert>;

  return (
    <div className="flex flex-col gap-4">
      {!started && (
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
          <Field id="supplier_id" label="仕入先（分かれば）">
            <Select id="supplier_id" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">選ばない（AIが読み取る）</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-ink-muted">仕入先を選ぶと、全部の納品書に同じ仕入先が入ります。</p>
          {/* 選んだものはこの画面の一覧で出すので、部品には空で渡す(上限は残りの件数) */}
          <FileUploader files={[]} onChange={onPicked} configured={configured} maxFiles={Math.max(remaining, 0)} pickMany note={` 1回に${SLIP_BATCH_MAX}件まで。`} />
        </div>
      )}

      {items.length > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-bold">選んだ納品書 {items.length}件</h2>
            {started && (
              <span className="text-sm text-ink-muted tabular-nums">
                済み {finished} / {items.length}
              </span>
            )}
          </div>
          {started && (
            <span className="h-2 overflow-hidden rounded-full bg-[#EEEDEA]" aria-hidden="true">
              <span className="block h-2 rounded-full bg-success transition-[width]" style={{ width: `${(finished / items.length) * 100}%` }} />
            </span>
          )}
          <ul className="flex flex-col">
            {items.map((it, i) => (
              <li key={it.file.key} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
                {it.file.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.file.previewUrl} alt={`${i + 1}件目の写真`} className="size-12 shrink-0 rounded border border-line object-cover" />
                ) : (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded border border-line bg-canvas text-xs font-bold text-ink-muted">PDF</span>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                  <span className="truncate" title={it.file.name}>
                    {i + 1}. {it.file.name}
                  </span>
                  {it.detail && <span className="text-xs text-ink-muted">{it.detail}</span>}
                  {it.warning && <span className="text-xs text-warning">⚠ {it.warning}</span>}
                  {it.slipId && FINISHED.includes(it.state) && (
                    <a href={`${slipsUrl}/${encodeURIComponent(it.slipId)}`} className="text-xs font-bold text-primary hover:underline">
                      開いて確かめる ›
                    </a>
                  )}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${STATE_VIEW[it.state].tone}`}>{STATE_VIEW[it.state].label}</span>
                {!started && (
                  <button
                    type="button"
                    aria-label={`${it.file.name} を外す`}
                    onClick={() => remove(it.file.key)}
                    className="flex size-8 shrink-0 items-center justify-center rounded-full text-danger hover:bg-canvas"
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!started && (
        <>
          <Button variant="primary" size="lg" className="w-full" disabled={items.length === 0} onClick={() => void start()}>
            {items.length > 0 ? `${items.length}件を上げて読み取る` : "上げて読み取る"}
          </Button>
          <p className="text-sm text-ink-muted">
            {items.length === 0 ? "納品書の写真かPDFを選ぶと押せます。" : "1件ずつ順に読み取ります（1件10〜30秒）。読み取りの途中で画面を閉じても、上げた納品書は残ります。"}
          </p>
        </>
      )}

      {running && <Alert tone="info">上げています・読み取っています。終わるまで、この画面を開いたままにしてください。</Alert>}

      {allFinished && (
        <div className="flex flex-col gap-2">
          <Alert tone={okCount === items.length ? "success" : "warning"}>
            {items.length}件のうち{okCount}件を読み取りました。管理画面の「納品書」で、写真と見比べて確定してください。
          </Alert>
          <a href={`${slipsUrl}?status=draft`} className={buttonClassName("primary", "lg", "w-full")}>
            確かめ中の納品書を開く
          </a>
          <Button variant="secondary" className="w-full" onClick={reset}>
            続けて上げる
          </Button>
        </div>
      )}
    </div>
  );
}
