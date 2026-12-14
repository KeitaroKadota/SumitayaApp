// 1時間おきの取り込みの入口(00_共通設計 7.1.1)。
// Vercel の定期実行(vercel.json の crons)が、日本時間 8:00〜20:00 の毎時0分(UTC "0 23,0-11 * * *")に GET で呼ぶ。
// 認証は毎朝の入口(/api/cron/daily)と同じ(CMN-03 CH-14)。
import { NextResponse, type NextRequest } from "next/server";
import { runHourlyJobs } from "@/utils/cronHourly";

// CROSS MALL(注文・在庫それぞれ45秒まで)と楽楽(45秒まで)・AIの見分けのため
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  // CH-14: Authorization が Bearer {CRON_SECRET} と同じであること。CRON_SECRET が無いときはだれからの呼び出しも 401
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 1つが失敗しても次に進む。失敗があっても 200 を返す(次の時にやり直す)
  return NextResponse.json(await runHourlyJobs());
}
