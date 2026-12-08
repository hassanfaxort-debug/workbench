import { describe, expect, test } from 'bun:test';
import {
  distillTextLocally,
  explainAiFailureReason,
  extractFeedCandidatesFromHtml,
  fetchAndParseFeed,
  parseFeedDocument,
  parseHtmlWebFeed,
  runAiDistillation,
  type FeedFetcher,
} from '../../workbench/rssService';

const SAMPLE_RSS_2 = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Tech Weekly</title>
    <link>https://blog.example.com/</link>
    <item>
      <title>Hello RSS World</title>
      <link>/posts/hello-rss</link>
      <guid>post-1</guid>
      <pubDate>Sun, 06 Dec 2026 12:00:00 GMT</pubDate>
      <description><![CDATA[<p>First post summary</p>]]></description>
    </item>
  </channel>
</rss>`;

const SAMPLE_ATOM = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Alice Blog</title>
  <link rel="alternate" href="https://alice.example.com/" />
  <entry>
    <id>urn:uuid:1</id>
    <title>Atom Entry</title>
    <link rel="alternate" href="https://alice.example.com/atom-1" />
    <published>2026-12-06T08:00:00Z</published>
    <summary>Atom summary text</summary>
  </entry>
</feed>`;

const SAMPLE_JSON_FEED = JSON.stringify({
  version: 'https://jsonfeed.org/version/1.1',
  title: 'JSON Feed Demo',
  home_page_url: 'https://json.example.com/',
  items: [
    {
      id: 'jf-1',
      title: 'Modern JSON Feed',
      url: '/article-1',
      content_html: '<p>Full HTML content</p>',
      date_published: '2026-12-06T10:00:00Z',
    },
  ],
});

