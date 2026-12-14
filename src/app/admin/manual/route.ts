// 操作マニュアル(CMN-01 G05 の「マニュアルはこちら」。2026-12-14 角田さん依頼)。
// 本文は同じフォルダの manual.html(1つで完結したHTML)。ログインしている人だけに返す(だれでも見られる public には置かない)。
// Vercel に manual.html を含めるため、next.config.ts の outputFileTracingIncludes に書いてある。
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { requireLogin } from "@/utils/auth";

export async function GET() {
  await requireLogin("/admin/manual");
  const html = await readFile(join(process.cwd(), "src/app/admin/manual/manual.html"), "utf8");
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
