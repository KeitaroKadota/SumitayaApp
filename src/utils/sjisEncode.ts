// 文字列を Shift_JIS(Windows の CP932)のバイト列にする(B-02 10章 送り状CSV)。サーバーだけで使う。
// 外部のライブラリを足さず、Node の TextDecoder("shift_jis") で全部の2バイトの文字を読み、逆引きの表を1回だけ作る。
// Shift_JIS に無い文字(絵文字・一部の旧字など)は「？」にする(何文字を置き換えたかを返す)。

let table: Map<string, number> | null = null;

const buildTable = (): Map<string, number> => {
  const map = new Map<string, number>();
  const decoder = new TextDecoder("shift_jis");
  // 半角カナ(0xA1〜0xDF)
  for (let b = 0xa1; b <= 0xdf; b++) {
    const ch = decoder.decode(new Uint8Array([b]));
    if (ch !== "�" && !map.has(ch)) map.set(ch, b);
  }
  // 2バイトの文字。同じ文字が2か所にある(NEC・IBM の拡張文字)ときは先に見つけたほう。
  // 0xED・0xEE(NEC 選定 IBM 拡張)は、IBM 拡張(0xFA〜)と重なるので使わない(WHATWG の決まりと同じ)
  for (let lead = 0x81; lead <= 0xfc; lead++) {
    if ((lead > 0x9f && lead < 0xe0) || lead === 0xed || lead === 0xee) continue;
    for (let trail = 0x40; trail <= 0xfc; trail++) {
      if (trail === 0x7f) continue;
      const ch = decoder.decode(new Uint8Array([lead, trail]));
      if (ch.length === 1 && ch !== "�" && !map.has(ch)) map.set(ch, (lead << 8) | trail);
    }
  }
  return map;
};

const REPLACEMENT = 0x8148; // 「？」

export const encodeShiftJis = (text: string): { bytes: Uint8Array; replaced: number } => {
  table ??= buildTable();
  const out: number[] = [];
  let replaced = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code < 0x80) {
      out.push(code);
      continue;
    }
    const sjis = table.get(ch);
    if (sjis === undefined) {
      replaced += 1;
      out.push(REPLACEMENT >> 8, REPLACEMENT & 0xff);
    } else if (sjis > 0xff) out.push(sjis >> 8, sjis & 0xff);
    else out.push(sjis);
  }
  return { bytes: Uint8Array.from(out), replaced };
};
