import * as cheerio from 'cheerio';
import { fetchPublicUrl } from '../lib/publicHttp';

export interface UrlMetadata {
  url: string;
  title: string;
  description: string;
  icon: string;
  siteName: string;
  contentText: string;
}

export function normalizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('请输入有效网址');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProto);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('仅支持 HTTP / HTTPS 网址');
  }
  return parsed.toString();
}

export function fallbackFavicon(targetUrl: string): string {
  try {
    const parsed = new URL(targetUrl);
    return `https://icons.duckduckgo.com/ip3/${parsed.hostname}.ico`;
  } catch {
    return '';
  }
}

export async function fetchUrlMetadata(rawUrl: string, includeArticleBody = false): Promise<UrlMetadata> {
  const normalizedUrl = normalizeHttpUrl(rawUrl);
  const parsed = new URL(normalizedUrl);
  const defaultTitle = parsed.hostname.replace(/^www\./, '');
  const defaultIcon = fallbackFavicon(normalizedUrl);

  try {
    const res = await fetchPublicUrl(normalizedUrl, {
      timeoutMs: 8000,
      maxBytes: 2 * 1024 * 1024,
      redirects: 5,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const html = await res.text();
    const $ = cheerio.load(html);

    const ogTitle = $('meta[property="og:title"]').attr('content')?.trim();
    const twitterTitle = $('meta[name="twitter:title"]').attr('content')?.trim();
    const docTitle = $('title').first().text().replace(/\s+/g, ' ').trim();
    const title = ogTitle || twitterTitle || docTitle || defaultTitle;

    const description =
      $('meta[property="og:description"]').attr('content')?.trim() ||
      $('meta[name="description"]').attr('content')?.trim() ||
      '';

    const siteName =
      $('meta[property="og:site_name"]').attr('content')?.trim() || defaultTitle;

    const rawIcon =
      $('link[rel="apple-touch-icon"]').attr('href') ||
      $('link[rel="icon"]').attr('href') ||
      $('link[rel="shortcut icon"]').attr('href') ||
      '';

    let icon = defaultIcon;
    if (rawIcon) {
      try {
        icon = new URL(rawIcon, normalizedUrl).toString();
      } catch {
        icon = defaultIcon;
      }
    }

    let contentText = '';
    if (includeArticleBody) {
      $('script, style, noscript, svg, iframe, nav, footer, header, aside, form').remove();
      const mainContainer = $('article').first().length
        ? $('article').first()
        : $('main').first().length
          ? $('main').first()
          : $('body');

      const blocks: string[] = [];
      mainContainer.find('h1, h2, h3, h4, p, li, pre, blockquote').each((_, el) => {
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (text.length >= 15) {
          blocks.push(text);
        }
      });

      contentText = blocks.length > 0
        ? blocks.join('\n\n')
        : mainContainer.text().replace(/\s+/g, ' ').trim();
      contentText = contentText.slice(0, 18000);
    }

    return {
      url: normalizedUrl,
      title: title.slice(0, 255),
      description: description.slice(0, 500),
      icon: icon.slice(0, 1000),
      siteName: siteName.slice(0, 100),
      contentText,
    };
  } catch {
    return {
      url: normalizedUrl,
      title: defaultTitle,
      description: '',
      icon: defaultIcon,
      siteName: defaultTitle,
      contentText: '',
    };
  }
}
