import { XMLParser } from 'fast-xml-parser';
import * as cheerio from 'cheerio';
import { generateText } from 'ai';
import { prisma } from '../prisma';
import { fetchPublicUrl } from '../lib/publicHttp';
import { AiModelFactory } from '../aiServer/aiModelFactory';
import { fallbackFavicon, fetchUrlMetadata, normalizeHttpUrl } from './urlMeta';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
  cdataPropName: '__cdata',
});

function extractXmlText(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return String(val);
  if (Array.isArray(val)) return extractXmlText(val[0]);
  if (typeof val === 'object') {
    if (val.__cdata) return String(val.__cdata);
    if (val['#text']) return String(val['#text']);
    if (val._) return String(val._);
  }
  return '';
}

export function stripHtmlToText(html: string, maxLen = 12000): string {
  if (!html) return '';
  if (!html.includes('<')) return html.replace(/\s+/g, ' ').trim().slice(0, maxLen);
  const $ = cheerio.load(html);
  $('script, style, noscript, iframe, svg').remove();
  return $.root().text().replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export interface ParsedFeedItem {
  guid: string;
  title: string;
  link: string;
  author: string;
  summary: string;
  content: string;
  publishedAt: Date;
}

export interface ParsedFeed {
  title: string;
  siteUrl: string;
  icon: string;
  items: ParsedFeedItem[];
}

export interface DiscoveredParsedFeed extends ParsedFeed {
  resolvedFeedUrl: string;
  sourceType?: 'feed' | 'webpage';
}

export interface FeedFetchResult {
  ok: boolean;
  status: number;
  url: string;
  contentType: string;
  body: string;
}

export type FeedFetcher = (
  url: string,
  timeoutMs?: number,
) => Promise<FeedFetchResult>;

async function defaultFeedFetcher(
  url: string,
  timeoutMs = 10000,
): Promise<FeedFetchResult> {
  const res = await fetchPublicUrl(url, {
    timeoutMs,
    maxBytes: 4 * 1024 * 1024,
    redirects: 5,
  });
  return {
    ok: res.ok,
    status: res.status,
    url: res.url,
    contentType: res.headers.get('content-type') || '',
    body: await res.text(),
  };
}

function resolveItemUrl(rawLink: string, baseUrl: string): string {
  const trimmed = String(rawLink || '').trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return trimmed;
  }
}

/**
 * Pure parser for RSS 2.0, RDF, Atom, and JSON Feed 1.0/1.1 documents.
 * Returns null if the document is not a recognized feed (e.g. HTML webpage).
 */
