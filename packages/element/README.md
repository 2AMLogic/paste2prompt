# @2amlogic/paste2prompt-element

paste2prompt as an overlay for any web page, in a web component:

```html
<paste2prompt-overlay position="bottom-right"></paste2prompt-overlay>
<script type="module">
  import { defineOverlay } from "@2amlogic/paste2prompt-element";
  defineOverlay();
</script>
```

Clicking the launcher starts [picking elements](#picking-elements), then
captures the viewport and opens the editor (the standalone app's editor,
`crates/web`, mounted in the element's shadow root) with the capture loaded
and a hint edit on each picked element. The output is the usual paste2prompt PNG, copied or
downloaded. Nothing is sent anywhere, except by Open issue (below).

- **Attributes:** `position` (`bottom-right`, `bottom-left`, `top-right`,
  `top-left`), `no-launcher` (hide the button; call `open()` yourself),
  `no-picker` (capture straight away, without picking), `issue-repo` and
  `issue-labels` (below), `submit-notice` ([Submit](#submit)), `hotkey`
  ([Hotkey](#hotkey)).
- **Properties:** `issueContext`, extra lines for the issue body; `onSubmit`,
  the host's [Submit](#submit) callback.
- **Methods:** `open()`, `close(force?)` (asks before discarding marks
  unless `force`), `isOpen`.
- **Events:** `paste2prompt-open`, `paste2prompt-close`.

The editor is 1,639,400 bytes of wasm (697,823 gzip -9, about 700 KB), loaded
on first open; until then the page only carries the launcher. Measured from
`npm run build:wasm -w @2amlogic/paste2prompt-element`, which prints both
figures for the optimised file (2026-11-14, wasm-pack 0.13.1, binaryen 123,
rustc 1.99.0); re-run it before quoting a newer number. Load it through a bundler that handles
`new URL("…", import.meta.url)` (Vite, webpack 5, esbuild with a copy step).

## Install

Published to GitHub Packages for 2AMLogic repos, not to npmjs.com. Point
the `@2amlogic` scope at it in the project's `.npmrc`:

```ini
@2amlogic:registry=https://npm.pkg.github.com
```

Then authenticate:
- **Locally:** a token with `read:packages` in your user `~/.npmrc`
  (`//npm.pkg.github.com/:_authToken=…`).
- **GitHub Actions:** `actions/setup-node` with `registry-url:
  https://npm.pkg.github.com` and `NODE_AUTH_TOKEN: ${{ github.token }}`.
  This works only after an org admin grants the repo read access under the
  package's **Manage Actions access**.

New versions publish from `main` when the `version` in `package.json` is
bumped (`.github/workflows/publish-packages.yml`).

```sh
npm install @2amlogic/paste2prompt-element
```

## Open issue

With `issue-repo="owner/name"`, the panel's top bar gets an **Open issue in
owner/name** button. There is no default repository: each app that installs
the overlay names its own, and without `issue-repo` the button isn't shown. It copies the annotated PNG to the clipboard, then opens
the repository's new-issue page with these filled in:
- a title from the first line of the image-level instructions;
- `issue-labels`, which GitHub applies only if the user may label issues;
- a body with the page address, `issueContext` and the caption text.

The user pastes the image into the issue and submits it on github.com.
Opening the page does send the title, labels, page address and caption text
to github.com, in its URL; that is the embed's one exception to the repo's
no-network rule (CLAUDE.md rule 1). The image stays on the clipboard until
the user pastes it. The address leaves out the query string, which
often carries tokens. It keeps the hash only when it is a route (`#/…`),
where hash-routed apps keep their route, cut at its own `?` or `&`; any
other hash, such as an OAuth redirect's `#access_token=…`, is left out
too. If the browser blocks the new tab, the bar shows a link to it instead.

```html
<paste2prompt-overlay issue-repo="your-org/your-app" issue-labels="bug"></paste2prompt-overlay>
<script type="module">
  document.querySelector("paste2prompt-overlay").issueContext = `**Build:** ${BUILD}`;
</script>
```

## Submit

For hosts that take the output themselves (a bug tracker with its own
backend, say). Set both the `submit-notice` attribute and the `onSubmit`
property and the top bar shows the notice, then a **Submit** button; with
either missing, neither shows and nothing can be called.

```html
<paste2prompt-overlay submit-notice="Sends to dashboard.example.com"></paste2prompt-overlay>
<script type="module">
  document.querySelector("paste2prompt-overlay").onSubmit = async ({ png, caption, document, page }) => {
    // Your upload, your responsibility.
  };
</script>
```

The callback is called once per click on **Submit**, and never on open, edit
or close, with `{ png: Blob, caption: string, document: object, page: string }`.
`page` is the captured address without its query string; its hash is kept
only when it is a route (`#/…`), cut at its own `?` or `&`, and any other
hash is left out, exactly as for Open issue. The embed makes no
network call itself; make the notice say where your callback sends it. If the
callback throws or rejects, the bar shows the error. `npm test` enforces this:
`test/no-network.test.ts` fails on any network API in the embed's own sources
(dependencies are not scanned).

## Hotkey

A keyboard chord that opens the overlay, for hosts that hide the launcher or
want a second way in:

```html
<paste2prompt-overlay hotkey="Alt+Shift+P"></paste2prompt-overlay>
```

The chord does exactly what a click on the launcher does. It is opt-in:
without the attribute no key listener is installed. One chord per element:

- At least one modifier is required (`Alt`, `Ctrl`/`Control`, `Shift`,
  `Meta`/`Cmd`/`Command`), then a key (`P`, `1`, `F1`, `Space`, `Enter`, …).
  Names are case-insensitive.
- An unparsable value — a bare key, an unknown modifier, an empty string — is
  ignored with one `console.warn`.
- The chord does nothing while the editor is already open, and is ignored
  while focus is in a text field, a `select` or a `contenteditable` element
  of the page, so typing is never intercepted.
- Removing the attribute or disconnecting the element removes the listener;
  changing the attribute re-reads it.

## Picking elements

Before the capture, the page stays live under a bar: hovering outlines the
element under the pointer, and a click or tap marks it (again to unmark).
The page doesn't see those clicks. **Capture** (or Enter) captures the
viewport, and the editor opens with a hint edit on each marked element, the
first one selected for its hint; **Cancel** (or Esc) closes without
capturing. Capture with nothing marked to just annotate the page.

For each element the editor keeps, with the edit in its document JSON:
- `selector`: a CSS selector that matched only that element, built upward
  from it (a unique `data-testid` or id where there is one);
- `tag`, and `role` if it has the attribute;
- `label`: its `aria-label`, else `data-testid`, else its text, cut to 40
  characters.

The caption doesn't print them yet. Adding them changes the output format
(the repo's CLAUDE.md rule 4), which waits for the model comparison in
`docs/EMBED.md`.

The picker is adapted from [ProPanes](https://github.com/tinkerer/propanes)'
element picker (MIT, Copyright (c) 2026 Amir Hirsch); `src/picker.ts` carries
its license notice, and the bundle keeps it.

## Capture

The viewport is captured with [html-to-image](https://github.com/bubkoo/html-to-image)
(MIT), which re-renders the DOM into a canvas: no permission prompt, but not
pixel-exact. Cross-origin images without CORS headers come out blank, and
`position: fixed` elements are misplaced on a scrolled page. To inline the
page's own images and fonts it fetches them again, from wherever the page
loaded them.

## Build

Needs the Rust toolchain (`rust-toolchain.toml`),
[wasm-pack](https://rustwasm.github.io/wasm-pack/) and binaryen 123 or later
for `wasm-opt`. `build-wasm.mjs` finds `wasm-opt` through `$WASM_OPT`, then
trunk's cached copy (any `trunk build` in `crates/web` downloads it), then
`PATH`.

```sh
npm run build -w @2amlogic/paste2prompt-element   # wasm + bundle + types into dist/
npm run demo -w @2amlogic/paste2prompt-element    # dist/demo.js for demo/index.html
python3 -m http.server                   # from the repo root; open /packages/element/demo/
```
