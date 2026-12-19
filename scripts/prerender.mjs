#!/usr/bin/env node
/**
 * prerender.mjs — يولّد النسخة الثابتة من الموقع (لمحركات البحث وروبوتات الذكاء الاصطناعي)
 * وملفات السيو من data/content.json، حتى يبقى كل شيء متزامناً مع لوحة التحكم.
 *
 * Generates, from data/content.json (single source of truth):
 *   - the static, no-JavaScript HTML inside the <!--PRE:name--> regions of index.html
 *     (crawlers that do not run JavaScript, e.g. most AI bots, then see the full content)
 *   - canonical + Open Graph + Twitter + JSON-LD (schema.org) in <head>
 *   - sitemap.xml, robots.txt, llms.txt
 *   - the article list inside blog/index.html
 *
 * Usage:   node scripts/prerender.mjs          (write files)
 *          node scripts/prerender.mjs --check  (exit 1 if files are out of date)
 *
 * No dependencies. Node 18+.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(ROOT, f));
const written = [];
function write(f, content) {
  const full = path.join(ROOT, f);
  const old = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
  if (old === content) return;
  written.push(f);
  if (!CHECK) {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

/* ------------------------------ إعدادات ------------------------------ */
// عنوان الموقع يُقرأ من admin/config.yml (site_url). غيّره هناك إذا انتقلت لنطاق خاص.
let SITE = 'https://alaasaleemdesign.github.io/portfolio/';
if (exists('admin/config.yml')) {
  const m = read('admin/config.yml').match(/^site_url:\s*(\S+)/m);
  if (m) SITE = m[1];
}
if (!SITE.endsWith('/')) SITE += '/';
const abs = (p) => new URL(p, SITE).href;

const payload = JSON.parse(read('data/content.json'));
const C = payload.config || payload;
const ASSETS = payload.assets || {};
const A = (k) => ASSETS[k] || k;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const waUrl = (t = '') => `https://wa.me/${C.whatsapp}${t ? '?text=' + encodeURIComponent(t) : ''}`;
const today = new Date().toISOString().slice(0, 10);

function lastmod(files) {
  // تاريخ آخر تعديل: من git إن كانت الملفات غير معدّلة محلياً، وإلا تاريخ اليوم
  try {
    const dirty = execSync(`git status --porcelain -- ${files.join(' ')}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (dirty) return today;
    const d = execSync(`git log -1 --format=%cs -- ${files.join(' ')}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return d || today;
  } catch { return today; }
}

/* ------------------------------ المقالات ------------------------------ */
function meta(html, re) { const m = html.match(re); return m ? m[1].trim() : ''; }
const posts = [];
if (exists('blog')) {
  for (const d of fs.readdirSync(path.join(ROOT, 'blog'), { withFileTypes: true })) {
    if (!d.isDirectory() || !exists(`blog/${d.name}/index.html`)) continue;
    const h = read(`blog/${d.name}/index.html`);
    posts.push({
      slug: d.name,
      url: abs(`blog/${d.name}/`),
      title: meta(h, /<h1[^>]*>([\s\S]*?)<\/h1>/).replace(/<[^>]+>/g, ''),
      description: meta(h, /<meta name="description" content="([^"]*)"/),
      published: meta(h, /<meta property="article:published_time" content="([^"]*)"/) || today,
      modified: meta(h, /<meta property="article:modified_time" content="([^"]*)"/) || meta(h, /<meta property="article:published_time" content="([^"]*)"/) || today,
    });
  }
  posts.sort((a, b) => b.published.localeCompare(a.published));
}

/* ---------------- مقاطع HTML (نفس ترميز الجافاسكريبت في index.html) ---------------- */
const spark = '<svg viewBox="0 0 200 200" aria-hidden="true"><use href="#spark" class="star"/></svg>';
const SW = '<svg class="sw" viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M4 15 C 70 3, 150 22, 296 7"/></svg>';
const userSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c0-4 3.4-6.2 7.5-6.2s7.5 2.200 7.500 6.200"/></svg>';

