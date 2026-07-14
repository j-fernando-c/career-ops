// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

// Elempleo provider — Colombia-focused job board operated by ManpowerGroup.
// Also covers Mexico, Argentina, Chile, Peru. Server-side rendered search
// results (no public API). Uses fetchText + link extraction for zero-token
// discovery.
//
// Wire it in via a `tracked_companies` entry with provider: elempleo.
// Configuration:
//   careers_url: https://www.elempleo.com/co   (country path)
//   elempleo:
//     keywords: ["desarrollador", "full stack", "angular"]  # optional
//     max_pages: 5     # optional (default: 3, max: 50)

const TRUSTED_HOSTS = new Set(['www.elempleo.com', 'elempleo.com']);

const COUNTRY_PATHS = ['co', 'mx', 'ar', 'cl', 'pe', 'ec', 'pa', 'cr'];

const DEFAULT_MAX_PAGES = 3;
const MAX_PAGES_CAP = 50;

function resolveMaxPages(entry) {
  const v = entry?.elempleo?.max_pages ?? entry?.max_pages;
  if (Number.isInteger(v) && v > 0) return Math.min(v, MAX_PAGES_CAP);
  return DEFAULT_MAX_PAGES;
}

function resolveKeywords(entry) {
  const kw = entry?.elempleo?.keywords;
  if (Array.isArray(kw) && kw.length > 0) return kw.map(k => String(k).trim()).filter(Boolean);
  return [''];
}

function resolveCountryPath(entry) {
  try {
    const parsed = new URL(entry.careers_url || 'https://www.elempleo.com/co');
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 0 && COUNTRY_PATHS.includes(segments[0])) return segments[0];
  } catch {
  }
  return 'co';
}

function countryName(countryPath) {
  const map = { co: 'colombia', mx: 'mexico', ar: 'argentina', cl: 'chile', pe: 'peru' };
  return map[countryPath] || countryPath;
}

function buildSearchUrl(countryPath, keyword, page) {
  const searchBase = `https://www.elempleo.com/${countryPath}/empleos-en-${countryName(countryPath)}`;
  const params = new URLSearchParams();
  if (keyword) params.set('keyword', keyword);
  if (page > 1) params.set('pagina', String(page));
  const qs = params.toString();
  return qs ? `${searchBase}?${qs}` : searchBase;
}

function extractJobsFromHtml(html, fallbackCompany) {
  const jobs = [];
  if (typeof html !== 'string' || !html) return jobs;

  const baseOrigin = 'https://www.elempleo.com';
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
      lower.includes('/empleo/') ||
      lower.includes('/job/') ||
      lower.includes('/vacante') ||
      lower.includes('/oferta') ||
      lower.includes('/trabajo') ||
      /\/[a-z-]+\/\d+$/.test(lower);

    if (!isJobLink) continue;
    if (/^(empleos?|ofertas?|trabajos?|buscar|ir\s)/i.test(rawText)) continue;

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
  id: 'elempleo',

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
    const countryPath = resolveCountryPath(entry);
    const maxPages = resolveMaxPages(entry);
    const keywords = resolveKeywords(entry);
    const fallbackCompany = entry?.name || 'Elempleo';
    const out = [];

    for (const keyword of keywords) {
      for (let page = 1; page <= maxPages; page++) {
        const url = buildSearchUrl(countryPath, keyword, page);
        try {
          const html = await ctx.fetchText(url, {
            headers: {
              'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              'accept': 'text/html,application/xhtml+xml',
              'accept-language': 'es-CO,es;q=0.9,en;q=0.8',
            },
          });
          if (!html) continue;
          const jobs = extractJobsFromHtml(html, fallbackCompany);
          if (jobs.length === 0) break;
          out.push(...jobs);
        } catch {
          break;
        }
      }
    }

    return out;
  },
};
