// G02B 納品書をまとめて上げる(スマホ。PCでも使える。C-01 03 EV-13。2026-12-23 角田さん B-1)。機能キー purchasing。
// 1枚の写真・1つのPDFを1件の納品書として、全部を上げてから1件ずつ AI で読み取る。
import Link from "next/link";
import { fullName, requireAccess } from "@/utils/auth";
import { CAPTURE_URL, SLIPS_URL } from "@/utils/deliverySlipServer";
import { getAiUsage } from "@/utils/gemini";
import { listActiveSuppliers } from "@/utils/masters";
import { isStorageConfigured } from "@/utils/storage";
import { AiUsageNotice } from "@/components/AiUsageNotice";
import { BackLink } from "@/components/LinkButton";
import { StaffHeader } from "@/components/StaffHeader";
import { createBatchSlip, readBatchSlip, slipDuplicateNote } from "../actions";
import { BatchCapture } from "./BatchCapture";

// 1件の読み取り(55秒で打ち切り)を待つので、操作の時間の上限を60秒にする(01 10章)
export const maxDuration = 60;

const BATCH_URL = "/purchasing/slips/batch";

export default async function BatchDeliverySlipPage() {
  const me = await requireAccess("purchasing", BATCH_URL);
  const suppliers = await listActiveSuppliers();
  const configured = isStorageConfigured();
  const usage = await getAiUsage();

  return (
    <>
      <StaffHeader name={fullName(me)} />
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
        <div>
          <BackLink href="/" label="ホーム" />
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold">納品書をまとめて上げる</h1>
          <p className="text-sm text-ink-muted">1枚の写真・1つのPDFを、1件の納品書として読み取ります。</p>
          <p className="text-sm">
            何ページもある納品書は{" "}
            <Link href={CAPTURE_URL} className="font-bold text-primary hover:underline">
              1件ずつ上げる
            </Link>{" "}
            から上げてください。
          </p>
        </div>
        <AiUsageNotice usage={usage} />
        <BatchCapture
          create={createBatchSlip}
          read={readBatchSlip}
          duplicateNote={slipDuplicateNote}
          suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
          configured={configured}
          endpoint="/purchasing/slips/files"
          slipsUrl={SLIPS_URL}
        />
      </main>
    </>
  );
}