const R = {};
R.navName = `${esc(C.name)}<i>|</i><span class="en">${esc(C.nameEn)}</span>`;
R.status = esc(`${C.status} · ${C.city}`);
R.h1 = C.hero.map((l, i) => `<span class="ln"><b>${l}</b>${i === C.hero.length - 1 ? SW : ''}</span>`).join('');
R.lead = esc(C.lead);
R.bYears = esc(C.stats[0].n);
R.cNum = C.card.num.replace(/([A-Za-z+]+)/g, '<i>$1</i>');
R.cTxt = esc(C.card.text);
R.stats = C.stats.map((s) => `<div class="sg"><b data-n="${s.n}" data-s="${esc(s.s)}">${esc(s.n)}<i>${esc(s.s)}</i></b><span>${esc(s.l)}</span></div>`).join('');
R.workIntro = esc(C.workIntro);
R.filters = [['all', 'الكل'], ...Object.entries(C.categories)].map(([k, l]) => `<button class="chip" data-k="${k}" aria-pressed="${k === 'all'}">${esc(l)}</button>`).join('');
R.grid = C.works.slice(0, C.initialWorks).map((w, i) => `
    <li class="tile" style="animation-delay:${i * 55}ms">
      <button data-i="${i}" data-cur="عرض" aria-label="عرض عمل ${esc(w.title)}">
        <span class="shot"><img src="${esc(A(w.img))}" alt="${esc(w.title)}، من أعمال ${esc(C.name)}" loading="lazy"></span>
        <span class="cap"><span class="ct"><small>${esc(C.categories[w.cat])}${w.gallery ? ` · ${w.gallery.length - 1} أعمال` : ''}</small><b>${esc(w.title)}</b></span><span class="go"><svg><use href="#arr"/></svg></span></span>
      </button>
    </li>`).join('');
// نسخة نصية كاملة للخدمات (تُستبدل بواجهة التبويبات فور تشغيل الجافاسكريبت)
R.svcList = `<div class="seo-svc">${C.services.map((s) => `<article><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p><ul>${s.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></article>`).join('')}</div>`;
R.steps = C.process.map((s, i) => `<li class="stp rv"><span class="mark">${i + 1}</span><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></li>`).join('');
R.tl = C.experience.map((x) => `<li class="rv"><span class="when">${esc(x.when)}</span><h3>${esc(x.role)}</h3><p class="org">${esc(x.org)}</p><p>${esc(x.text)}</p></li>`).join('');
R.tools = C.tools.map((t) => `<span class="tool">${esc(t)}</span>`).join('');
R.skills = C.skills.map((s) => `<li class="chip">${esc(s)}</li>`).join('');
R.edu = C.education.map((e) => `<li><b>${esc(e.t)}</b><span>${esc(e.s)}</span></li>`).join('');
R.pf = [...C.platforms, { n: 'واتساب', d: 'تواصل مباشر وسريع', u: waUrl('مرحباً علاء، شاهدت البورتفوليو.'), h: C.phoneShown }]
  .map((p) => `<a href="${esc(p.u)}" target="_blank" rel="noopener"><span><b>${esc(p.n)}</b><span class="d">${esc(p.d)}</span><small>${esc(p.h)}</small></span><svg><use href="#arr"/></svg></a>`).join('');
const rv = C.testimonials || [];
R.revT = esc(C.testimonialsTitle);
R.revL = esc(C.testimonialsLead);
R.revGrid = rv.map((t, i) => `
    <figure class="rcard rv${i === 0 ? ' big' : ''}" style="transition-delay:${i * 80}ms">
      <span class="qm" aria-hidden="true">”</span>
      <blockquote>${esc(t.text)}</blockquote>
      <figcaption class="by"><span class="av">${userSvg}</span><span><b>${esc(t.who)}</b></span>${t.tag ? `<span class="tg">${esc(t.tag)}</span>` : ''}</figcaption>
    </figure>`).join('');
R.cTitle = esc(C.contactTitle);
R.numLink = esc(C.phoneShown);
R.clinks = C.platforms.map((p) => `<a href="${esc(p.u)}" target="_blank" rel="noopener">${esc(p.n)}</a>`).join('');
R.typeSel = C.services.map((s) => `<option>${esc(s.title)}</option>`).join('') + '<option>شيء آخر</option>';
R.foot = `© ${new Date().getFullYear()} ${esc(C.name)} | ${esc(C.nameEn)}`;

/* ------------------------------ index.html ------------------------------ */
let html = read('index.html');
const title = meta(html, /<title>([\s\S]*?)<\/title>/);
const description = meta(html, /<meta name="description" content="([^"]*)"/);

