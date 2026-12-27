import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const REPO = 'https://github.com/mwmckenzie/markov-chain-machine-node-editor/blob/main/';
const here = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/** Puts the README into guide.html, so that the guide on the site and the README are always the same. */
function guide(): Plugin {
  const slug = (text: string) => text.toLowerCase().replace(/<[^>]+>|&[a-z#0-9]+;/g, '').replace(/[^\p{L}\p{N} -]/gu, '').trim().replaceAll(' ', '-');
  return {
    name: 'guide',
    configureServer(server) {
      server.watcher.on('change', (file) => { if (file.endsWith('README.md')) server.ws.send({ type: 'full-reload' }); });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { filename }) {
        if (!filename.endsWith('guide.html')) return html;
        const chapters: string[] = [];
        const marked = new Marked({
          renderer: {
            heading({ tokens, depth }) {
              const text = this.parser.parseInline(tokens), id = slug(text);
              if (depth === 2) chapters.push(`<li><a href="#${id}">${text}</a></li>`);
              return `<h${depth} id="${id}">${text}</h${depth}>\n`;
            },
            table(token) {
              const row = (cells: typeof token.header, tag: string) => `<tr>${cells.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`;
              return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>\n`;
            },
          },
          // Pictures come with the site. Other files are on GitHub.
          walkTokens(token) {
            if (token.type === 'image') token.href = token.href.replace(/^public\//, '/');
            if (token.type === 'link' && !/^(https?:|#)/.test(token.href)) token.href = REPO + token.href;
          },
        });
        const body = marked.parse(readFileSync(here('README.md'), 'utf8')) as string;
        return html.replace('<!-- chapters -->', () => chapters.join('\n')).replace('<!-- readme -->', () => body);
      },
    },
  };
}

export default defineConfig({
  // Relative addresses, so the build works under any GitHub Pages path.
  base: './',
  build: { target: 'es2022', rolldownOptions: { input: [here('index.html'), here('guide.html')] } },
  plugins: [guide()],
  test: { include: ['tests/**/*.test.ts'] },
});
