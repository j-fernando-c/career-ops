// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

// Computrabajo provider — LATAM job board for Colombia, Mexico, Argentina,
// Peru, Chile, and 8+ other countries. Server-side rendered search results
// (no public API). Uses fetchText + link extraction for zero-token discovery.
//
// Wire it in via a `tracked_companies` entry with provider: computrabajo.
// Configuration:
//   careers_url: https://www.computrabajo.com.co  (country domain)
//   computrabajo:
//     keywords: ["desarrollador", "full stack", "angular"]  # optional
//     max_pages: 5    # optional (default: 3, max: 50)

const TRUSTED_HOSTS = new Set([
  'www.computrabajo.com',
  'www.computrabajo.com.co',
  'www.computrabajo.com.mx',
  'www.computrabajo.com.ar',
  'www.computrabajo.com.pe',
  'www.computrabajo.cl',
  'www.computrabajo.com.ec',
  'www.computrabajo.com.pa',
  'www.computrabajo.com.ve',
  'www.computrabajo.com.bo',
  'www.computrabajo.com.uy',
  'www.computrabajo.com.do',
  'www.computrabajo.com.cr',
  'www.computrabajo.com.gt',
  'www.computrabajo.com.hn',
]);

const DEFAULT_MAX_PAGES = 3;
const MAX_PAGES_CAP = 50;

function resolveMaxPages(entry) {
  const v = entry?.computrabajo?.max_pages ?? entry?.max_pages;
  if (Number.isInteger(v) && v > 0) return Math.min(v, MAX_PAGES_CAP);
  return DEFAULT_MAX_PAGES;
}

function resolveKeywords(entry) {
  const kw = entry?.computrabajo?.keywords;
  if (Array.isArray(kw) && kw.length > 0) return kw.map(k => String(k).trim()).filter(Boolean);
  return [''];
}

function buildSearchUrl(host, keyword, page) {
  const searchBase = `https://${host}/empleos`;
  const params = new URLSearchParams();
  if (keyword) params.set('q', keyword);
  if (page > 1) params.set('p', String(page));
  const qs = params.toString();
  return qs ? `${searchBase}?${qs}` : searchBase;
}

function resolveHost(entry) {
  try {
    return new URL(entry.careers_url || 'https://www.computrabajo.com.co').hostname;
  } catch {
    return 'www.computrabajo.com.co';
  }
}

function extractJobsFromHtml(html, fallbackCompany, host) {
  const jobs = [];
  if (typeof html !== 'string' || !html) return jobs;

  const baseOrigin = `https://${host}`;
  const seenHrefs = new Set();

  const linkRe = /<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = linkRe.exec(html)) !== null) {
    const href = match[1].trim();
    const rawText = match[2].replace(/<[^>]+>/g, '').trim();
    if (!href || !rawText || rawText.length < 5) continue;
    if (seenHrefs.has(href)) continue;

    const lower = href.toLowerCase();
    const isJobLink =
      (lower.includes('empleo') && lower.includes('-') && !lower.includes('empleos')) ||
      lower.includes('/ofertas/') ||
      lower.includes('/vacante') ||
      lower.includes('/trabajo/') ||
      lower.includes('/job/') ||
      /\/[a-z-]+-\d+$/.test(lower);

    if (!isJobLink) continue;
    if (/^(empleos?|ofertas?|trabajos?|ir\s)/i.test(rawText)) continue;

    seenHrefs.add(href);
    const fullUrl = href.startsWith('http') ? href : `${baseOrigin}${href.startsWith('/') ? '' : '/'}${href}`;

    const title = rawText.replace(/\s+/g, ' ').trim();
    if (!title) continue;

    jobs.push({ title, url: fullUrl, company: '', location: '' });
  }

  return jobs;
}

/** @type {Provider} */
export default {
  id: 'computrabajo',

  detect(entry) {
    if (!entry.careers_url) return null;
    try {
      const parsed = new URL(entry.careers_url);
      if (TRUSTED_HOSTS.has(parsed.hostname)) return { url: parsed.href };
    } catch {
    }
    return null;
  },

  async fetch(entry, ctx) {
    const host = resolveHost(entry);
    if (!TRUSTED_HOSTS.has(host)) throw new Error(`computrabajo: untrusted host "${host}"`);

    const maxPages = resolveMaxPages(entry);
    const keywords = resolveKeywords(entry);
    const fallbackCompany = entry?.name || 'Computrabajo';
    const out = [];

    for (const keyword of keywords) {
      for (let page = 1; page <= maxPages; page++) {
        const url = buildSearchUrl(host, keyword, page);
        const html = await ctx.fetchText(url, {
          headers: {
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'accept': 'text/html,application/xhtml+xml',
            'accept-language': 'es-CO,es;q=0.9,en;q=0.8',
          },
        });
        const jobs = extractJobsFromHtml(html, fallbackCompany, host);
        if (jobs.length === 0) break;
        out.push(...jobs);
      }
    }

    return out;
  },
};