export function parseFeedDocument(
  rawBody: string,
  feedUrl: string,
): ParsedFeed | null {
  const body = String(rawBody || '').replace(/^\uFEFF/, '').trim();
  if (!body) return null;

  // 1) JSON Feed 1.0 / 1.1
  if (body.startsWith('{')) {
    try {
      const obj = JSON.parse(body);
      if (
        obj &&
        typeof obj === 'object' &&
        Array.isArray(obj.items) &&
        (String(obj.version || '').includes('jsonfeed.org') ||
          typeof obj.title === 'string')
      ) {
        const siteUrl = resolveItemUrl(
          obj.home_page_url || obj.feed_url || '',
          feedUrl,
        ) || new URL(feedUrl).origin;
        const icon =
          (typeof obj.favicon === 'string' && obj.favicon) ||
          (typeof obj.icon === 'string' && obj.icon) ||
          fallbackFavicon(siteUrl || feedUrl);
        const items: ParsedFeedItem[] = obj.items
          .map((it: any) => {
            const itemLink = resolveItemUrl(it.url || it.external_url || '', siteUrl);
            const itemTitle = stripHtmlToText(String(it.title || ''), 400) || '无标题文章';
            const guid = String(it.id || itemLink || `${feedUrl}#${itemTitle}`);
            const rawContent =
              String(it.content_html || it.content_text || it.summary || '');
            const summaryRaw = String(it.summary || it.content_text || it.content_html || '');
            const pubRaw = String(it.date_published || it.date_modified || '');
            const pubDate =
              pubRaw && !Number.isNaN(Date.parse(pubRaw))
                ? new Date(pubRaw)
                : new Date();
            const author =
              (Array.isArray(it.authors) ? it.authors[0]?.name : '') ||
              it.author?.name ||
              '';
            return {
              guid: guid.slice(0, 950),
              title: itemTitle.slice(0, 480),
              link: itemLink.slice(0, 980),
              author: String(author).slice(0, 240),
              summary: stripHtmlToText(summaryRaw, 500),
              content: stripHtmlToText(rawContent, 15000) || stripHtmlToText(summaryRaw, 500),
              publishedAt: pubDate,
            };
          })
          .filter((x: ParsedFeedItem) => Boolean(x.title || x.link))
          .slice(0, 40);

        return {
          title: stripHtmlToText(String(obj.title || new URL(feedUrl).hostname), 240),
          siteUrl: siteUrl.slice(0, 980),
          icon: String(icon).slice(0, 980),
          items,
        };
      }
    } catch {
      return null;
    }
  }

  // Quickly reject obvious HTML error/landing documents before XML parsing
  const headSample = body.slice(0, 600).toLowerCase();
  if (headSample.startsWith('<!doctype html') || headSample.startsWith('<html')) {
    return null;
  }

  let parsed: any;
  try {
    parsed = xmlParser.parse(body);
  } catch {
    return null;
  }

  // 2) RSS 2.0 or RDF
  const channel = parsed?.rss?.channel || parsed?.['rdf:RDF']?.channel;
  if (channel) {
    const title = extractXmlText(channel.title) || new URL(feedUrl).hostname;
    let siteUrl = '';
    if (Array.isArray(channel.link)) {
      const htmlLink = channel.link.find((l: any) => typeof l === 'string' || !l['@_rel'] || l['@_rel'] === 'alternate');
      siteUrl = typeof htmlLink === 'string' ? htmlLink : htmlLink?.['@_href'] || '';
    } else if (typeof channel.link === 'object') {
      siteUrl = channel.link?.['@_href'] || extractXmlText(channel.link);
    } else {
      siteUrl = extractXmlText(channel.link);
    }
    siteUrl = siteUrl ? resolveItemUrl(siteUrl, feedUrl) : new URL(feedUrl).origin;

    const rawItems = channel.item || parsed?.['rdf:RDF']?.item || [];
    const itemArr = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];

    const items: ParsedFeedItem[] = itemArr
      .map((it: any) => {
        const rawItemLink =
          (typeof it.link === 'string' ? it.link : it.link?.['@_href'] || extractXmlText(it.link)) || '';
        const itemLink = resolveItemUrl(rawItemLink, siteUrl || feedUrl);
        const itemTitle = stripHtmlToText(extractXmlText(it.title), 400) || '无标题文章';
        const guid =
          extractXmlText(it.guid) || itemLink || `${feedUrl}#${itemTitle}`;
        const rawHtml =
          extractXmlText(it['content:encoded']) ||
          extractXmlText(it.content) ||
          extractXmlText(it.description) ||
          '';
        const descHtml = extractXmlText(it.description) || rawHtml;
        const cleanContent = stripHtmlToText(rawHtml, 15000);
        const cleanSummary = stripHtmlToText(descHtml, 500);
        const pubRaw =
          extractXmlText(it.pubDate) ||
          extractXmlText(it['dc:date']) ||
          extractXmlText(it.published) ||
          '';
        const pubDate = pubRaw && !Number.isNaN(Date.parse(pubRaw)) ? new Date(pubRaw) : new Date();
        const author =
          extractXmlText(it['dc:creator']) ||
          extractXmlText(it.author?.name || it.author) ||
          '';

        return {
          guid: guid.slice(0, 950),
          title: itemTitle.slice(0, 480),
          link: itemLink.slice(0, 980),
          author: author.slice(0, 240),
          summary: cleanSummary,
          content: cleanContent || cleanSummary,
          publishedAt: pubDate,
        };
      })
      .filter((x) => Boolean(x.title || x.link))
      .slice(0, 40);

    return {
      title: stripHtmlToText(title, 240),
      siteUrl: siteUrl.slice(0, 980),
      icon: fallbackFavicon(siteUrl || feedUrl),
      items,
    };
  }

  // 3) Atom Feed
  const atom = parsed?.feed;
  if (atom) {
    const title = extractXmlText(atom.title) || new URL(feedUrl).hostname;
    const links = Array.isArray(atom.link) ? atom.link : atom.link ? [atom.link] : [];
    const alt =
      links.find((l: any) => l?.['@_rel'] === 'alternate' || !l?.['@_rel']) || links[0];
    const rawSiteUrl = (typeof alt === 'string' ? alt : alt?.['@_href']) || '';
    const siteUrl = rawSiteUrl ? resolveItemUrl(rawSiteUrl, feedUrl) : new URL(feedUrl).origin;

    const rawEntries = atom.entry || [];
    const entryArr = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];

    const items: ParsedFeedItem[] = entryArr
      .map((en: any) => {
        const eLinks = Array.isArray(en.link) ? en.link : en.link ? [en.link] : [];
        const eAlt =
          eLinks.find((l: any) => l?.['@_rel'] === 'alternate' || !l?.['@_rel']) || eLinks[0];
        const rawItemLink = (typeof eAlt === 'string' ? eAlt : eAlt?.['@_href']) || '';
        const itemLink = resolveItemUrl(rawItemLink, siteUrl || feedUrl);
        const itemTitle = stripHtmlToText(extractXmlText(en.title), 400) || '无标题文章';
        const guid = extractXmlText(en.id) || itemLink || `${feedUrl}#${itemTitle}`;
        const rawHtml = extractXmlText(en.content) || extractXmlText(en.summary) || '';
        const summaryHtml = extractXmlText(en.summary) || rawHtml;
        const pubRaw = extractXmlText(en.published) || extractXmlText(en.updated) || '';
        const pubDate = pubRaw && !Number.isNaN(Date.parse(pubRaw)) ? new Date(pubRaw) : new Date();
        const author = extractXmlText(en.author?.name || en.author) || '';

        return {
          guid: guid.slice(0, 950),
          title: itemTitle.slice(0, 480),
          link: itemLink.slice(0, 980),
          author: author.slice(0, 240),
          summary: stripHtmlToText(summaryHtml, 500),
          content: stripHtmlToText(rawHtml, 15000),
          publishedAt: pubDate,
        };
      })
      .filter((x) => Boolean(x.title || x.link))
      .slice(0, 40);

    return {
      title: stripHtmlToText(title, 240),
      siteUrl: siteUrl.slice(0, 980),
      icon: fallbackFavicon(siteUrl || feedUrl),
      items,
    };
  }

  return null;
}

/**
 * Extract likely RSS / Atom / JSON Feed candidate URLs from an HTML page plus common endpoints.
 */
function extractExplicitFeedLinksFromHtml(
  html: string,
  pageUrl: string,
): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (rawHref: string | undefined) => {
    if (!rawHref) return;
    const trimmed = rawHref.trim();
    if (!trimmed || trimmed.startsWith('#') || /^(?:javascript|mailto|tel):/i.test(trimmed)) {
      return;
    }
    try {
      const resolved = new URL(trimmed, pageUrl).toString();
      if (!/^https?:\/\//i.test(resolved)) return;
      if (resolved === pageUrl) return;
      if (!seen.has(resolved)) {
        seen.add(resolved);
        candidates.push(resolved);
      }
    } catch {
      // Ignore malformed relative hrefs
    }
  };

  try {
    const $ = cheerio.load(html || '');
    const priorityLinks: string[] = [];
    const secondaryXmlLinks: string[] = [];

    $('link[rel]').each((_, el) => {
      const rel = String($(el).attr('rel') || '').toLowerCase();
      if (!rel.includes('alternate')) return;
      const type = String($(el).attr('type') || '').toLowerCase();
      const href = $(el).attr('href');
      if (!href) return;
      if (
        type.includes('rss+xml') ||
        type.includes('atom+xml') ||
        type.includes('feed+json') ||
        type.includes('rdf+xml')
      ) {
        priorityLinks.push(href);
      } else if (
        (type.includes('xml') && !rel.includes('search') && !href.includes('oembed')) ||
        /\/(?:rss|atom|feed)(?:\.xml|\.rss|\.atom|\.json)?$/i.test(href)
      ) {
        secondaryXmlLinks.push(href);
      }
    });

    for (const h of priorityLinks) addCandidate(h);
    for (const h of secondaryXmlLinks) addCandidate(h);

    // Anchor links explicitly pointing to RSS / Atom endpoints
    $('a[href]').each((_, el) => {
      const href = String($(el).attr('href') || '');
      const text = $(el).text().trim().toLowerCase();
      if (
        /(?:^|\/)(?:rss|atom|feed)(?:\.xml|\.rss|\.atom|\.json)?\/?$/i.test(href) ||
        (/\b(?:rss|atom|feed)\b/i.test(text) && /xml|rss|atom|feed/i.test(href))
      ) {
        addCandidate(href);
      }
    });
  } catch {
    // Ignore HTML scan errors
  }

  return candidates;
}

