import { requireLogin } from "@/utils/auth";
import { renderManualIndex } from "./manualPages";

// 操作マニュアルの目次(2026-12-14 画面ごとのページに分けた)。本文は manual.html、切り分けは manualPages.ts
export async function GET() {
  await requireLogin("/admin/manual");
  return new Response(await renderManualIndex(), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
