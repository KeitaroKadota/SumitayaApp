// 楽楽自動応対の API(メール情報取得)を呼ぶ部品(D-01 01 11.2、04 CH-14)。
// - 接続の情報は環境変数 RAKURAKU_BASE_URL・RAKURAKU_API_TOKEN・RAKURAKU_MAILBOX_NO の3つ。どれか無ければ「未接続」で、外には何も送らない。
// - POST {RAKURAKU_BASE_URL}/api/v1/mail/get。ヘッダーは Content-Type: application/json と X-MD-apitoken。本文は JSON。
// - 読むだけ。API で読んでもメールは既読にならない(仕様書)。楽楽自動応対には何も書き込まない。
// DBは読まない。トークンはログに出さない。

// 1回の呼び出しの待ち時間の上限
export const RAKURAKU_REQUEST_TIMEOUT_MS = 20_000;
// 1回に読む通数(仕様書の上限は1000。応答の大きさ5MBまでに収まるよう100にする)
export const RAKURAKU_PAGE_SIZE = 100;
// 続けて呼ぶときの間隔(1分に30回までの制限の内に収める)
const REQUEST_INTERVAL_MS = 2_100;

export type RakurakuApiConfig = { baseUrl: string; token: string; mailboxNo: number };

// CH-14 環境変数から接続の情報を読む。どれか無い・形が違うときは null(未接続)
export const getRakurakuApiConfig = (): RakurakuApiConfig | null => {
  const baseUrl = (process.env.RAKURAKU_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const token = (process.env.RAKURAKU_API_TOKEN ?? "").trim();
  const mailboxRaw = (process.env.RAKURAKU_MAILBOX_NO ?? "").trim();
  if (!baseUrl || !token || !mailboxRaw) return null;
  // https のときだけつなぐ(トークンを平文で流さないため)
  if (!/^https:\/\/[^/\s]+$/.test(baseUrl)) return null;
  if (!/^[1-9]\d{0,8}$/.test(mailboxRaw)) return null;
  return { baseUrl, token, mailboxNo: Number(mailboxRaw) };
};

export const isRakurakuApiConfigured = (): boolean => getRakurakuApiConfig() !== null;

// 1通のメール(使う項目だけ。値は API のまま)
export type RakurakuMail = {
  date: string;
  mailId: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  folder: string;
  trash: string;
  spam: string;
};

export class RakurakuApiError extends Error {}

// 01 11.2 のエラーコードを、画面に出す文にする
const ERROR_MESSAGES: Record<number, string> = {
  1: "楽楽自動応対の API のトークンが正しくありません。",
  4: "楽楽自動応対で、トークンを作ったユーザーに「API連携」「メール閲覧」の権限がありません。",
  6: "楽楽自動応対の API の回数の上限（1分に30回）を超えました。少し待ってからお試しください。",
  7: "楽楽自動応対の API の IP アクセス制限で止まりました（または、メールボックスの番号に入れません）。",
  100: "楽楽自動応対の API に送った値の形が正しくありません。",
  900: "楽楽自動応対が夜間メンテナンス中です。時間をおいてお試しください。",
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let lastCallAt = 0;

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

// 読む項目(01 11.2)
const COLUMNS = ["日付", "メールID", "From", "To", "件名", "本文", "フォルダ", "ゴミ箱", "迷惑メール"];

// メール情報取得を1回呼ぶ。dateFrom は日本時間 "YYYY-MM-DD HH:MM:SS"。古い順に offset 通目(1から数える)から limit 通。
// 失敗(通信・HTTP・status=error)は RakurakuApiError
export const fetchRakurakuMails = async (
  config: RakurakuApiConfig,
  { dateFrom, offset, limit = RAKURAKU_PAGE_SIZE }: { dateFrom: string; offset: number; limit?: number }
): Promise<RakurakuMail[]> => {
  const wait = lastCallAt + REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();

  let res: Response;
  let json: unknown;
  try {
    res = await fetch(`${config.baseUrl}/api/v1/mail/get`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-MD-apitoken": config.token },
      body: JSON.stringify({
        mboxNo: config.mailboxNo,
        dataType: "mail",
        limit,
        offset,
        search: { dateFrom },
        column: COLUMNS,
        order: { "日付": "asc" },
      }),
      signal: AbortSignal.timeout(RAKURAKU_REQUEST_TIMEOUT_MS),
    });
    json = await res.json().catch(() => null);
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new RakurakuApiError(
      timeout ? "楽楽自動応対から時間内に応答がありませんでした。" : "楽楽自動応対につながりませんでした。"
    );
  }

  const body = (json ?? {}) as { status?: unknown; items?: unknown; errors?: { code?: unknown } };
  if (!res.ok || body.status !== "success") {
    const code = Number(body.errors?.code);
    throw new RakurakuApiError(ERROR_MESSAGES[code] ?? `楽楽自動応対の API がエラーを返しました（HTTP ${res.status}${Number.isFinite(code) ? `・コード ${code}` : ""}）。`);
  }
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  return items.map((m) => ({
    date: str(m["日付"]).trim(),
    mailId: str(m["メールID"]).trim(),
    from: str(m["From"]),
    to: str(m["To"]),
    subject: str(m["件名"]),
    body: str(m["本文"]),
    folder: str(m["フォルダ"]),
    trash: str(m["ゴミ箱"]).trim(),
    spam: str(m["迷惑メール"]).trim(),
  }));
};

// From・To は「メールアドレスの配列」を JSON の文字にしたもの(例 ["a@example.com"])。1件目のアドレスを返す。読めなければ ""
export const firstAddress = (value: string): string => {
  const text = value.trim();
  if (!text) return "";
  try {
    const parsed: unknown = JSON.parse(text);
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    if (typeof first === "string") return extractAddress(first);
  } catch {
    // JSON でなければ、文字の中からアドレスを探す
  }
  return extractAddress(text);
};

const extractAddress = (value: string): string => {
  const m = value.match(/[^\s<>"'@,;[\]]+@[^\s<>"'@,;[\]]+/);
  return m ? m[0].toLowerCase() : "";
};

// 画面に結果を渡すときは、文そのものではなく、この表の番号を渡す(URLに載せた文をそのまま出さないため)
export const RAKURAKU_ERROR_TEXTS: readonly string[] = [
  ...Object.values(ERROR_MESSAGES),
  "楽楽自動応対から時間内に応答がありませんでした。",
  "楽楽自動応対につながりませんでした。",
];
export const rakurakuErrorIndex = (message: string | null): number =>
  message ? RAKURAKU_ERROR_TEXTS.indexOf(message) : -1;