function buildFallbackEndpointCandidates(pageUrl: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const addUrl = (raw: string) => {
    try {
      const resolved = new URL(raw, pageUrl).toString();
      if (resolved !== pageUrl && !seen.has(resolved)) {
        seen.add(resolved);
        candidates.push(resolved);
      }
    } catch {
      // Ignore invalid base URL
    }
  };

  try {
    const u = new URL(pageUrl);
    const dirPath = u.pathname.endsWith('/')
      ? u.pathname
      : `${u.pathname.replace(/\/[^/]*$/, '')}/`;
    const commonSuffixes = [
      'feed',
      'rss.xml',
      'atom.xml',
      'feed.xml',
      'rss',
      'index.xml',
      'feed.json',
    ];
    if (dirPath !== '/') {
      for (const s of commonSuffixes.slice(0, 5)) {
        addUrl(new URL(s, `${u.origin}${dirPath}`).toString());
      }
    }
    for (const s of commonSuffixes) {
      addUrl(`${u.origin}/${s}`);
    }
  } catch {
    // Ignore
  }

  return candidates;
}

/**
 * Extract likely RSS / Atom / JSON Feed candidate URLs from an HTML page plus common endpoints.
 */
export function extractFeedCandidatesFromHtml(
  html: string,
  pageUrl: string,
): string[] {
  const explicit = extractExplicitFeedLinksFromHtml(html, pageUrl);
  const seen = new Set(explicit);
  for (const cand of buildFallbackEndpointCandidates(pageUrl)) {
    if (!seen.has(cand)) {
      seen.add(cand);
      explicit.push(cand);
    }
  }
  return explicit.slice(0, 10);
}

const SKIPPED_GROUP_ANCESTOR_RE =
  /\b(sidebar|navbar|header-wrapper|footer|menu|breadcrumb|pagination)\b/i;
const SKIPPED_TITLE_TEXT_RE =
  /^(?:更多|查看详情|阅读原文|阅读全文|详情|分享|评论|点赞|转发|展开|收起|登录|注册|首页|上一页|下一页|more|read more|view more|details|share|comment|login|sign in)$/i;
const SKIPPED_LINK_PATH_RE =
  /(?:^|\/)(?:login|signin|signup|register|tag|tags|category|categories|author|user|search|about|contact|privacy|terms)(?:\/|$)/i;
const STATE_CLASS_TOKENS = new Set([
  'active',
  'selected',
  'current',
  'sticky',
  'pinned',
  'top',
  'hot',
  'first',
  'last',
  'odd',
  'even',
  'new',
]);

function normalizeText(raw: string, maxLen = 1000): string {
  return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizeUrlForGuid(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'spm', 'from']) {
      u.searchParams.delete(k);
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function parseFlexibleDate(
  raw: string,
  fallbackDateStr?: string,
  preferAsiaShanghai = false,
): Date | null {
  const s = normalizeText(raw, 120);
  if (!s) return null;

  if (/^\d{10}$/.test(s)) {
    const d = new Date(Number(s) * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (/^\d{13}$/.test(s)) {
    const d = new Date(Number(s));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const now = Date.now();
  if (/^(?:刚刚|just now)$/i.test(s)) return new Date(now);

  const relCn = s.match(/^(\d+)\s*(秒|分钟|分|小时|天)\s*前$/);
  if (relCn) {
    const n = Number(relCn[1]);
    const unit = relCn[2];
    const mult =
      unit === '秒' ? 1000 : unit === '天' ? 86400_000 : unit === '小时' ? 3600_000 : 60_000;
    return new Date(now - n * mult);
  }
  const relEn = s.match(/^(\d+)\s*(second|sec|minute|min|hour|hr|day)s?\s+ago$/i);
  if (relEn) {
    const n = Number(relEn[1]);
    const unit = relEn[2].toLowerCase();
    const mult = unit.startsWith('s')
      ? 1000
      : unit.startsWith('d')
        ? 86400_000
        : unit.startsWith('h')
          ? 3600_000
          : 60_000;
    return new Date(now - n * mult);
  }

  const tzSuffix = preferAsiaShanghai ? '+08:00' : '';
  const fullMatch = s.match(
    /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:\s*[T\s]\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (fullMatch && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const [, y, m, d, hh = '00', mm = '00', ss = '00'] = fullMatch;
    const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm}:${ss}${tzSuffix}`;
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const mdMatch = s.match(
    /^(\d{1,2})[-/.月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (mdMatch) {
    const [, m, d, hh = '12', mm = '00', ss = '00'] = mdMatch;
    const year = fallbackDateStr?.slice(0, 4) || String(new Date().getFullYear());
    const iso = `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm}:${ss}${tzSuffix}`;
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const timeOnly = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (timeOnly) {
    const [, hh, mm, ss = '00'] = timeOnly;
    const baseDate =
      fallbackDateStr ||
      (preferAsiaShanghai
        ? new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10));
    const iso = `${baseDate}T${hh.padStart(2, '0')}:${mm}:${ss}${tzSuffix}`;
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  if (/\d{4}/.test(s) || /(?:GMT|UTC|Z|[+-]\d{2}:?\d{2}|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i.test(s)) {
    const t = Date.parse(s);
    if (!Number.isNaN(t)) return new Date(t);
  }
  return null;
}

function extractDateHeaderFromText(raw: string): string | undefined {
  const m = raw.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!m) return undefined;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function getSiblingSignature(el: any): string {
  const tag = String(el?.tagName || '').toLowerCase();
  if (!tag) return '';
  const cls = String(el?.attribs?.class || '')
    .split(/\s+/)
    .map((c) => c.trim())
    .filter((c) => c && !STATE_CLASS_TOKENS.has(c.toLowerCase()) && !c.startsWith('data-v-'))
    .sort()
    .join('.');
  return cls ? `${tag}.${cls}` : tag;
}

function hasExcludedAncestor($: cheerio.CheerioAPI, el: any): boolean {
  return $(el)
    .parents()
    .toArray()
    .some((anc: any) => {
      const tag = String(anc.tagName || '').toLowerCase();
      if (tag === 'nav' || tag === 'aside' || tag === 'footer' || tag === 'head') return true;
      const cls = String(anc.attribs?.class || '');
      const role = String(anc.attribs?.role || '');
      return (
        role === 'navigation' ||
        role === 'contentinfo' ||
        SKIPPED_GROUP_ANCESTOR_RE.test(cls)
      );
    });
}

interface ExtractedHtmlCard {
  item: ParsedFeedItem;
  hasExplicitTime: boolean;
  isHeading: boolean;
  hasSummary: boolean;
  deepPath: boolean;
}

function extractJsonLdFeedItems(
  $: cheerio.CheerioAPI,
  pageUrl: string,
): ParsedFeedItem[] {
  const items: ParsedFeedItem[] = [];
  const seenLinks = new Set<string>();
  const siteOrigin = new URL(pageUrl).origin;

  const collectNode = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(collectNode);
      return;
    }
    const typeVal = String(node['@type'] || '').toLowerCase();
    if (typeVal.includes('itemlist') && Array.isArray(node.itemListElement)) {
      for (const el of node.itemListElement) {
        collectNode(el?.item || el);
      }
      return;
    }
    if (
      typeVal.includes('article') ||
      typeVal.includes('blogposting') ||
      typeVal.includes('newsarticle')
    ) {
      const link = resolveItemUrl(String(node.url || node['@id'] || ''), pageUrl);
      const title = normalizeText(String(node.headline || node.name || ''), 400);
      if (!link || !title || title.length < 6 || link === pageUrl || seenLinks.has(link)) {
        return;
      }
      seenLinks.add(link);
      const summary = normalizeText(String(node.description || ''), 500);
      const content =
        stripHtmlToText(String(node.articleBody || node.description || title), 15000) || title;
      const pubDate = parseFlexibleDate(
        String(node.datePublished || node.dateCreated || node.dateModified || ''),
      );
      const author =
        typeof node.author === 'string'
          ? node.author
          : node.author?.name || (Array.isArray(node.author) ? node.author[0]?.name : '') || '';
      items.push({
        guid: normalizeUrlForGuid(link).slice(0, 950) || `${siteOrigin}#${title}`,
        title: title.slice(0, 480),
        link: link.slice(0, 980),
        author: normalizeText(String(author), 240),
        summary,
        content,
        publishedAt: pubDate || new Date(Date.now() - items.length * 60_000),
      });
    }
    if (Array.isArray(node['@graph'])) {
      collectNode(node['@graph']);
    }
  };

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      collectNode(JSON.parse($(el).text()));
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return items.slice(0, 40);
}

