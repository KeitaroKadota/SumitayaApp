// 操作マニュアルを、画面ごとのページに切り分ける(2026-12-14)。
// 本文は manual.html の1つだけを直せばよいように、表示のたびに(サーバーの起動後1回だけ)切り分ける。
// - 目次のページ: /admin/manual（表紙と目次）
// - 各ページ: /admin/manual/<id>（<section class="sec" id="..."> ごと。節のない章（全体図・毎日の流れ・困ったとき）は章ごと）
// - ページ内のリンク(href="#id")は、そのidがあるページへのリンクに書き換える
// - 左に目次（管理画面の左メニューと同じ形。今のページに色が付く）、右に本文を画面の幅いっぱいに出す（2026-12-14 角田さん依頼）
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const MANUAL_BASE = "/admin/manual";

type ManualPage = { slug: string; title: string; partId: string; partMark: string; partTitle: string; ai: "ai" | "ref" | null; html: string };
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
    const partMark = stripTags(m[2].match(/<span class="mk">([\s\S]*?)<\/span>/)?.[1] ?? "");
    const base = { partId, partMark, partTitle };
    const contentStart = (m.index ?? 0) + m[0].length;
    const contentEnd = i + 1 < parts.length ? (parts[i + 1].index ?? body.length) : body.length;
    const content = body.slice(contentStart, contentEnd).replace(/<!--[\s\S]*?-->/g, "");
    const sections = [...content.matchAll(/<section class="sec" id="([^"]+)">[\s\S]*?<\/section>/g)];
    if (sections.length === 0) {
      pages.push({ ...base, slug: partId, title: partTitle, ai: null, html: m[0] + content });
      return;
    }
    // 章の頭の説明（「この分野の画面は社長だけ」など）は、その章の各ページの上に出す
    const intro = sections.reduce((s, sec) => s.replace(sec[0], ""), content).trim();
    sections.forEach((sec) => {
      const h2 = sec[0].match(/<h2>([\s\S]*?)<\/h2>/);
      const h2html = h2?.[1] ?? "";
      const ai = h2html.includes('class="aimark ref"') ? "ref" : h2html.includes('class="aimark"') ? "ai" : null;
      pages.push({ ...base, slug: sec[1], title: h2 ? stripTags(h2[1]) : sec[1], ai, html: (intro ? intro + "\n" : "") + sec[0] });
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
  /* 左の目次・右の本文 */
  header { position: sticky; top: 0; z-index: 10; }
  header .topbar { max-width: none; margin: 0; padding: 10px 24px; }
  .mlayout { display: grid; grid-template-columns: 272px minmax(0, 1fr); align-items: start; }
  .mnav { position: sticky; top: 56px; height: calc(100vh - 56px); overflow-y: auto; background: var(--surface); border-right: 1px solid var(--line); padding: 12px 10px 32px; font-size: 14px; line-height: 1.5; }
  .mnav a { display: block; padding: 5px 10px; border-radius: 6px; color: var(--ink); text-decoration: none; }
  .mnav a:hover { background: var(--primary-soft); }
  .mnav a.current { background: var(--primary); color: #fff; font-weight: bold; }
  .mnav a.current .aimark { background: #fff; color: var(--ai); }
  .mnav .mnav-part { display: block; margin: 14px 0 2px; padding: 4px 10px; font-weight: bold; color: var(--primary); }
  .mnav a.mnav-part { margin: 14px 0 2px; }
  .mnav a.mnav-part.current { color: #fff; }
  .mnav .mnav-mk { display: inline-block; min-width: 22px; margin-right: 6px; padding: 0 5px; border-radius: 4px; background: var(--primary); color: #fff; font-size: 12px; text-align: center; }
  .mnav a.current .mnav-mk { background: #fff; color: var(--primary); }
  .mnav ul { list-style: none; margin: 0; padding: 0 0 0 10px; }
  .mnav .aimark { margin-left: 6px; font-size: 11px; padding: 0 6px; }
  .mmain { min-width: 0; padding: 8px 40px 48px; }
  @media (max-width: 900px) {
    .mlayout { display: block; }
    .mnav { display: none; }
    .mmain { padding: 8px 16px 40px; }
    header .topbar { padding: 10px 16px; }
  }
  @media print {
    header { position: static; }
    .mlayout { display: block; }
    .mnav, .pager { display: none; }
  }
</style>`;

const AI_BADGE = '<span class="aimark" title="この画面ではAIが働きます">AI</span>';
const REF_BADGE = '<span class="aimark ref" title="ここに登録した内容をAIが使います">AIの材料</span>';

// 左の目次。章ごとにまとめ、節が1つだけの章（全体図・毎日の流れ・困ったとき）は章の名前だけを出す
const sidebar = (m: Manual, currentSlug: string | null) => {
  const groups: { key: string; mark: string; title: string; pages: ManualPage[] }[] = [];
  for (const p of m.pages) {
    const last = groups[groups.length - 1];
    if (last && last.key === p.partId) last.pages.push(p);
    else groups.push({ key: p.partId, mark: p.partMark, title: p.partTitle, pages: [p] });
  }
  const mk = (mark: string) => (mark ? `<span class="mnav-mk">${escapeHtml(mark)}</span>` : "");
  const badge = (p: ManualPage) => (p.ai === "ai" ? AI_BADGE : p.ai === "ref" ? REF_BADGE : "");
  const classAttr = (...names: string[]) => {
    const list = names.filter(Boolean).join(" ");
    return list ? ` class="${list}"` : "";
  };
  const link = (p: ManualPage, cls = "") =>
    `<a${classAttr(cls, p.slug === currentSlug ? "current" : "")} href="${MANUAL_BASE}/${p.slug}"${p.slug === currentSlug ? ' aria-current="page"' : ""}>`;
  const body = groups
    .map((g) => {
      if (g.pages.length === 1 && g.pages[0].title === g.title) return `${link(g.pages[0], "mnav-part")}${mk(g.mark)}${escapeHtml(g.title)}</a>`;
      const items = g.pages.map((p) => `<li>${link(p)}${escapeHtml(p.title)}${badge(p)}</a></li>`).join("");
      return `<div class="mnav-part">${mk(g.mark)}${escapeHtml(g.title)}</div><ul>${items}</ul>`;
    })
    .join("\n");
  const top = `<a${classAttr(currentSlug === null ? "current" : "")} href="${MANUAL_BASE}">表紙・目次</a>`;
  return `<nav class="mnav" aria-label="目次">${top}\n${body}</nav>`;
};

const header = () => `<header>
  <div class="wrap top topbar">
    <a class="brand" href="${MANUAL_BASE}">祭すみたや 業務支援システム 操作マニュアル</a>
    <span class="navlinks"><a class="back" href="${MANUAL_BASE}">目次</a><a class="back" href="/admin">← 管理画面へ戻る</a></span>
  </div>
</header>`;

// 今のページが左の目次の見える所に来るようにする
const SCROLL_SCRIPT = `<script>(function(){var a=document.querySelector(".mnav a.current");if(a)a.scrollIntoView({block:"center"});})();</script>`;

const doc = (m: Manual, title: string, main: string, currentSlug: string | null) =>
  m.head.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`) +
  EXTRA_STYLE +
  `</head>\n<body>\n${header()}\n<div class="mlayout">\n${sidebar(m, currentSlug)}\n<main class="mmain">\n${main}\n${m.footer}</main>\n</div>\n${SCROLL_SCRIPT}\n</body>\n</html>\n`;

/** 目次のページ。昔の1枚のときのリンク（/admin/manual#s-abc など）は、そのページへ移す */
export const renderManualIndex = async () => {
  const m = await loadManual();
  const map = JSON.stringify(Object.fromEntries(m.idToSlug)).replace(/</g, "\\u003c");
  const script = `<script>(function(){var m=${map};var h=location.hash.slice(1);if(h&&m[h]){location.replace("${MANUAL_BASE}/"+m[h]+(h===m[h]?"":"#"+h));}})();</script>`;
  return doc(m, "祭すみたや 業務支援システム 操作マニュアル", m.cover + "\n" + rewriteLinks(m.toc, m, null) + "\n" + script, null);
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
  return doc(m, `${p.title}｜操作マニュアル`, partLine + rewriteLinks(p.html, m, p.slug) + "\n" + pager, p.slug);
};
