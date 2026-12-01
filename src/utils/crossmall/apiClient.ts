// CROSS MALL の WebAPI を呼ぶ部品(B-01 01 9章、03 EV-09、04 CH-15〜CH-17)。
// - 接続の情報は環境変数 CROSSMALL_API_BASE_URL・CROSSMALL_API_ACCOUNT・CROSSMALL_API_KEY の3つ。どれか無ければ「未接続」で、外には何も送らない。
// - リクエストは HTTP GET、応答は XML(UTF-8)。
// - 署名(signing): 「引数をつないだ文字列(値はURLエンコード済み)＋認証鍵」の MD5(16進の小文字)。送る文字列と署名に使う文字列を同じにする。
// - CROSS MALL の管理画面で、つなぐ元のIPアドレスを登録する(IPアクセス制限)。B-01-未-13。
// DBは読まない。値はログに出さない(認証鍵・会社コードを残さないため)。
import { createHash } from "node:crypto";
import { parseCrossmallXml, type CrossmallXmlResult } from "./apiMapping";

// 【仮】1回の呼び出しの待ち時間の上限(B-01-仮-29)
export const REQUEST_TIMEOUT_MS = 20_000;
// 【仮】続けて呼ぶときの間隔(仕様書に回数の上限の記載が無いため、間を少しあける。B-01-仮-29)
export const REQUEST_INTERVAL_MS = 100;

export type CrossmallApiConfig = { baseUrl: string; account: string; key: string };

// 環境変数から接続の情報を読む。どれか無い・形が違うときは null(未接続)
export const getCrossmallApiConfig = (): CrossmallApiConfig | null => {
  const baseUrl = (process.env.CROSSMALL_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const account = (process.env.CROSSMALL_API_ACCOUNT ?? "").trim();
  const key = (process.env.CROSSMALL_API_KEY ?? "").trim();
  if (!baseUrl || !account || !key) return null;
  // https のときだけつなぐ(認証鍵から作る署名を平文で流さないため)
  if (!/^https:\/\/[^/\s]+(\/[^\s]*)?$/.test(baseUrl)) return null;
  return { baseUrl, account, key };
};

export const isCrossmallApiConfigured = (): boolean => getCrossmallApiConfig() !== null;

// 引数の並び(先頭は account)。同じ名前を2回入れてよい(creating_source_type[] など)
export type CrossmallParams = [string, string][];

// 署名つきの引数の文字列を作る(仕様書「２．認証」)。値は encodeURIComponent でエンコードしてからつなぐ
export const buildSignedQuery = (params: CrossmallParams, key: string): string => {
  const query = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const signing = createHash("md5").update(query + key, "utf8").digest("hex");
  return `${query}&signing=${signing}`;
};

export class CrossmallApiError extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let lastCallAt = 0;

// 1回呼んで、応答の XML を読む。失敗(通信・HTTP・GetStatus=error)は CrossmallApiError。
// endpoint は get_order・get_order_detail・get_diff_stock など(仕様書の「リクエスト名」)
export const callCrossmallApi = async (
  config: CrossmallApiConfig,
  endpoint: string,
  params: CrossmallParams
): Promise<CrossmallXmlResult> => {
  if (!/^[a-z_]+$/.test(endpoint)) throw new CrossmallApiError("呼び出しの名前が正しくありません。");
  const wait = lastCallAt + REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();

  const url = `${config.baseUrl}/${endpoint}?${buildSignedQuery([["account", config.account], ...params], config.key)}`;
  let text: string;
  try {
    const res = await fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new CrossmallApiError(`CROSS MALL から HTTP ${res.status} が返りました（${endpoint}）。`);
    text = await res.text();
  } catch (e) {
    if (e instanceof CrossmallApiError) throw e;
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new CrossmallApiError(
      timeout ? `CROSS MALL から時間内に応答がありませんでした（${endpoint}）。` : `CROSS MALL につながりませんでした（${endpoint}）。`
    );
  }
  const parsed = parseCrossmallXml(text);
  if (!parsed) throw new CrossmallApiError(`CROSS MALL の応答を読めませんでした（${endpoint}）。`);
  if (parsed.status !== "success")
    throw new CrossmallApiError(`CROSS MALL がエラーを返しました（${endpoint}）: ${parsed.message || "内容の記載なし"}`.slice(0, 400));
  return parsed;
};