function extractCardFromElement(
  $: cheerio.CheerioAPI,
  rawEl: any,
  pageUrl: string,
  fallbackDateStr: string | undefined,
  hasCjkPage: boolean,
): ExtractedHtmlCard | null {
  const el = $(rawEl);
  const anchors = el.find('a[href]').toArray();
  if (anchors.length === 0) return null;

  let primaryEl: any = null;
  let isHeading = false;

  // Priority 1: heading links (<h1><a> or <a><h2>)
  for (const a of anchors) {
    const $a = $(a);
    const inHeading = $a.closest('h1, h2, h3, h4').length > 0 || $a.find('h1, h2, h3, h4').length > 0;
    if (inHeading) {
      primaryEl = a;
      isHeading = true;
      break;
    }
  }

  // Priority 2: explicit title-class anchor or best descriptive anchor
  if (!primaryEl) {
    primaryEl =
      anchors.find((a) => /title|headline|subject/i.test(String($(a).attr('class') || ''))) ||
      null;
    if (primaryEl) isHeading = true;
  }

  if (!primaryEl) {
    let bestScore = -1;
    for (const a of anchors) {
      const $a = $(a);
      const href = String($a.attr('href') || '').trim();
      if (!href || href.startsWith('#') || /^(?:javascript|mailto|tel):/i.test(href)) continue;
      const text = normalizeText($a.attr('title') || $a.text(), 300);
      if (text.length < 6 || SKIPPED_TITLE_TEXT_RE.test(text)) continue;
      const resolved = resolveItemUrl(href, pageUrl);
      if (!/^https?:\/\//i.test(resolved) || resolved === pageUrl) continue;
      if (SKIPPED_LINK_PATH_RE.test(new URL(resolved).pathname)) continue;
      const score = text.length + (resolved.split('/').filter(Boolean).length >= 2 ? 20 : 0);
      if (score > bestScore) {
        bestScore = score;
        primaryEl = a;
      }
    }
  }

  if (!primaryEl) return null;

  const $primary = $(primaryEl);
  const rawHref = String($primary.attr('href') || '').trim();
  const link = resolveItemUrl(rawHref, pageUrl);
  if (!/^https?:\/\//i.test(link) || link === pageUrl) return null;
  try {
    if (SKIPPED_LINK_PATH_RE.test(new URL(link).pathname)) return null;
  } catch {
    return null;
  }

  // Extract clean title from title-class descendant -> title attr -> anchor text
  const nestedTitleText = normalizeText($primary.find('[class*="title"]').first().text(), 400);
  const attrTitle = normalizeText($primary.attr('title') || '', 400);
  const anchorRawText = normalizeText($primary.text(), 400);
  let title = nestedTitleText.length >= 4
    ? nestedTitleText
    : attrTitle.length >= 6
      ? attrTitle
      : anchorRawText;

  // Peel leading "HH:mm Title" pattern found in newsflash timelines
  let inlineTimeHint = '';
  const leadTimeMatch = anchorRawText.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+([\s\S]{6,})$/);
  if (leadTimeMatch) {
    inlineTimeHint = leadTimeMatch[1];
    if (title === anchorRawText) {
      title = normalizeText(leadTimeMatch[2], 400);
    }
  }

  if (title.length < 6 || SKIPPED_TITLE_TEXT_RE.test(title)) return null;

  // Time extraction: <time>, data attributes, time-classed nodes, inline anchor hint, or body lead date
  const rawTimeCandidates: string[] = [];
  const timeTag = el.find('time').first();
  if (timeTag.length) {
    const dt = timeTag.attr('datetime') || timeTag.text();
    if (dt) rawTimeCandidates.push(dt);
  }
  el.find('[datetime], [data-time], [data-timestamp], [class*="time"], [class*="date"]').each(
    (_, node) => {
      const $node = $(node);
      const val =
        $node.attr('datetime') ||
        $node.attr('data-time') ||
        $node.attr('data-timestamp') ||
        $node.text();
      if (val && val.length <= 80) rawTimeCandidates.push(val);
    },
  );
  if (inlineTimeHint) rawTimeCandidates.push(inlineTimeHint);

  let publishedAt: Date | null = null;
  for (const cand of rawTimeCandidates) {
    const d = parseFlexibleDate(cand, fallbackDateStr, hasCjkPage);
    if (d) {
      publishedAt = d;
      break;
    }
  }

  // Body / content extraction
  const paragraphs: string[] = [];
  const seenPara = new Set<string>();
  const addPara = (raw: string) => {
    const clean = normalizeText(raw, 4000);
    if (!clean || clean === title || seenPara.has(clean)) return;
    seenPara.add(clean);
    paragraphs.push(clean);
  };

  const explicitBodyContainers = el.find(
    '[class*="content"], [class*="summary"], [class*="desc"], [class*="abstract"], [class*="excerpt"], [class*="digest"]',
  );
  if (explicitBodyContainers.length > 0) {
    explicitBodyContainers.each((_, c) => {
      const $c = $(c);
      if ($c.find('h1, h2, h3, h4').length > 0) return;
      const pNodes = $c.find('p');
      if (pNodes.length > 0) {
        pNodes.each((__, p) => addPara($(p).text()));
      } else {
        addPara($c.text());
      }
    });
  } else {
    el.find('p').each((_, p) => {
      if ($(p).find('h1, h2, h3, h4').length === 0) addPara($(p).text());
    });
  }

  let content = paragraphs.join('\n\n').slice(0, 15000);
  if (!content) {
    const clone = el.clone();
    clone.find('h1, h2, h3, h4, time, button, [class*="time"], [class*="share"], [class*="tag"]').remove();
    clone.find('a').each((_, a) => {
      if (resolveItemUrl(String($(a).attr('href') || ''), pageUrl) === link) {
        $(a).remove();
      }
    });
    const fallbackBody = normalizeText(clone.text(), 4000);
    if (fallbackBody.length >= 12 && fallbackBody !== title && !/^\d{4}[-/.]\d{1,2}/.test(fallbackBody)) {
      content = fallbackBody;
    }
  }

  const singleLineBody = normalizeText(content, 500);
  const hasSummary = singleLineBody.length >= 12 && singleLineBody !== title;
  const author = normalizeText(el.find('[rel="author"], [class*="author"]').first().text(), 240);

  let deepPath = false;
  try {
    const parsedUrl = new URL(link);
    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    deepPath = segments.length >= 2 || /\d{3,}/.test(parsedUrl.pathname) || parsedUrl.search.length > 1;
  } catch {
    deepPath = false;
  }

  return {
    item: {
      guid: normalizeUrlForGuid(link).slice(0, 950),
      title: title.slice(0, 480),
      link: link.slice(0, 980),
      author,
      summary: hasSummary ? singleLineBody : '',
      content: content || title,
      publishedAt: publishedAt || new Date(),
    },
    hasExplicitTime: Boolean(publishedAt),
    isHeading,
    hasSummary,
    deepPath,
  };
}

/**
 * Extract repeated article/newsflash lists from regular SSR HTML pages when no RSS/Atom feed exists.
 */
export function parseHtmlWebFeed(
  rawHtml: string,
  pageUrl: string,
): ParsedFeed | null {
  const html = String(rawHtml || '').trim();
  if (!html || !html.includes('<')) return null;

  const $ = cheerio.load(html);
  const siteUrl = normalizeUrlForGuid(pageUrl).slice(0, 980);
  const title =
    normalizeText($('head title').first().text(), 240) ||
    normalizeText($('meta[property="og:title"]').attr('content') || '', 240) ||
    normalizeText($('meta[name="title"]').attr('content') || '', 240) ||
    new URL(pageUrl).hostname;
  const rawIcon =
    $('link[rel~="icon"]').first().attr('href') ||
    $('link[rel="shortcut icon"]').first().attr('href') ||
    $('link[rel="apple-touch-icon"]').first().attr('href') ||
    '';
  const resolvedIcon = rawIcon ? resolveItemUrl(rawIcon, pageUrl) : '';
  const icon =
    /^https?:\/\//i.test(resolvedIcon) && resolvedIcon.length < 950
      ? resolvedIcon
      : fallbackFavicon(pageUrl);

  // Strategy A: Structured JSON-LD items before stripping script tags
  const jsonLdItems = extractJsonLdFeedItems($, pageUrl);

  // Clean page chrome and hidden templates before DOM list scanning
  $(
    'script, style, noscript, iframe, svg, template, form, nav, [role="navigation"], [role="banner"], [role="contentinfo"], [aria-hidden="true"], [hidden]',
  ).remove();
  $('body > header, body > footer, aside, [role="complementary"]').remove();
  $('[style]').each((_, el) => {
    const styleVal = String($(el).attr('style') || '');
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(styleVal)) {
      $(el).remove();
    }
  });

  const bodyTextSample = $('body').text().slice(0, 3000);
  const hasCjkPage = /[\u4e00-\u9fa5]/.test(bodyTextSample);
  const GROUP_TAGS = new Set(['article', 'div', 'li', 'tr', 'section']);

  type CandidateGroup = {
    elements: any[];
    parentDateHeader?: string;
    trackSiblingDates: boolean;
  };
  const candidateGroups: CandidateGroup[] = [];

  $('body, body *').each((_, parentEl) => {
    if (hasExcludedAncestor($, parentEl)) return;
    const directChildren = $(parentEl).children().toArray();
    if (directChildren.length < 3) return;

    const buckets = new Map<string, any[]>();
    for (const child of directChildren) {
      const tag = String(child.tagName || '').toLowerCase();
      if (!GROUP_TAGS.has(tag)) continue;
      const sig = getSiblingSignature(child);
      if (!sig) continue;
      const arr = buckets.get(sig) || [];
      arr.push(child);
      buckets.set(sig, arr);
    }

    for (const els of buckets.values()) {
      if (els.length >= 3) {
        candidateGroups.push({
          elements: els,
          parentDateHeader: undefined,
          trackSiblingDates: true,
        });
      }
    }
  });

  const articleNodes = $('article')
    .toArray()
    .filter((el) => !hasExcludedAncestor($, el));
  if (articleNodes.length >= 3) {
    candidateGroups.push({
      elements: articleNodes,
      parentDateHeader: undefined,
      trackSiblingDates: false,
    });
  }

  let bestScore = -1;
  let bestCards: ExtractedHtmlCard[] = [];

  for (const group of candidateGroups) {
    const cards: ExtractedHtmlCard[] = [];
    const seenLinks = new Set<string>();

    let activeDateStr = group.parentDateHeader;
    if (group.trackSiblingDates && group.elements.length > 0) {
      const parentChildren = $(group.elements[0]).parent().children().toArray();
      const firstGroupIdx = parentChildren.indexOf(group.elements[0]);
      for (let i = 0; i < firstGroupIdx; i++) {
        const hdrDate = extractDateHeaderFromText($(parentChildren[i]).text());
        if (hdrDate) activeDateStr = hdrDate;
      }

      const groupSet = new Set(group.elements);
      for (const child of parentChildren) {
        if (!groupSet.has(child)) {
          const maybeDate = extractDateHeaderFromText($(child).text());
          if (maybeDate && $(child).text().trim().length <= 120) {
            activeDateStr = maybeDate;
          }
          continue;
        }
        const card = extractCardFromElement($, child, pageUrl, activeDateStr, hasCjkPage);
        if (card && !seenLinks.has(card.item.link)) {
          seenLinks.add(card.item.link);
          cards.push(card);
        }
      }
    } else {
      for (const el of group.elements) {
        const card = extractCardFromElement($, el, pageUrl, activeDateStr, hasCjkPage);
        if (card && !seenLinks.has(card.item.link)) {
          seenLinks.add(card.item.link);
          cards.push(card);
        }
      }
    }

    if (cards.length < 3) continue;

    const count = cards.length;
    const withSummary = cards.filter((c) => c.hasSummary).length;
    const withHeading = cards.filter((c) => c.isHeading).length;
    const withTime = cards.filter((c) => c.hasExplicitTime).length;
    const deepCount = cards.filter((c) => c.deepPath).length;
    const avgTitleLen =
      cards.reduce((sum, c) => sum + c.item.title.length, 0) / count;

    const looksLikeFeedList =
      withSummary >= Math.ceil(count * 0.5) ||
      (withHeading >= Math.ceil(count * 0.6) && avgTitleLen >= 10) ||
      (withTime >= Math.ceil(count * 0.6) && avgTitleLen >= 12);
    if (!looksLikeFeedList) continue;

    const score =
      Math.min(count, 25) * 10 +
      withSummary * 15 +
      withHeading * 12 +
      withTime * 8 +
      (deepCount / count) * 20;

    if (score > bestScore) {
      bestScore = score;
      bestCards = cards;
    }
  }

  const finalItems: ParsedFeedItem[] =
    bestCards.length >= jsonLdItems.length && bestCards.length >= 3
      ? bestCards.slice(0, 40).map((c, idx) => ({
          ...c.item,
          publishedAt: c.hasExplicitTime
            ? c.item.publishedAt
            : new Date(Date.now() - idx * 60_000),
        }))
      : jsonLdItems;

  if (finalItems.length < 3) return null;

  return {
    title,
    siteUrl,
    icon: String(icon).slice(0, 980),
    items: finalItems,
  };
}

