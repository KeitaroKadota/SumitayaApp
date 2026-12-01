// G03 出荷待ちの一覧の「送り状のCSVを出力する」(EV-15)・「出荷済みにする」(EV-14)。
// 送り状のCSV(Shift_JIS)をファイルとして返すため、Server Action ではなく Route Handler にした(フォームから普通に送る)。
// 権限は orders。だめなら 403。届け先などの個人情報が入るのでブラウザに残さない(no-store)。
import { NextResponse } from "next/server";
import { canAccess, getCurrentEmployee } from "@/utils/auth";
import { isSameOrigin } from "@/utils/crossmall/importChecks";
import { getCompanySettings } from "@/utils/invoicesServer";
import { todayJST } from "@/utils/jst";
import { buildSlipCsvText } from "@/utils/shippingRules";
import {
  SHIPPING_URL,
  loadSlipTargets,
  markShipmentsShipped,
  markSlipsExported,
  syncShipmentTask,
  validShipmentIds,
} from "@/utils/shipments";
import { encodeShiftJis } from "@/utils/sjisEncode";

const back = (request: Request, query: string) => NextResponse.redirect(new URL(`${SHIPPING_URL}?${query}`, request.url), 303);

export async function POST(request: Request) {
  // 手順1
  const me = await getCurrentEmployee();
  if (!me || me.mustChangePassword || !canAccess(me.roles, "orders"))
    return new Response("権限がありません。", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  if (!isSameOrigin(request)) return new Response("この画面から操作してください。", { status: 403 });

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const ids = validShipmentIds(form.getAll("shipment_id").map(String));
  // CH-21 1件以上選ぶ
  if (ids.length === 0) return back(request, "error=none_selected");

  if (intent === "shipped") {
    // EV-14 手順2・3: 出荷待ちのものだけ出荷済みにし、タスクを出し直す
    const n = await markShipmentsShipped(ids, me.id);
    await syncShipmentTask();
    return back(request, `shipped=${n}`);
  }

  if (intent !== "csv") return back(request, "error=bad_request");

  // EV-15 手順2: 出荷待ちの注文を読む。CH-27 届け先がそろっていない注文があれば出力しない
  const targets = await loadSlipTargets(ids);
  if (targets.length === 0) return back(request, "error=none_selected");
  const bad = targets.filter((t) => t.problem);
  if (bad.length > 0) return back(request, `error=address&n=${bad.length}`);
  // 手順3: ご依頼主は自社の情報(E-05 と同じ company_settings)。無ければ空で出す(ロジデンEX の取り込みの設定で固定できる)
  const company = await getCompanySettings();
  const sender = {
    name: company?.companyName ?? "",
    postalCode: company?.postalCode ?? null,
    address: company?.address ?? null,
    tel: company?.tel ?? null,
  };
  // 手順4: Shift_JIS にする(【仮】B-02-仮-29)
  const today = todayJST();
  const { bytes } = encodeShiftJis(buildSlipCsvText(targets, sender, today));
  // 手順5: 出力した印を付ける
  await markSlipsExported(targets.map((t) => t.shipmentId));

  const fileName = `送り状_${today.replaceAll("-", "")}_${targets.length}件.csv`;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "text/csv; charset=Shift_JIS",
      "Content-Disposition": `attachment; filename="okurijo.csv"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
