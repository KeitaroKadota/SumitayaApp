import { requireLogin } from "@/utils/auth";
import { renderManualPage } from "../manualPages";

// 操作マニュアルの各ページ(/admin/manual/<id>)。ないページは目次へ戻す
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireLogin(`/admin/manual/${encodeURIComponent(slug)}`);
  const html = await renderManualPage(slug);
  if (!html) return Response.redirect(new URL("/admin/manual", _request.url), 302);
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