export async function fetchAndParseFeed(
  rawFeedUrl: string,
  fetcher: FeedFetcher = defaultFeedFetcher,
): Promise<DiscoveredParsedFeed> {
  const normalizedUrl = normalizeHttpUrl(rawFeedUrl);
  const res = await fetcher(normalizedUrl, 12000);
  const direct = res.ok ? parseFeedDocument(res.body, res.url) : null;
  if (direct) {
    return {
      ...direct,
      resolvedFeedUrl: res.url || normalizedUrl,
      sourceType: 'feed',
    };
  }

  const parsedUrl = new URL(normalizedUrl);
  const isHomepage = parsedUrl.pathname === '/' || parsedUrl.pathname === '';
  const canProbeSite =
    res.ok || isHomepage || res.status === 403 || res.status === 406;

  if (!canProbeSite) {
    throw new Error(`无法访问该地址（HTTP ${res.status}），请确认链接是否正确或站点允许公开访问`);
  }

  const targetPageUrl = res.url || normalizedUrl;
  const deadline = Date.now() + 18000;

  const tryFeedCandidates = async (urls: string[]): Promise<DiscoveredParsedFeed | null> => {
    for (const candUrl of urls) {
      if (Date.now() >= deadline) break;
      try {
        const candRes = await fetcher(candUrl, 4500);
        if (!candRes.ok) continue;
        const candParsed = parseFeedDocument(candRes.body, candRes.url || candUrl);
        if (candParsed) {
          return {
            ...candParsed,
            resolvedFeedUrl: candRes.url || candUrl,
            sourceType: 'feed',
          };
        }
      } catch {
        // Try next candidate
      }
    }
    return null;
  };

  // 1) Try explicit RSS/Atom/JSON Feed links declared on the HTML page first
  if (res.ok) {
    const explicitLinks = extractExplicitFeedLinksFromHtml(res.body, targetPageUrl).slice(0, 6);
    const explicitHit = await tryFeedCandidates(explicitLinks);
    if (explicitHit) return explicitHit;
  }

  // 2) For site homepages (or HTML blocked with 403/406), try common feed paths before scraping HTML
  const fallbackEndpoints = buildFallbackEndpointCandidates(targetPageUrl).slice(0, 8);
  if (isHomepage || !res.ok) {
    const homeHit = await tryFeedCandidates(fallbackEndpoints);
    if (homeHit) return homeHit;
  }

  // 3) Extract repeated newsflash/article cards directly from SSR HTML when no standard RSS exists
  if (res.ok) {
    const htmlFeed = parseHtmlWebFeed(res.body, targetPageUrl);
    if (htmlFeed) {
      return {
        ...htmlFeed,
        resolvedFeedUrl: targetPageUrl,
        sourceType: 'webpage',
      };
    }
  }

  // 4) Last chance: check common feed endpoints even for subpaths whose HTML yielded no list items
  if (res.ok && !isHomepage) {
    const lateHit = await tryFeedCandidates(fallbackEndpoints);
    if (lateHit) return lateHit;
  }

  if (!res.ok) {
    throw new Error(
      `目标网站返回 HTTP ${res.status} 且未发现可用的 RSS 源，请尝试直接粘贴网站的 RSS/Atom XML 链接（或将单篇文章链接粘贴到顶部「网页 AI 提纯」栏）`,
    );
  }

  throw new Error(
    '该网站页面未提供标准 RSS / Atom 订阅源，也未能从网页识别到公开文章或快讯列表（部分站点可能依赖前端动态渲染或需要登录）。如果只想收藏或总结其中某篇文章，可直接把文章链接粘贴到页面顶部的「网页 AI 提纯 / 纯剪藏」栏。',
  );
}