function fillRegion(h, name, content) {
  const re = new RegExp(`(<!--PRE:${name}-->)[\\s\\S]*?(<!--/PRE:${name}-->)`);
  if (!re.test(h)) throw new Error(`index.html: missing <!--PRE:${name}--> region`);
  return h.replace(re, (_, a, b) => a + content + b);
}
function setAttr(h, id, attr, val) {
  const re = new RegExp(`(<[a-zA-Z0-9]+\\b[^>]*\\bid="${id}"[^>]*?)(\\s*/?>)`);
  if (!re.test(h)) throw new Error(`index.html: no element with id="${id}"`);
  return h.replace(re, (_, open, close) => {
    const has = new RegExp(`\\s${attr}="[^"]*"`);
    open = has.test(open) ? open.replace(has, ` ${attr}="${esc(val)}"`) : `${open} ${attr}="${esc(val)}"`;
    return open + close;
  });
}

for (const [name, content] of Object.entries(R)) html = fillRegion(html, name, content);
const hello = 'مرحباً علاء، شاهدت البورتفوليو وأرغب بالتحدث عن مشروع.';
html = setAttr(html, 'heroWa', 'href', waUrl(hello));
html = setAttr(html, 'fabWa', 'href', waUrl(hello));
html = setAttr(html, 'numLink', 'href', waUrl());
html = setAttr(html, 'waBig', 'href', waUrl());
html = setAttr(html, 'photo', 'src', A(C.photo));
html = html.replace(/(<link rel="preload" href=")[^"]*(" as="image" fetchpriority="high">)/, (_, a, b) => a + esc(A(C.photo)) + b);
if (rv.length) html = setAttr(html, 'revGrid', 'class', `rgrid n${rv.length}`);

/* ---------------- البيانات المنظّمة (schema.org) + Open Graph ---------------- */
const ogImage = abs('img/og-cover.jpg');
const siteHome = new URL('/', SITE).href;
const personId = `${SITE}#person`;
const person = {
  '@type': 'Person',
  '@id': personId,
  name: C.name,
  alternateName: C.nameEn,
  jobTitle: C.role,
  description: C.lead,
  url: SITE,
  image: abs(A(C.photo)),
  address: { '@type': 'PostalAddress', addressLocality: 'غزة', addressCountry: 'PS' },
  knowsLanguage: ['ar'],
  knowsAbout: C.skills,
  sameAs: C.platforms.map((p) => p.u),
  makesOffer: C.services.map((s) => ({
    '@type': 'Offer',
    itemOffered: { '@type': 'Service', name: s.title, description: s.text, areaServed: 'Worldwide', serviceType: C.categories[s.cat] || s.title },
  })),
};
const graph = [
  { '@type': 'WebSite', '@id': `${siteHome}#website`, url: siteHome, alternateName: [C.name, C.nameEn], name: `${C.name} | ${C.nameEn}`, inLanguage: 'ar', publisher: { '@id': personId } },
  {
    '@type': 'ProfilePage', '@id': `${SITE}#webpage`, url: SITE, name: title, description, inLanguage: 'ar',
    isPartOf: { '@id': `${siteHome}#website` }, about: { '@id': personId }, mainEntity: { '@id': personId },
    primaryImageOfPage: { '@type': 'ImageObject', url: ogImage, width: 1200, height: 630 },
  },
  person,
  {
    '@type': 'ItemList', '@id': `${SITE}#works`, name: 'أعمال مختارة', numberOfItems: C.works.length,
    itemListElement: C.works.map((w, i) => ({
      '@type': 'ListItem', position: i + 1,
      item: { '@type': 'CreativeWork', name: w.title, description: w.desc, image: abs(A(w.img)), creator: { '@id': personId }, inLanguage: 'ar', genre: C.categories[w.cat] },
    })),
  },
];
const ld = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/</g, '\\u003c');
const head = [
  `<link rel="canonical" href="${SITE}">`,
  `<meta property="og:type" content="website">`,
  `<meta property="og:site_name" content="${esc(C.name)} | ${esc(C.nameEn)}">`,
  `<meta property="og:locale" content="ar_AR">`,
  `<meta property="og:title" content="${esc(title)}">`,
  `<meta property="og:description" content="${esc(description)}">`,
  `<meta property="og:url" content="${SITE}">`,
  `<meta property="og:image" content="${ogImage}">`,
  `<meta property="og:image:width" content="1200">`,
  `<meta property="og:image:height" content="630">`,
  `<meta property="og:image:alt" content="${esc(C.name)}، ${esc(C.role)} من غزة، فلسطين">`,
  `<meta name="twitter:card" content="summary_large_image">`,
  `<meta name="twitter:title" content="${esc(title)}">`,
  `<meta name="twitter:description" content="${esc(description)}">`,
  `<meta name="twitter:image" content="${ogImage}">`,
  `<script type="application/ld+json">\n${ld}\n</script>`,
].join('\n');
html = fillRegion(html, 'head', '\n' + head + '\n');

// Build the first view from the same public CMS snapshot as the SEO content.
// Escape '<' so a text field can never terminate the inert JSON script element.
const snapshot = JSON.stringify(payload).replace(/</g, '\\u003c');
const dataTag = '<script type="application/json" id="portfolio-data">' + snapshot + '</script>';
if (html.includes('id="portfolio-data"')) {
  html = html.replace(/<script type="application\/json" id="portfolio-data">[\s\S]*?<\/script>/, () => dataTag);
} else {
  html = html.replace(/<script>\s*(?=\/\* =+)/, () => dataTag + '\n<script>\n');
}
if (!html.includes(dataTag)) throw Error('Expected portfolio boot script not found');
html = html.replace(/    const response = await fetch\("data\/content\.json"[\s\S]*?const payload = await response\.json\(\);/,
  '    const payload = JSON.parse(document.getElementById("portfolio-data").textContent);');

// Paint the intro as soon as the browser reaches it, even on slow connections.
const introText = {
  iName: C.name.split(' ').map(w => '<span><b>' + esc(w) + '</b></span>').join(''),
  iSub: esc(C.role + '، ' + C.city),
  iEn: esc(C.nameEn)
};
for (const [id, text] of Object.entries(introText)) {
  html = html.replace(new RegExp('(<(div|p)[^>]* id="' + id + '">)[\\s\\S]*?(</\\2>)'),
    (_, start, tag, end) => start + text + end);
}
html = html.replace(/^\$\("#(?:iName|iEn|iSub)"\)\.(?:innerHTML|textContent) = .*;$/gm, '')
  .replace(/^\$\("#photo"\)\.src = A\(C\.photo\);$/m, '')
  .replace(/<link rel="preload" href="fonts\/thmanyah-(?:500|700)\.woff2"[^>]*>\s*/g, '')
  .replace('D = 2300;', 'D = 1850;')
  .replace(/(class="shot"><img src="[^"]*" alt="[^"]*" loading="lazy")(?: decoding="async" fetchpriority="low")?>/g,
    '$1 decoding="async" fetchpriority="low">')
  .replace('class="main" id="gMain" src=', 'class="main" id="gMain" fetchpriority="high" decoding="async" src=')
  .replace('alt="" loading="lazy"></button>', 'alt="" loading="lazy" decoding="async" fetchpriority="low"></button>');

// The builder already wrote the first grid. Keep its nodes and click handlers.
html = html.replace(/^renderGrid\(\);$/m, () => [
  'shown = C.works.slice(0, C.initialWorks);',
  'if (!shown.length || $("#grid").querySelectorAll("button[data-i]").length !== shown.length) renderGrid();',
  'else {',
  '  const more = $("#moreBtn");',
  '  more.hidden = shown.length >= C.works.length;',
  '  more.textContent = "عرض كل الأعمال (" + C.works.length + ")";',
  '}'
].join('\n'));



// Generate disposable, content-addressed previews only in the Pages build.
// Keep original files and CMS paths untouched. Missing codecs fall back to originals.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
const requireLocal = createRequire(import.meta.url);
let sharp;
try {
  try { sharp = requireLocal('sharp'); }
  catch {
    if (process.env.GITHUB_ACTIONS !== 'true' || CHECK) throw Error('No local sharp');
    const temp = fs.mkdtempSync(path.join(os.tmpdir(),'portfolio-codec-'));
    execFileSync('npm', ['install','--prefix',temp,'--ignore-scripts','--include=optional',
      '--no-audit','--no-fund','--fetch-retries=1','sharp@0.34.5'],
      {cwd:temp, timeout:90000, stdio:'inherit'});
    sharp = createRequire(path.join(temp,'package.json'))('sharp');
  }
} catch(e) { console.warn('Preview encoder unavailable. Keeping original images.',e.message); }

const views = Object.create(null);
const covers = Object.create(null), thumbs = Object.create(null);
const hero = A(C.photo);
let quick = '';
const generated = new Map();
async function preview(src, width, q, inline=false) {
  if (!sharp || typeof src !== 'string' || !/^img\/.+\.(webp|png|jpe?g|avif)$/i.test(src)) return '';
  const filename=path.resolve(ROOT,src);
  if(!filename.startsWith(path.join(ROOT,'img')+path.sep) || !fs.existsSync(filename)) return '';
  const key=JSON.stringify([src,width,q,inline]);
  if(generated.has(key)) return generated.get(key);
  try {
    const original=fs.statSync(filename).size;
    const buf=await sharp(filename,{limitInputPixels:50000000}).rotate()
      .resize({width,withoutEnlargement:true}).webp({quality:q,effort:4}).toBuffer();
    if(inline) return buf.length < Math.min(original,18000) ? 'data:image/webp;base64,'+buf.toString('base64') : '';
    if(buf.length>=original*0.94) return '';
    const dest='img/preview-auto/'+createHash('sha256').update(buf).digest('hex').slice(0,20)+'.webp';
    if(!CHECK) {
      fs.mkdirSync(path.dirname(path.join(ROOT,dest)),{recursive:true});
      fs.writeFileSync(path.join(ROOT,dest),buf);
    }
    generated.set(key,dest);
    return dest;
  } catch(e) {console.warn('Using original:',src,e.message);return '';}
}
quick=await preview(hero,224,70,true);
for(const w of C.works) {
  const src=A(w.img), cover=await preview(src,800,85);
  if(cover) covers[src]=cover;
  for(const k of w.gallery || [w.img]) {
    const file=A(k), thumb=await preview(file,144,75);
    if(thumb) thumbs[file]=thumb;
    const view=covers[file] || await preview(file,1000,85);
    if(view) views[file]=view;
  }
}
console.log('Gallery display previews:',Object.keys(views).length);
console.log('Image previews:',Object.keys(covers).length,'covers,',Object.keys(thumbs).length,'thumbnails, portrait:',!!quick);

// Clean up any output from an earlier local build before regenerating.
html=html.replace(/<img id="quick-photo"[^>]*>/g,'')
  .replace(/<style id="photo-motion">[\s\S]*?<\/style>/g,'')
  .replace(/<script id="preview-links">[\s\S]*?<\/script>/g,'');
const preload=html.match(/<link rel="preload" href="[^"]+" as="image" fetchpriority="high">/);
if(preload) html=html.replace(preload[0],'').replace('<meta charset="utf-8">',m=>m+preload[0]);
html=html.replace('</style>', '</style><style id="photo-motion">.hero .art{transition:opacity .34s ease,transform .58s var(--ease)}.art.reveal-now{opacity:1;transform:none}</style>')
  .replace(/intro\.classList\.add\("go"\);( document\.getElementById\("art"\)\.classList\.add\("reveal-now"\);)?/,
    'intro.classList.add("go"); document.getElementById("art").classList.add("reveal-now");');
if(quick) html=html.replace('<img class="fig" id="photo"',m=>'<img id="quick-photo" class="fig" alt="" aria-hidden="true" src="'+quick+'">'+m);
const table=JSON.stringify({covers,thumbs,views}).replace(/</g,'\\u003c');
const links='<script id="preview-links">const portfolioImages='+table+';'+
  '(function(){const p=document.getElementById("photo"),q=document.getElementById("quick-photo");'+
  'if(!p||!q)return;function ready(){if(p.naturalWidth)q.remove();}'+
  'p.addEventListener("load",ready,{once:true});if(p.complete)ready();})();</script>';
html=html.replace('<script type="application/json" id="portfolio-data">',m=>links+m);
let cardIndex=0;
html=html.replace(/<span class="shot"><img src="([^"]+)"([^>]*?) loading="lazy" decoding="async" fetchpriority="low">/g,
 (tag,src,alt)=>{
   if(src.includes('$'+'{')) return tag.replace(src,'$'+'{esc(portfolioImages.covers[A(w.img)] || A(w.img))}').replace('fetchpriority="low"','fetchpriority="auto"');
   const file=A(C.works[cardIndex]?.img);
   const url=covers[file] && esc(file)===src ? covers[file]:src;
   const loading=cardIndex++<3 ? 'eager':'lazy';
   return '<span class="shot"><img src="'+url+'"'+alt+' loading="'+loading+'" decoding="async" fetchpriority="auto">';
 });
