# mdview

A small command that opens a markdown file, rendered, in your browser.

```sh
mdview docs/findings/1A.md
```

It's for reading the markdown files in your projects without opening an editor,
setting up a docs site, or pasting into a website.

## What you get

- Rendering that looks like GitHub's, in light or dark mode to match your system.
- Mermaid diagrams, including ones that ask for the ELK layout engine with
  `layout: elk`. Most markdown viewers ignore that setting.
- Everything works offline. The libraries install with the tool, not from a CDN.
- The page reloads when you save the file, and it keeps your scroll position.
- Links to other markdown files open those files rendered, too.
- Click a diagram to see it at full size. Click it again to shrink it back. This
  helps with large diagrams, which the page otherwise shrinks to fit.

## Requirements

- Node.js 22.12 or newer.
- macOS works out of the box. On Linux, set `MDVIEW_OPENER=xdg-open`. See
  [Pick a browser](#pick-a-browser).

## Install

```sh
git clone https://github.com/dhughes/mdview.git
cd mdview
make install
```

`make install` installs the packages and links `mdview` into `~/.local/bin`.
Make sure that folder is on your `PATH`. To link it somewhere else, use
`make install PREFIX=/some/where`, which links into `/some/where/bin`.
`make uninstall` removes the link.

The link points back at your clone, so a `git pull` updates the command.

## How it works

`mdview` starts a small web server in the background, opens the page, and
returns your terminal to you right away. The server only listens on your own
machine (`127.0.0.1`), on a random port.

The server shares the file's git repository, so links and images that point to
sibling folders work. Outside a git repository, it shares the file's own folder.
It won't serve anything outside that folder.

The open page keeps a connection to the server. When you close the tab, the
server waits a few seconds, in case the page is only reloading, and then stops.
If no page ever connects, the server stops after 30 seconds.

## Pick a browser

`mdview` uses the macOS `open` command, which picks your default browser. To use
another browser or another platform, set `MDVIEW_OPENER` to a command that takes
a URL:

```sh
export MDVIEW_OPENER="open -a Firefox"
export MDVIEW_OPENER=xdg-open
```

## Develop

```sh
npm install
npm test
npm run coverage
```

## License

[MIT](LICENSE)