export interface OpmlFeedEntry {
  title: string;
  feedUrl: string;
  siteUrl: string;
  category: string;
}

export function parseOpmlFeeds(opmlXml: string): OpmlFeedEntry[] {
  const parsed = xmlParser.parse(opmlXml);
  const body = parsed?.opml?.body;
  if (!body) throw new Error('无效的 OPML 文件格式');

  const results: OpmlFeedEntry[] = [];
  const walk = (nodes: any, category = '默认') => {
    const arr = Array.isArray(nodes) ? nodes : nodes ? [nodes] : [];
    for (const node of arr) {
      const xmlUrl = node?.['@_xmlUrl'] || node?.['@_xmlurl'];
      const label = node?.['@_title'] || node?.['@_text'] || '';
      const htmlUrl = node?.['@_htmlUrl'] || node?.['@_htmlurl'] || '';
      if (xmlUrl) {
        results.push({
          title: String(label || new URL(xmlUrl).hostname).slice(0, 240),
          feedUrl: String(xmlUrl).trim(),
          siteUrl: String(htmlUrl || '').trim(),
          category: category.slice(0, 90),
        });
      }
      if (node?.outline) {
        walk(node.outline, xmlUrl ? category : String(label || category));
      }
    }
  };

  walk(body.outline);
  return results;
}