describe('RSS / Atom / JSON Feed Discovery & Parser', () => {
  test('parseFeedDocument parses RSS 2.0, Atom (with BOM), JSON Feed 1.1 and ignores HTML pages', () => {
    const rss = parseFeedDocument(SAMPLE_RSS_2, 'https://blog.example.com/feed.xml');
    expect(rss).not.toBeNull();
    expect(rss!.title).toBe('Tech Weekly');
    expect(rss!.items[0].link).toBe('https://blog.example.com/posts/hello-rss');
    expect(rss!.items[0].summary).toBe('First post summary');

    const atom = parseFeedDocument(SAMPLE_ATOM, 'https://alice.example.com/atom.xml');
    expect(atom).not.toBeNull();
    expect(atom!.title).toBe('Alice Blog');
    expect(atom!.items[0].title).toBe('Atom Entry');

    const jf = parseFeedDocument(SAMPLE_JSON_FEED, 'https://json.example.com/feed.json');
    expect(jf).not.toBeNull();
    expect(jf!.title).toBe('JSON Feed Demo');
    expect(jf!.items[0].link).toBe('https://json.example.com/article-1');
    expect(jf!.items[0].content).toBe('Full HTML content');

    expect(
      parseFeedDocument('<!DOCTYPE html><html><body>Not a feed</body></html>', 'https://example.com'),
    ).toBeNull();
  });

  test('extractFeedCandidatesFromHtml prioritizes <link rel="alternate"> feeds then common endpoints', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <link rel="alternate" type="application/atom+xml" href="/blog/atom.xml" />
          <link rel="alternate" type="application/rss+xml" href="https://cdn.example.com/rss.xml" />
          <a href="/about">About</a>
          <a href="/custom/rss">RSS</a>
        </head>
        <body>Hello</body>
      </html>
    `;
    const cands = extractFeedCandidatesFromHtml(html, 'https://blog.example.com/blog/');
    expect(cands[0]).toBe('https://blog.example.com/blog/atom.xml');
    expect(cands[1]).toBe('https://cdn.example.com/rss.xml');
    expect(cands).toContain('https://blog.example.com/custom/rss');
    expect(cands).toContain('https://blog.example.com/blog/feed');
    expect(new Set(cands).size).toBe(cands.length);
  });

  test('fetchAndParseFeed auto-discovers feed URL when user pastes a normal website link', async () => {
    const htmlWithFeed = `
      <!doctype html>
      <html>
        <head>
          <title>Tech Weekly Site</title>
          <link rel="alternate" type="application/rss+xml" href="/feeds/main.xml" />
        </head>
        <body>Welcome</body>
      </html>
    `;

    const mockFetcher: FeedFetcher = async (url) => {
      if (url === 'https://blog.example.com/' || url === 'https://blog.example.com') {
        return {
          ok: true,
          status: 200,
          url: 'https://blog.example.com/',
          contentType: 'text/html; charset=utf-8',
          body: htmlWithFeed,
        };
      }
      if (url === 'https://blog.example.com/feeds/main.xml') {
        return {
          ok: true,
          status: 200,
          url: 'https://blog.example.com/feeds/main.xml',
          contentType: 'application/rss+xml',
          body: SAMPLE_RSS_2,
        };
      }
      return { ok: false, status: 404, url, contentType: 'text/html', body: 'Not found' };
    };

    const result = await fetchAndParseFeed('blog.example.com', mockFetcher);
    expect(result.resolvedFeedUrl).toBe('https://blog.example.com/feeds/main.xml');
    expect(result.title).toBe('Tech Weekly');
    expect(result.items.length).toBe(1);
  });

  test('fetchAndParseFeed falls back to common /feed path and gives helpful error when site has no RSS', async () => {
    const mockFallbackFetcher: FeedFetcher = async (url) => {
      if (url === 'https://alice.example.com/' || url === 'https://alice.example.com') {
        return {
          ok: true,
          status: 200,
          url: 'https://alice.example.com/',
          contentType: 'text/html',
          body: '<html><head><title>Alice</title></head><body>Hi</body></html>',
        };
      }
      if (url === 'https://alice.example.com/feed') {
        return {
          ok: true,
          status: 200,
          url: 'https://alice.example.com/feed',
          contentType: 'application/atom+xml',
          body: SAMPLE_ATOM,
        };
      }
      return { ok: false, status: 404, url, contentType: 'text/html', body: '404' };
    };

    const fallbackRes = await fetchAndParseFeed(
      'https://alice.example.com',
      mockFallbackFetcher,
    );
    expect(fallbackRes.resolvedFeedUrl).toBe('https://alice.example.com/feed');
    expect(fallbackRes.title).toBe('Alice Blog');

    const noFeedFetcher: FeedFetcher = async (url) => ({
      ok: true,
      status: 200,
      url,
      contentType: 'text/html',
      body: '<html><body>Just a social app without RSS</body></html>',
    });

    await expect(
      fetchAndParseFeed('https://nofeed.example.com', noFeedFetcher),
    ).rejects.toThrow('未提供标准 RSS / Atom 订阅源');
  });

  test('parseHtmlWebFeed extracts repeated SSR newsflash cards with date context and filters hidden/chrome nodes', () => {
    const newsflashHtml = `
      <!doctype html>
      <html>
        <head><title>快讯中心 - NewsFeed</title></head>
        <body>
          <nav>
            <a href="/">首页</a>
            <a href="/newsflash">快讯</a>
            <a href="/article">深度</a>
            <a href="/about">关于</a>
          </nav>
          <div class="flash-list">
            <div class="flash-list-top">2026-12-07 重要快讯</div>
            <div class="news-flash-wrapper">
              <h2><a href="/flash/101" title="央行公布最新流动性操作规模">20:15 <span class="news-flash-title-text">央行公布最新流动性操作规模</span></a></h2>
              <div class="news-flash-item-content"><p>今日逆回购操作平稳落地，银行体系流动性充裕。</p></div>
              <div style="display:none">分享划过弹出<svg><title>形状</title></svg></div>
            </div>
            <div class="news-flash-wrapper">
              <h2><a href="/flash/100" title="科技股盘前普遍走高，半导体板块领涨">19:40 <span class="news-flash-title-text">科技股盘前普遍走高，半导体板块领涨</span></a></h2>
              <div class="news-flash-item-content"><p>受算力需求预期提升带动，多只芯片标的走强。</p></div>
              <div style="display:none">分享划过弹出</div>
            </div>
            <div class="news-flash-wrapper">
              <h2><a href="/flash/99" title="某公链测试网完成最新升级并开放验证">18:05 <span class="news-flash-title-text">某公链测试网完成最新升级并开放验证</span></a></h2>
              <div class="news-flash-item-content"><p>本次升级降低节点同步内存占用并优化确认延迟。</p></div>
            </div>
          </div>
        </body>
      </html>
    `;

    const parsed = parseHtmlWebFeed(
      newsflashHtml,
      'https://news.example.com/newsflash',
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.title).toBe('快讯中心 - NewsFeed');
    expect(parsed!.items.length).toBe(3);
    expect(parsed!.items[0].title).toBe('央行公布最新流动性操作规模');
    expect(parsed!.items[0].link).toBe('https://news.example.com/flash/101');
    expect(parsed!.items[0].summary).toContain('今日逆回购操作平稳落地');
    expect(parsed!.items[0].summary).not.toContain('分享划过弹出');
    expect(parsed!.items[0].publishedAt.toISOString()).toBe('2026-12-07T12:15:00.000Z');
  });

  test('fetchAndParseFeed falls back to HTML webpage extraction when a newsflash subpath has no RSS', async () => {
    const htmlPage = `
      <!doctype html>
      <html>
        <head><title>快讯流</title></head>
        <body>
          <main>
            <article>
              <h2><a href="/flash/301">美联储官员发表最新货币政策讲话全文速递</a></h2>
              <p>官员表示将依据通胀与就业数据灵活调整未来利率路径。</p>
            </article>
            <article>
              <h2><a href="/flash/302">人工智能芯片供应链产能扩张计划公布</a></h2>
              <p>主要晶圆厂将于明年上半年启动新一轮先进封装产能扩充。</p>
            </article>
            <article>
              <h2><a href="/flash/303">全球云计算资本开支季度环比维持高增长</a></h2>
              <p>北美四大云厂商基础设施投资同比增幅继续超市场预期。</p>
            </article>
          </main>
        </body>
      </html>
    `;

    const fetcher: FeedFetcher = async (url) => {
      if (url === 'https://flash.example.com/newsflash') {
        return {
          ok: true,
          status: 200,
          url,
          contentType: 'text/html; charset=utf-8',
          body: htmlPage,
        };
      }
      return { ok: false, status: 404, url, contentType: 'text/html', body: '404' };
    };

    const res = await fetchAndParseFeed(
      'https://flash.example.com/newsflash',
      fetcher,
    );
    expect(res.sourceType).toBe('webpage');
    expect(res.resolvedFeedUrl).toBe('https://flash.example.com/newsflash');
    expect(res.items.length).toBe(3);
    expect(res.items[0].guid).toBe('https://flash.example.com/flash/301');
  });

  test('parseHtmlWebFeed ignores plain nav links and extracts JSON-LD ItemList when DOM cards are absent', () => {
    const navOnlyHtml = `
      <html><body>
        <div>
          <a href="/a">关于</a>
          <a href="/b">联系</a>
          <a href="/c">隐私</a>
          <a href="/d">条款</a>
        </div>
      </body></html>
    `;
    expect(parseHtmlWebFeed(navOnlyHtml, 'https://nav.example.com/')).toBeNull();

    const jsonLdHtml = `
      <html>
        <head>
          <title>JsonLD News</title>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "ItemList",
              "itemListElement": [
                { "@type": "NewsArticle", "headline": "第一条行业研究动态发布", "url": "/n/1", "description": "研究概要一", "datePublished": "2026-12-07T08:00:00Z" },
                { "@type": "NewsArticle", "headline": "第二条基础设施升级公告", "url": "/n/2", "description": "升级概要二", "datePublished": "2026-12-07T07:00:00Z" },
                { "@type": "NewsArticle", "headline": "第三条市场季度报告要点整理", "url": "/n/3", "description": "报告概要三", "datePublished": "2026-12-07T06:00:00Z" }
              ]
            }
          </script>
        </head>
        <body><div>Loaded via script</div></body>
      </html>
    `;
    const parsed = parseHtmlWebFeed(jsonLdHtml, 'https://ld.example.com/news');
    expect(parsed).not.toBeNull();
    expect(parsed!.items.length).toBe(3);
    expect(parsed!.items[0].link).toBe('https://ld.example.com/n/1');
  });

  test('explainAiFailureReason and distillTextLocally provide resilient AI distillation & fallback', async () => {
    expect(
      explainAiFailureReason(new Error('* GenerateContentRequest.model: unexpected model name format')),
    ).toContain('模型 ID');
    expect(
      explainAiFailureReason(new Error('User location is not supported for the API use.')),
    ).toContain('HTTP 代理');
    expect(
      explainAiFailureReason(
        new Error(
          'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-4-neon',
        ),
      ),
    ).toContain('免费层');

    const localOnly = distillTextLocally({
      title: '摩根士丹利：美股回调或已结束，看多半导体板块',
      rawContent:
        'BlockBeats 消息，12 月 7 日，摩根士丹利的 Michael Wilson 表示，近期市场回调可能已经结束，并维持对美国股市最看多的立场。该行预测 2027 年盈利增长 14%，将 AVGO、TSM、ASML 加入买入名单。',
      existingTags: ['美股', '研报'],
      fallbackReason: '模型 ID 无效',
    });
    expect(localOnly.engine).toBe('local');
    expect(localOnly.summary).toContain('摩根士丹利');
    expect(localOnly.keyPoints.length).toBeGreaterThanOrEqual(1);
    expect(localOnly.tags).toContain('美股');
    expect(localOnly.tags).toContain('半导体');

    const llmOk = await runAiDistillation(
      {
        title: 'AI Infrastructure Report',
        url: 'https://example.com/post',
        rawContent: 'AI compute spend rose 45% in 2026 across major cloud providers.',
        existingTags: ['AI'],
      },
      async () =>
        JSON.stringify({
          summary: '2026年全球AI算力支出同比增长45%。',
          keyPoints: ['主要云厂商资本开支大幅上升'],
          tags: ['AI', '算力'],
        }),
    );
    expect(llmOk.engine).toBe('llm');
    expect(llmOk.summary).toContain('45%');

    const llmFallback = await runAiDistillation(
      {
        title: '央行公开市场操作公告',
        url: 'https://example.com/p2',
        rawContent: '今日开展 500 亿元 7 天期逆回购操作，利率维持 1.5% 不变，保障银行体系流动性合理充裕。',
        existingTags: ['宏观'],
      },
      async () => {
        throw new Error('User location is not supported for the API use.');
      },
    );
    expect(llmFallback.engine).toBe('local');
    expect(llmFallback.fallbackReason).toContain('拒绝直连');
    expect(llmFallback.summary).toContain('500 亿元');
    expect(llmFallback.tags).toContain('宏观经济');
  });
});
