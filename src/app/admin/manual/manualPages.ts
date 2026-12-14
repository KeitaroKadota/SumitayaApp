// 操作マニュアルを、画面ごとのページに切り分ける(2026-12-14)。
// 本文は manual.html の1つだけを直せばよいように、表示のたびに(サーバーの起動後1回だけ)切り分ける。
// - 目次のページ: /admin/manual（表紙と目次）
// - 各ページ: /admin/manual/<id>（<section class="sec" id="..."> ごと。節のない章（全体図・毎日の流れ・困ったとき）は章ごと）
// - ページ内のリンク(href="#id")は、そのidがあるページへのリンクに書き換える
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const MANUAL_BASE = "/admin/manual";

type ManualPage = { slug: string; title: string; partTitle: string; html: string };
type Manual = { head: string; cover: string; toc: string; footer: string; pages: ManualPage[]; idToSlug: Map<string, string> };

// AIのマーク（<span class="aimark">）は、ページの名前（タブ・前後のページ）には入れない
const stripTags = (s: string) => s.replace(/<span class="aimark[^"]*"[^>]*>[^<]*<\/span>/g, "").replace(/<[^>]*>/g, "").trim();
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const between = (src: string, start: string, end: string, from = 0) => {
  const s = src.indexOf(start, from);
  if (s < 0) throw new Error(`manual.html に ${start} がありません`);
  const e = src.indexOf(end, s);
  if (e < 0) throw new Error(`manual.html に ${end} がありません`);
  return { text: src.slice(s, e + end.length), end: e + end.length };
};

const parse = (src: string): Manual => {
  const head = src.slice(0, src.indexOf("</head>"));
  const cover = between(src, '<div class="cover">', "</div>").text;
  const tocPart = between(src, '<nav class="toc"', "</nav>");
  const footerStart = src.indexOf('<p class="muted" style="text-align:center');
  const mainEnd = src.lastIndexOf("</main>");
  const footer = src.slice(footerStart < 0 ? mainEnd : footerStart, mainEnd);
  const body = src.slice(tocPart.end, footerStart < 0 ? mainEnd : footerStart);

  const pages: ManualPage[] = [];
  const idToSlug = new Map<string, string>();
  const partRe = /<h2 class="part" id="([^"]+)">([\s\S]*?)<\/h2>/g;
  const parts = [...body.matchAll(partRe)];
  parts.forEach((m, i) => {
    const partId = m[1];
    const partTitle = stripTags(m[2].replace(/<span class="mk">[\s\S]*?<\/span>/, ""));
    const contentStart = (m.index ?? 0) + m[0].length;
    const contentEnd = i + 1 < parts.length ? (parts[i + 1].index ?? body.length) : body.length;
    const content = body.slice(contentStart, contentEnd).replace(/<!--[\s\S]*?-->/g, "");
    const sections = [...content.matchAll(/<section class="sec" id="([^"]+)">[\s\S]*?<\/section>/g)];
    if (sections.length === 0) {
      pages.push({ slug: partId, title: partTitle, partTitle, html: m[0] + content });
      return;
    }
    // 章の頭の説明（「この分野の画面は社長だけ」など）は、その章の各ページの上に出す
    const intro = sections.reduce((s, sec) => s.replace(sec[0], ""), content).trim();
    sections.forEach((sec) => {
      const h2 = sec[0].match(/<h2>([\s\S]*?)<\/h2>/);
      pages.push({ slug: sec[1], title: h2 ? stripTags(h2[1]) : sec[1], partTitle, html: (intro ? intro + "\n" : "") + sec[0] });
    });
    idToSlug.set(partId, sections[0][1]);
  });
  for (const p of pages) {
    for (const idm of p.html.matchAll(/\sid="([^"]+)"/g)) if (!idToSlug.has(idm[1])) idToSlug.set(idm[1], p.slug);
    idToSlug.set(p.slug, p.slug);
  }
  return { head, cover, toc: tocPart.text, footer, pages, idToSlug };
};