html=html.replace('src="$'+'{esc(A(k))}" alt="" loading="lazy"', 'src="$'+'{esc(portfolioImages.thumbs[A(k)] || A(k))}" alt="" loading="lazy"');


// The dialog renders a screen-sized file, with the original available on click.
function galleryController(gal) {
  const link = document.getElementById('galleryOriginal');
  let ticket = 0, warm, timer;
  const sources = portfolioImages.views || {};
  const thumbs = portfolioImages.thumbs;
  const covers = portfolioImages.covers;
  function stop() {
    clearTimeout(timer);
    if (warm) warm.removeAttribute('src');
    warm = null;
  }
  const modalNode = link.closest('dialog');
  const cleanup = () => { ++ticket; stop(); modalNode.removeEventListener('close', cleanup); };
  modalNode.addEventListener('close',cleanup);
  return function show(pos) {
    const id = ++ticket, file = A(gal[pos]);
    const url = sources[file] || file;
    const held = warm && warm.getAttribute('src') === url ? warm : null;
    if (held) warm=null;
    stop();
    const old = document.getElementById('gMain');
    const frame = old.cloneNode(false);
    frame.removeAttribute('src');
    link.href = new URL(file,document.baseURI).href;
    if (!/^https?:$/.test(link.protocol)) link.removeAttribute('href');
    const small = covers[file] || thumbs[file];
    if (small) frame.src = small;
    old.replaceWith(frame);
    const current = () => id === ticket && frame.isConnected;
    const loader = held || new Image();
    loader.fetchPriority = 'high';
    loader.decoding = 'async';
    let fallback = false, committed = false;
    function paint() {
      if (!current() || committed || !loader.naturalWidth) return;
      committed=true;
      frame.src=loader.src;
      const net=navigator.connection;
      if (!gal[pos+1] || net?.saveData || /2g/.test(net?.effectiveType || '')) return;
      timer=setTimeout(() => {
        if (!current() || !modalNode.open || document.hidden) return;
        const next=A(gal[pos+1]);
        if (!sources[next]) return;
        warm=new Image();
        warm.fetchPriority='low';
        warm.src=sources[next];
      },180);
    }
    loader.onload=paint;
    loader.onerror=()=>{
      if (current() && !fallback && url !== file) {
        fallback=true;
        loader.src=file;
      }
    };
    if (!held) loader.src=url;
    else if (held.complete) {
      if (held.naturalWidth) paint();
      else { fallback=true; loader.src=file; }
    }
    return cleanup;
  };
}
if (!html.includes('function galleryController(')) {
  const beforeGallery=html;
  html=html.replace('function openWork(i) {', () => galleryController.toString()+'\nlet closeGallery;\nfunction openWork(i) {')
    .replace(/<img class="main" id="gMain"([^>]*?) src="\$\{esc\(A\(gal\[0\]\)\)\}"([^>]*?)>/,
      (_,a,b)=>'<a id="galleryOriginal" style="display:block;position:relative;width:min(100%,760px);cursor:zoom-in" target="_blank" rel="noopener" title="فتح الصورة الأصلية في تبويب جديد"><img class="main" id="gMain"'+a+b+'></a>')
    .replace('if (!modal.open) modal.showModal();',
      'if (closeGallery) closeGallery();\n  if (!modal.open) modal.showModal();\n  const showImage = galleryController(gal);\n  closeGallery = showImage(0);')
    .replace('$("#gMain").src = A(gal[gi]);', 'showImage(gi);');
  if(!['id="galleryOriginal"','closeGallery = showImage(0)','showImage(gi);','let closeGallery;'].every(s=>html.includes(s))){
    console.warn('Gallery template changed, keeping existing dialog');
    html=beforeGallery;
  }
}