export async function saveParsedItemsForFeed(
  feedId: number,
  accountId: number,
  parsed: ParsedFeed,
): Promise<{ added: number }> {
  let added = 0;

  for (const item of parsed.items) {
    try {
      await prisma.workbenchRssItems.upsert({
        where: {
          accountId_guid: {
            accountId,
            guid: item.guid,
          },
        },
        update: {},
        create: {
          accountId,
          feedId,
          guid: item.guid,
          title: item.title,
          link: item.link,
          author: item.author,
          summary: item.summary,
          content: item.content,
          publishedAt: item.publishedAt,
        },
      });
      added++;
    } catch {
      // Ignore duplicate race conditions
    }
  }

  await prisma.workbenchRssFeeds.update({
    where: { id: feedId },
    data: {
      lastFetchedAt: new Date(),
      lastError: null,
      ...(parsed.siteUrl ? { siteUrl: parsed.siteUrl } : {}),
      ...(parsed.icon ? { icon: parsed.icon } : {}),
    },
  });

  return { added };
}

export async function syncSingleRssFeed(feedId: number) {
  const feed = await prisma.workbenchRssFeeds.findUnique({ where: { id: feedId } });
  if (!feed || !feed.isEnabled) return { added: 0 };

  try {
    const parsed = await fetchAndParseFeed(feed.feedUrl);
    return await saveParsedItemsForFeed(feed.id, feed.accountId, parsed);
  } catch (err: any) {
    const msg = err?.message || '抓取失败';
    await prisma.workbenchRssFeeds.update({
      where: { id: feed.id },
      data: {
        lastFetchedAt: new Date(),
        lastError: msg.slice(0, 500),
      },
    });
    throw err;
  }
}

export interface DistilledResult {
  summary: string;
  keyPoints: string[];
  tags: string[];
  engine?: 'llm' | 'local';
  fallbackReason?: string;
}

