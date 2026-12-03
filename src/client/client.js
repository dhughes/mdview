import mermaid from '/__mdview/mermaid/mermaid.esm.min.mjs';
import elkLayouts from '/__mdview/elk/mermaid-layout-elk.esm.min.mjs';

const scrollKey = `mdview-scroll:${location.pathname}`;
const pagePath = decodeURIComponent(location.pathname);

const events = new EventSource(`/__mdview/events?path=${encodeURIComponent(pagePath)}`);
events.addEventListener('message', (event) => {
  if (event.data !== 'reload') return;
  sessionStorage.setItem(scrollKey, String(window.scrollY));
  location.reload();
});

const dark = matchMedia('(prefers-color-scheme: dark)').matches;
mermaid.registerLayoutLoaders(elkLayouts);
mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default' });

try {
  await mermaid.run({ querySelector: 'pre.mermaid' });
} catch (error) {
  console.error(error);
}

for (const diagram of document.querySelectorAll('pre.mermaid')) {
  const svg = diagram.querySelector('svg');
  if (!svg) continue;
  diagram.title = 'Click to toggle full size';
  diagram.addEventListener('click', () => {
    const fullSize = diagram.classList.toggle('full-size');
    svg.style.width = fullSize ? `${svg.viewBox.baseVal.width}px` : '';
  });
}

const savedScroll = sessionStorage.getItem(scrollKey);
if (savedScroll !== null) {
  sessionStorage.removeItem(scrollKey);
  window.scrollTo(0, Number(savedScroll));
}