// Keep the mobile glow layer anchored as hero text reflows.
const mobileGlow = `<style id="mobile-hero-glow">
@media (max-width:900px){
  #hero>.glow.b{inset:0;width:auto;height:auto;filter:none;border-radius:0;
    background:radial-gradient(circle at 120px calc(100% - 350px),rgba(255,138,31,.985) 0px,rgba(255,138,31,.94) 100px,rgba(255,138,31,.81) 160px,rgba(255,138,31,.66) 205px,rgba(255,138,31,.43) 260px,rgba(255,138,31,.20) 320px,rgba(255,138,31,.07) 375px,rgba(255,138,31,.013) 450px,rgba(255,138,31,0) 540px)}
}
</style>`;
if (!html.includes(mobileGlow)) html = html.replace("</head>", mobileGlow + "\n</head>");
// Keep the intro centered independently of fallback font widths.
const introLayout = `<style id="responsive-intro-layout">
  #intro .ib{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1fr);align-content:center;pointer-events:none}
  #intro .st{aspect-ratio:1}
  #intro .st svg{width:100%;height:100%}
  #intro #iName{min-height:1.41em}
  #intro .en,#intro .sub{line-height:1.85;min-height:1.85em}
</style>`;
if (!html.includes(introLayout)) html = html.replace("</head>", introLayout + "\n</head>");
// Render both repeated rows once, with stable font metrics.
const ribbonStart = 'fillTrack($("#trkO"), C.ribbonA); fillTrack($("#trkD"), C.ribbonB);';
const ribbonLoader = `/* stable-ribbons */
(() => {
  const orange = $("#trkO"), dark = $("#trkD");
  // Use the same swap-enabled face as the page, even after a slow connection.
  let drawn = false, timer;
  function draw() {
    if (drawn) return;
    drawn = true;
    clearTimeout(timer);
    fillTrack(orange, C.ribbonA);
    fillTrack(dark, C.ribbonB);
  }
  if (!document.fonts || !document.fonts.load) return draw();
  timer = setTimeout(draw, 1200);
  const sample = C.ribbonA.concat(C.ribbonB).join(" ");
  document.fonts.load('900 30px "Thmanyah"', sample).then(draw, draw);
})();`;
const oldRibbon = /\/\* stable-ribbons \*\/[\s\S]*?\n\}\)\(\);/;
if (oldRibbon.test(html)) html = html.replace(oldRibbon, () => ribbonLoader);
else if (html.includes(ribbonStart)) html = html.replace(ribbonStart, () => ribbonLoader);
else console.warn("Ribbon markup changed");
write('index.html', html);

