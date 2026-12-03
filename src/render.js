import { Marked } from 'marked';

export function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function createMarked() {
  const usedIds = new Map();
  const uniqueId = (base) => {
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  return new Marked({
    gfm: true,
    renderer: {
      code({ text, lang }) {
        if (lang === 'mermaid') {
          return `<pre class="mermaid">${escapeHtml(text)}\n</pre>\n`;
        }
        return false;
      },
      heading({ tokens, depth, text }) {
        const id = uniqueId(slugify(text));
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
    },
  });
}

export function renderPage({ markdown, title }) {
  const body = createMarked().parse(markdown);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/__mdview/github-markdown.css">
<link rel="stylesheet" href="/__mdview/page.css">
</head>
<body>
<article class="markdown-body">
${body}
</article>
<script type="module" src="/__mdview/client.js"></script>
</body>
</html>
`;
}