let cache: Promise<Manual> | null = null;
const loadManual = () => {
  cache ??= readFile(join(process.cwd(), "src/app/admin/manual/manual.html"), "utf8").then(parse);
  cache.catch(() => (cache = null));
  return cache;
};

// href="#id" を、id のあるページへのリンクにする（同じページの中なら #id のまま）
const rewriteLinks = (html: string, m: Manual, currentSlug: string | null) =>
  html.replace(/href="#([^"]+)"/g, (all, id: string) => {
    const slug = m.idToSlug.get(id);
    if (!slug) return all;
    if (slug === currentSlug) return all;
    return `href="${MANUAL_BASE}/${slug}${id === slug ? "" : `#${id}`}"`;
  });

const EXTRA_STYLE = `<style>
  header a.brand { text-decoration: none; }
  .navlinks { display: flex; gap: 16px; align-items: center; }
  .pager { display: flex; justify-content: space-between; gap: 12px; margin: 32px 0 8px; flex-wrap: wrap; }
  .pager a { flex: 1 1 240px; display: block; padding: 12px 14px; border: 1px solid var(--line, #d8d2c4); border-radius: 8px; background: var(--surface, #fff); text-decoration: none; }
  .pager a small { display: block; color: var(--muted, #6b6b6b); font-size: 12px; }
  .pager a.next { text-align: right; }
  .partname { font-size: 13px; color: var(--muted, #6b6b6b); margin: 8px 0 0; }
</style>`;

const header = () => `<header>
  <div class="wrap top">
    <a class="brand" href="${MANUAL_BASE}">祭すみたや 業務支援システム 操作マニュアル</a>
    <span class="navlinks"><a class="back" href="${MANUAL_BASE}">目次</a><a class="back" href="/admin">← 管理画面へ戻る</a></span>
  </div>
</header>`;

const doc = (m: Manual, title: string, main: string) =>
  m.head.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`) +
  EXTRA_STYLE +
  `</head>\n<body>\n${header()}\n<main class="wrap">\n${main}\n${m.footer}</main>\n</body>\n</html>\n`;

/** 目次のページ。昔の1枚のときのリンク（/admin/manual#s-abc など）は、そのページへ移す */
export const renderManualIndex = async () => {
  const m = await loadManual();
  const map = JSON.stringify(Object.fromEntries(m.idToSlug)).replace(/</g, "\\u003c");
  const script = `<script>(function(){var m=${map};var h=location.hash.slice(1);if(h&&m[h]){location.replace("${MANUAL_BASE}/"+m[h]+(h===m[h]?"":"#"+h));}})();</script>`;
  return doc(m, "祭すみたや 業務支援システム 操作マニュアル", m.cover + "\n" + rewriteLinks(m.toc, m, null) + "\n" + script);
};

/** 各ページ。ないページなら null */
export const renderManualPage = async (slug: string) => {
  const m = await loadManual();
  const i = m.pages.findIndex((p) => p.slug === slug);
  if (i < 0) return null;
  const p = m.pages[i];
  const prev = m.pages[i - 1];
  const next = m.pages[i + 1];
  const pager = `<nav class="pager" aria-label="前後のページ">
  ${prev ? `<a class="prev" href="${MANUAL_BASE}/${prev.slug}"><small>← 前のページ（${escapeHtml(prev.partTitle)}）</small>${escapeHtml(prev.title)}</a>` : `<a class="prev" href="${MANUAL_BASE}"><small>← 戻る</small>目次</a>`}
  ${next ? `<a class="next" href="${MANUAL_BASE}/${next.slug}"><small>次のページ（${escapeHtml(next.partTitle)}） →</small>${escapeHtml(next.title)}</a>` : `<a class="next" href="${MANUAL_BASE}"><small>戻る →</small>目次</a>`}
</nav>`;
  const partLine = p.title === p.partTitle || p.html.includes('class="crumb"') ? "" : `<p class="partname">${escapeHtml(p.partTitle)}</p>\n`;
  return doc(m, `${p.title}｜操作マニュアル`, partLine + rewriteLinks(p.html, m, p.slug) + "\n" + pager);
};