/* ------------------------------ sitemap.xml ------------------------------ */
const urls = [
  { loc: SITE, lastmod: lastmod(['data/content.json', 'index.html']) },
  ...(posts.length ? [{ loc: abs('blog/'), lastmod: posts[0].modified }] : []),
  ...posts.map((p) => ({ loc: p.url, lastmod: p.modified })),
];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n  </url>`).join('\n')}\n</urlset>\n`);

/* ------------------------------ robots.txt ------------------------------ */
const searchBots = ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User'];
const trainingBots = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'Applebot-Extended'];
write('robots.txt', [
  '# robots.txt — علاء سليم | Alaa Saleem',
  '# ملاحظة: الروبوتات تقرأ هذا الملف من جذر النطاق فقط (/robots.txt).',
  '',
  '# 1) محركات البحث وروبوتات الإجابة بالذكاء الاصطناعي: مسموح لها بقراءة الموقع وذكر رابطه',
  ...searchBots.flatMap((b) => [`User-agent: ${b}`, 'Allow: /', '']),
  '# 2) روبوتات التدريب (نقل المحتوى لتدريب النماذج): ممنوعة',
  ...trainingBots.flatMap((b) => [`User-agent: ${b}`, 'Disallow: /', '']),
  '# 3) أي زاحف آخر',
  'User-agent: *',
  'Allow: /',
  '',
  `Sitemap: ${SITE}sitemap.xml`,
  '',
].join('\n'));

