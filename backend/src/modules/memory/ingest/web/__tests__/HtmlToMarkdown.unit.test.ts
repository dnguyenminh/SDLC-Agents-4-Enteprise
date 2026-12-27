/**
 * SA4E-478 — HtmlToMarkdown: structure kept, executable/invisible content dropped, links never live payloads.
 */
import { describe, it, expect } from 'vitest';
import { htmlToMarkdown } from '../HtmlToMarkdown.js';

const PAGE = `<!doctype html><html><head><title>Cache &amp; TTL guide</title><style>body{x:y}</style><script>alert('x')</script></head>
<body><!-- hidden comment --><h1>Overview</h1><p>The <b>cache</b> TTL is <code>300</code> seconds. See <a href="https://example.com/doc">the doc</a>.</p>
<ul><li>first</li><li>second <em>item</em></li></ul>
<pre>line1
  line2 &lt;tag&gt;</pre><blockquote>quoted text</blockquote>
<table><tr><th>key</th><th>val</th></tr><tr><td>ttl</td><td>300</td></tr></table>
<a href="javascript:alert(1)">click</a><iframe src="https://evil"></iframe><noscript>no</noscript><svg><text>svgtext</text></svg></body></html>`;

describe('htmlToMarkdown', () => {
  const md = htmlToMarkdown(PAGE, 'text/html');
  it('keeps title, headings, inline formatting, lists, code blocks, quotes and table rows', () => {
    expect(md).toContain('# Cache & TTL guide');
    expect(md).toContain('# Overview');
    expect(md).toContain('**cache**');
    expect(md).toContain('`300`');
    expect(md).toContain('[the doc](https://example.com/doc)');
    expect(md).toContain('- first');
    expect(md).toContain('- second *item*');
    expect(md).toContain('```\nline1\n  line2 <tag>\n```');
    expect(md).toContain('> quoted text');
    expect(md).toContain('| key | val |');
    expect(md).toContain('| ttl | 300 |');
  });
  it('drops script, style, comments, iframe, noscript, svg and javascript: links', () => {
    for (const bad of ['alert', 'body{x:y}', 'hidden comment', 'evil', 'svgtext', 'no\n', 'javascript:']) expect(md).not.toContain(bad);
    expect(md).toContain('click');
  });
  it('passes plain text and markdown through trimmed', () => {
    expect(htmlToMarkdown('  # Title\n\ntext  ', 'text/markdown')).toBe('# Title\n\ntext');
    expect(htmlToMarkdown('plain', 'text/plain')).toBe('plain');
  });
  it('an empty/markup-only page converts to an empty string (the caller refuses it)', () => {
    expect(htmlToMarkdown('<html><body><script>x</script></body></html>', 'text/html').trim()).toBe('');
  });
});