function sanitizeTag(raw: string): string {
  return raw
    .replace(/^[#\s]+/, '')
    .replace(/[\s,，。、/\\|]+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .slice(0, 24);
}

const DOMAIN_TAG_RULES: Array<{ tag: string; re: RegExp }> = [
  { tag: '人工智能', re: /\b(?:ai|llm|gpt|claude|gemini|openai|anthropic)\b|人工智能|大模型|智能体|算力/i },
  { tag: '半导体', re: /\b(?:nvda|nvidia|amd|tsmc|asml|micron|arm|chip)\b|芯片|半导体|晶圆|光通信|存储股/i },
  { tag: '美股市场', re: /美股|纳斯达克|标普|盘前|目标价|财报|每股收益|市盈率|\b(?:10-q|nasdaq)\b/i },
  { tag: '宏观经济', re: /美联储|央行|利率|通胀|降息|加息|货币政策|流动性|逆回购/i },
  { tag: 'Crypto', re: /\b(?:btc|eth|crypto|bitcoin|ethereum|hyperliquid|defi|etf)\b|比特币|以太坊|加密|链上|永续合约|公链/i },
  { tag: '网络安全', re: /\b(?:rce|cve|security|exploit)\b|安全漏洞|漏洞|代码执行|补丁|攻破|密码学/i },
  { tag: '科技商业', re: /\b(?:tesla|spacex|apple|google|microsoft|meta|amazon)\b|特斯拉|马斯克|科技股|云计算|融资/i },
  { tag: '开源开发', re: /\b(?:github|typescript|react|python|rust|docker|linux|open\s*source)\b|开源|编程|架构|工程/i },
];

export function explainAiFailureReason(err: unknown): string {
  const msg = String((err as any)?.message || (err as any)?.responseBody || err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('main ai model not configured') || lower.includes('configuration not found')) {
    return '尚未配置主 AI 模型，请在「设置 → AI 设置」配置模型与 API Key';
  }
  if (lower.includes('unexpected model name format') || (lower.includes('model') && lower.includes('not found'))) {
    return '当前设置的模型 ID 格式或名称无效（例如含空格的显示名称），请在 AI 设置填写接口真实模型名（如 gemini-3.5-flash-lite、deepseek-chat）';
  }
  if (lower.includes('user location is not supported') || lower.includes('failed_precondition')) {
    return '当前网络地区被云端 AI（Google）拒绝直连，请在「设置 → HTTP 代理」启用代理或改用 DeepSeek / OpenAI 兼容模型';
  }
  if (lower.includes('api key') || lower.includes('401') || lower.includes('unauthorized') || lower.includes('permission_denied')) {
    return 'AI 服务 API Key 无效或无调用权限';
  }
  if ((lower.includes('free_tier') || lower.includes('free tier')) && lower.includes('limit: 0')) {
    return '当前 Google API Key 处于免费层（Free Tier），gemini-4-neon / gemini-4-carbon 仅向 Paid 付费计费项目开放（配额为 0）。请在 Google AI Studio 绑定账单开通付费层，或在「设置 → HTTP代理」配置可用地区代理后先改用 gemini-3.8-flash';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'AI 服务配额已用尽或请求过于频繁';
  }
  if (lower.includes('timeout') || lower.includes('abort') || lower.includes('econnrefused') || lower.includes('enotfound') || lower.includes('fetch failed')) {
    return '云端 AI 服务连接超时或网络不可达';
  }
  return msg.replace(/\s+/g, ' ').trim().slice(0, 120) || '云端 AI 服务调用失败';
}

function splitCleanSentences(rawText: string): string[] {
  const normalized = rawText
    .replace(/^(?:BlockBeats|律动|财联社|PANews|Foresight News)\s*(?:消息|讯|快讯)?[，,:：\s]*/i, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

  if (!normalized) return [];

  // Split by line breaks or sentence delimiters not sandwiched inside digits/tickers (like 1.5, NVDA.O)
  const rawParts = normalized
    .split(/\n+|(?<=[。！？!?；;])|(?<=[^A-Za-z0-9]\.)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const merged: string[] = [];
  for (const part of rawParts) {
    if (part.length < 8 && merged.length > 0) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else if (part.length >= 6) {
      merged.push(part);
    }
  }
  return merged;
}

export function distillTextLocally(params: {
  title: string;
  rawContent: string;
  existingTags: string[];
  fallbackReason?: string;
}): DistilledResult {
  const cleanTitle = normalizeText(params.title, 300);
  const body = String(params.rawContent || '').trim() || cleanTitle;
  const sentences = splitCleanSentences(body);

  // Extract keywords from title to boost topic-relevant sentences
  const titleTokens = new Set(
    (cleanTitle.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).slice(0, 12),
  );

  const scored = sentences.map((sent, idx) => {
    let score = idx === 0 ? 18 : idx < 3 ? 10 : 2;
    const lowerSent = sent.toLowerCase();
    for (const tok of titleTokens) {
      if (lowerSent.includes(tok)) score += 6;
    }
    if (/\d+(?:\.\d+)?%|\d+[亿万元美元]|\$\d+/.test(sent)) score += 6;
    if (sent.length >= 24 && sent.length <= 160) score += 5;
    if (sent === cleanTitle) score -= 20;
    return { sent, idx, score };
  });

  // Coherent summary preserving original sentence flow up to ~240 chars
  const summaryParts: string[] = [];
  let summaryLen = 0;
  for (const s of sentences) {
    if (s === cleanTitle) continue;
    if (summaryParts.length > 0 && summaryLen + s.length > 240) break;
    summaryParts.push(s);
    summaryLen += s.length;
    if (summaryLen >= 160 && summaryParts.length >= 2) break;
  }
  const summary = (summaryParts.join(' ') || cleanTitle || '已完成正文摘录').slice(0, 320);

  // Key points: top scored non-duplicate sentences in narrative order
  const picked = scored
    .filter((x) => x.sent !== cleanTitle && x.sent.length >= 12)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .sort((a, b) => a.idx - b.idx);

  const keyPoints: string[] = [];
  for (const p of picked) {
    const line = p.sent.length > 150 ? `${p.sent.slice(0, 147)}...` : p.sent;
    if (!keyPoints.includes(line)) keyPoints.push(line);
  }
  if (keyPoints.length === 0 && cleanTitle) {
    keyPoints.push(cleanTitle);
  }

  // Tags: match existing user tags first, then topical keyword rules
  const haystack = `${cleanTitle}\n${body.slice(0, 4000)}`;
  const lowerHaystack = haystack.toLowerCase();
  const tags: string[] = [];
  const addTag = (raw: string) => {
    const clean = sanitizeTag(raw);
    if (clean && !tags.includes(clean) && tags.length < 4) {
      tags.push(clean);
    }
  };

  for (const existing of params.existingTags) {
    const t = existing.trim();
    if (t.length >= 2 && lowerHaystack.includes(t.toLowerCase())) {
      addTag(t);
    }
  }
  for (const rule of DOMAIN_TAG_RULES) {
    if (rule.re.test(haystack)) addTag(rule.tag);
  }
  if (tags.length === 0) addTag('阅读摘录');

  return {
    summary,
    keyPoints,
    tags,
    engine: 'local',
    ...(params.fallbackReason ? { fallbackReason: params.fallbackReason } : {}),
  };
}

export type LlmDistillCaller = (prompt: string) => Promise<string>;

export async function runAiDistillation(
  params: {
    title: string;
    url: string;
    rawContent: string;
    existingTags: string[];
  },
  llmCaller?: LlmDistillCaller,
): Promise<DistilledResult> {
  let bodyText = params.rawContent.trim();
  if (bodyText.length < 400 && params.url && !llmCaller) {
    try {
      const fetched = await fetchUrlMetadata(params.url, true);
      if (fetched.contentText.length > bodyText.length) {
        bodyText = fetched.contentText;
      }
    } catch {
      // Preserve existing feed summary/content if full-article fetch fails or is blocked
    }
  }

  const prompt = `你是一个专业的个人知识库提纯助手。请阅读以下文章信息，提炼出高价值的中文摘要、核心要点，并给出 2~4 个简短的分类标签。
优先复用以下已有标签（若贴切）：${params.existingTags.slice(0, 30).join(', ') || '无'}

请严格只返回合法的 JSON 对象（不要包含 Markdown 代码块包裹或多余解释），格式如下：
{
  "summary": "120~260字的精炼中文核心摘要",
  "keyPoints": ["要点1", "要点2", "要点3"],
  "tags": ["标签1", "标签2"]
}

文章标题：${params.title}
文章链接：${params.url || '无'}
文章正文：
${bodyText.slice(0, 12000) || params.title}`;

  let text = '';
  try {
    if (llmCaller) {
      text = await llmCaller(prompt);
    } else {
      const provider = await AiModelFactory.GetProvider();
      const resp = await generateText({
        model: provider.LLM,
        prompt,
        temperature: 0.2,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(25000),
      });
      text = resp.text;
    }
  } catch (err: any) {
    const reason = explainAiFailureReason(err);
    console.warn('[workbench-rss] Cloud AI distillation unavailable, using local extractor:', reason);
    return distillTextLocally({
      title: params.title,
      rawContent: bodyText,
      existingTags: params.existingTags,
      fallbackReason: reason,
    });
  }

  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
    const summary = String(parsed.summary || '').trim() || '已完成文章提纯';
    const keyPoints = Array.isArray(parsed.keyPoints)
      ? parsed.keyPoints.map((p: any) => String(p).trim()).filter(Boolean).slice(0, 8)
      : [];
    const tags = Array.isArray(parsed.tags)
      ? parsed.tags.map((t: any) => sanitizeTag(String(t))).filter(Boolean).slice(0, 5)
      : [];
    return { summary, keyPoints, tags, engine: 'llm' };
  } catch {
    return {
      summary: cleaned.slice(0, 600),
      keyPoints: [],
      tags: ['阅读摘录'],
      engine: 'llm',
    };
  }
}