/* ------------------------------- llms.txt ------------------------------- */
const firstSentence = (t) => (t.split(/[.。]/)[0] || t).trim();
write('llms.txt', [
  `# ${C.name} | ${C.nameEn}`,
  '',
  `> ${C.name} مصمم جرافيك من ${C.city}، متخصص في ${C.ribbonA.slice(0, 6).join('، ')}. (${C.nameEn} is a graphic designer from Gaza, Palestine, specialising in logo design, brand identity, social media design and print design.)`,
  '',
  `${C.lead}`,
  '',
  `الموقع بالعربية (اتجاه من اليمين لليسار). ${C.stats.map((s) => `${s.l}: ${s.n}${s.s}`).join('، ')}.`,
  '',
  '## الصفحات',
  `- [الصفحة الرئيسية — الأعمال والخدمات والخبرة](${SITE}): بورتفوليو ${C.name}، يضم الأعمال المختارة وتفاصيل الخدمات وخطوات العمل والخبرة وطرق التواصل`,
  ...(posts.length ? [`- [المقالات](${abs('blog/')}): مقالات عملية في التصميم والهوية البصرية`] : []),
  '',
  ...(posts.length ? ['## المقالات', ...posts.map((p) => `- [${p.title}](${p.url}): ${p.description}`), ''] : []),
  '## الخدمات',
  ...C.services.map((s) => `- ${s.title}: ${s.text}`),
  '',
  '## الأعمال المختارة',
  ...C.works.map((w) => `- ${w.title}: ${firstSentence(w.desc)}`),
  '',
  '## الخبرة',
  ...C.experience.map((x) => `- ${x.role} — ${x.org} (${x.when})`),
  '',
  '## الحسابات الرسمية',
  ...C.platforms.map((p) => `- [${p.n}](${p.u}): ${p.d}`),
  '',
  '## التواصل',
  `- واتساب: ${waUrl()} (${C.phoneShown})`,
  '',
].join('\n'));

