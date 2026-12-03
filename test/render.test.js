import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../src/render.js';

test('renders markdown as HTML inside the page body', () => {
  const html = renderPage({ markdown: '# Hello\n\nSome **bold** text.', title: 'notes.md' });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<h1[^>]*>Hello<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
});

test('uses the given title for the browser tab', () => {
  const html = renderPage({ markdown: 'x', title: 'schema.md' });
  assert.match(html, /<title>schema\.md<\/title>/);
});

test('escapes HTML in the title', () => {
  const html = renderPage({ markdown: 'x', title: '<b>&.md' });
  assert.match(html, /<title>&lt;b&gt;&amp;\.md<\/title>/);
});

test('turns mermaid code blocks into diagram elements with the source escaped', () => {
  const markdown = '```mermaid\n---\nconfig:\n  layout: elk\n---\nerDiagram\n    A ||--o{ B : "has <many>"\n```\n';
  const html = renderPage({ markdown, title: 't' });
  assert.match(html, /<pre class="mermaid">---\nconfig:\n  layout: elk\n---\nerDiagram\n {4}A \|\|--o\{ B : &quot;has &lt;many&gt;&quot;\n<\/pre>/);
  assert.doesNotMatch(html, /language-mermaid/);
});

test('leaves other code blocks as normal code', () => {
  const html = renderPage({ markdown: '```sql\nselect 1 < 2;\n```', title: 't' });
  assert.match(html, /<code class="language-sql">select 1 &lt; 2;/);
});

test('renders GitHub-style tables', () => {
  const html = renderPage({ markdown: '| a | b |\n|---|---|\n| 1 | 2 |', title: 't' });
  assert.match(html, /<table>/);
});

test('gives headings ids so in-page links work', () => {
  const html = renderPage({ markdown: '## Data Model & Rules', title: 't' });
  assert.match(html, /<h2 id="data-model--rules">Data Model &amp; Rules<\/h2>/);
});

test('gives repeated headings unique ids', () => {
  const html = renderPage({ markdown: '## Notes\n\n## Notes', title: 't' });
  assert.match(html, /id="notes"/);
  assert.match(html, /id="notes-1"/);
});

test('ids from one page do not leak into the next render', () => {
  renderPage({ markdown: '## Notes', title: 't' });
  const html = renderPage({ markdown: '## Notes', title: 't' });
  assert.match(html, /id="notes"/);
});

test('loads the offline assets and the live-reload client', () => {
  const html = renderPage({ markdown: 'x', title: 't' });
  assert.match(html, /\/__mdview\/github-markdown\.css/);
  assert.match(html, /\/__mdview\/client\.js/);
  assert.doesNotMatch(html, /https?:\/\/(cdn|unpkg|esm\.sh)/);
});