/* --------------------------- قائمة المقالات --------------------------- */
if (exists('blog/index.html')) {
  const fmt = (d) => new Intl.DateTimeFormat('ar', { year: 'numeric', month: 'long', day: 'numeric', calendar: 'gregory', numberingSystem: 'latn' }).format(new Date(d + 'T12:00:00Z'));
  const list = posts.map((p) => `
      <li class="post">
        <a href="${p.slug}/">
          <time datetime="${p.published}">${fmt(p.published)}</time>
          <h2>${esc(p.title)}</h2>
          <p>${esc(p.description)}</p>
          <span class="more">اقرأ المقال</span>
        </a>
      </li>`).join('');
  const alignSite = text => text.replaceAll(SITE + '#website', siteHome + '#website');
  for (const dir of fs.readdirSync(path.join(ROOT, 'blog'), {withFileTypes:true})) {
    const file = 'blog/' + dir.name + '/index.html';
    if (dir.isDirectory() && exists(file)) {
      const article = read(file);
      if (article.includes(SITE + '#website')) write(file, alignSite(article));
    }
  }
  write('blog/index.html', fillRegion(alignSite(read('blog/index.html')), 'posts', list + '\n      '));
}

/* --------------------------------- نتيجة --------------------------------- */
if (CHECK) {
  if (written.length) { console.error('Out of date:', written.join(', ')); process.exit(1); }
  console.log('All generated files are up to date.');
} else {
  console.log(written.length ? `Updated: ${written.join(', ')}` : 'Nothing to update.');
}
