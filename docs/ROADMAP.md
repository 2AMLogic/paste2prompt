# paste2prompt roadmap

paste2prompt turns a pasted image plus marked regions and ordered edits into
one self-describing PNG that any multimodal LLM chat can read, entirely in the
browser: no server, and the image never leaves the machine (`CLAUDE.md`
rule 1). The standalone app at paste2prompt.com does this today. The work
still open is the embeddable overlay for host web apps (epic #86): its last
unbuilt phase prints each picked element's identity in the caption, and only
if a with/without comparison across models shows that it helps a model find
the right component (#119, `CLAUDE.md` rule 4).

Status as of 2026-12-21, `main` @ `15466c0`. This file orders the work. The
design of record is [`SPEC.md`](SPEC.md) (standalone app) and
[`EMBED.md`](EMBED.md) (overlay for host web apps); the standing rules are in
[`CLAUDE.md`](../CLAUDE.md); the evidence is the code, tests and issues linked
below.

## Where it stands

**Standalone app (v1 flow): built** (README: "early", v1 flow works end to end).

- `crates/core` holds the edit model, history, caption text and PNG export
  with no browser dependency. CI checks that it builds for
  `wasm32-unknown-unknown` without `web-sys`, `js-sys` or `wasm-bindgen`
  (`.github/workflows/ci.yml`).
- All six operations in SPEC §Operations exist (`crates/core/src/op.rs`):
  translate, scale, mirror, rotate, hint and label, with named regions.
  Lassos are closed centripetal Catmull-Rom splines
  (`crates/core/src/geometry.rs`).
- The export is pinned by golden PNGs (`crates/core/tests/golden/`) and by
  text-layout snapshots (`crates/core/src/render/text/snapshots/`, #51). The
  text path is harfrust + read-fonts + unicode-linebreak over a bundled Inter
  subset; cosmic-text was removed (#43).
- `crates/web` is the Leptos shell: paste, file open and drag and drop
  (`src/input/`), the keymap with its non-Latin layout fallback
  (`src/keymap/`, #53, #57, #64), responsive layout (#69, #71, #73), Start
  over and Clear edits (#68).
- The privacy guard (`scripts/privacy_check.py`, tests in
  `scripts/test_privacy_check.py`) runs on the built `dist/` in CI and in the
  deploy build; a failing guard uploads nothing (README §Deploy).
- `SPEC.md` matches the code again: the current text stack, document format
  version 3 (`FORMAT_VERSION` in `crates/core/src/document.rs`) and Workers
  static assets (#130, PR #134).

**Embed (epic #86): phases 1, 2, 4 and 5 built; phase 3 not started.**

| Phase | State | Evidence |
|---|---|---|
| 0. Decisions | resolved | `EMBED.md` §Open questions 1 to 3; `CLAUDE.md` rules 1 and 3 |
| 1. Shadow-root mount | built | PRs #88, #94; `crates/embed`, `crates/web/src/embed.rs` |
| 2. Element picker | built | PR #94; `packages/element/src/picker.ts`, `crates/core/src/element.rs` |
| 3. Caption extension | not started | #119; `EMBED.md` §Caption format extension |
| 4. Outputs | built | Open issue (PR #89), Submit / `onSubmit` (PR #123) |
| 5. React wrapper and release | wrapper built; release to GitHub Packages only | PRs #88, #90, #100; both packages at 0.2.0 |
| 6. Dogfooding | not tracked in this repo | `EMBED.md` §Phases item 6 |

All three Now items of the 2026-11-13 roadmap landed: the `SPEC.md` update
(#130), the opt-in `hotkey` attribute (#131, PR #135, and #136 for inputs
inside a host's shadow DOM; `packages/element/src/hotkey.ts`), and the measured
wasm size printed by the build and quoted in `EMBED.md` §Architecture (#132,
PR #133). Earlier hardening: #95, #96, #97 (fixes), #98 and #115 (packages
built and tested on pull requests), #124 (a test fails the build on network
code in the embed's own sources, `packages/element/test/no-network.test.ts`).

Every merge since 2026-11-15 has been a dependency bump or a tooling resync;
no feature or format work has landed since PR #137.

## Now

Nothing is filed that an agent can build today. The open issues are #86 (the
epic), #119 and #148, and the last two are with the operator (see Blocked).
The next buildable work comes from one of two places: #119's evidence stage
being run by a person, or a proposal drawn from Later that answers its
question first.

## Next

- **Phase 3, format stage (#119, stage 2).** Print `Page:` and
  `element <selector> "<label>"` in the caption (`crates/core/src/caption.rs`),
  with the page passed as an optional argument so the document format does not
  change and standalone captions stay byte-identical.
  Done when: the acceptance list in #119 is met.
  Unblocked by: the stage 1 evidence under `docs/examples/embed/` (see
  Blocked). If the evidence says the lines do not help, the outcome is a note
  in `EMBED.md` and no format change.
- **Update the epic.** #86's checklist still shows every phase unticked; once
  #119 resolves either way, bring it in line with `EMBED.md`.

## Later

Direction from the design documents, each with the question to answer first.

- **Capture one picked element, cropped** (`EMBED.md` §Flow, "Not built").
  Question: does a cropped capture still give a model enough surrounding
  context, and how do percentage coordinates read on a crop? Rule 4 asks for
  an example before the format changes.
- **Real-pixel capture through `getDisplayMedia`** (`EMBED.md` §Architecture,
  "Not built"). Question: which host pages lose enough under `html-to-image`
  (cross-origin images, CSS effects) to justify a browser permission prompt?
- **React component name in element identity** (`EMBED.md` §Element identity,
  "Not built"). Question: is the fiber lookup stable enough across React
  versions and available outside dev builds, and does it need a new document
  format version?
- **`usePaste2Prompt()` hook and a public `capture()`** in the React wrapper
  (`EMBED.md` §Architecture, "Not built"). Question: which host needs them
  that `open()` and `close(force?)` on the ref do not serve?
- **Reopening exports** (`SPEC.md` §Out of scope: the edit list as JSON in a
  PNG `iTXt` chunk). Question: is Download-only round-tripping worth it when
  clipboard copies can strip the chunk?

## Blocked and waiting

- **#119, stage 1 (evidence) needs a person.** The Builder stopped on
  2026-11-05 without changing code: the comparison needs 5 to 10 real
  dashboard captures with picks and access to two or three current models,
  and the fleet host has neither. The issue carries `loom:operator`. Until the
  PNGs, prompts, answers and scored table are committed under
  `docs/examples/embed/`, phase 3 cannot move. `docs/examples/` holds only
  export samples today.
- **#148, grouping the font crates in Dependabot.** `harfrust` and
  `read-fonts` must move together (`crates/core/Cargo.toml`), and Dependabot
  keeps filing them apart. `.github/dependabot.yml` is rendered from a policy
  kept outside this repo, so no file here can be edited to fix it; the issue
  carries `loom:operator`.
- **Release to public npm.** Not built, and the license ruling on #86 says it
  does not decide whether to publish there (`EMBED.md` §Phases item 5). Needs
  an operator decision before any work.
- **Commercial license terms.** Commercial use is by separate license, and the
  terms come from the operator once counsel approves them (`CLAUDE.md`
  rule 3). Nothing to build here.

Resolved since the last roadmap: #1 (bootstrap) closed on 2026-12-21 with its
last box, fleet admission, done.

## Not planned

From `SPEC.md` §Out of scope and `EMBED.md` §What it is not:

- Sending anything to an LLM API, any server component, or network code in
  the embed itself (rule 1); an upload belongs to the host's `onSubmit` code.
- An agent bridge that lets agents drive the live page.
- Browser extensions, a desktop build, or multiple images per session.
- Persisting sessions across reloads, beyond the per-viewer draft of the
  instruction text.

## Open direction questions

The repository does not answer these, so they are undecided:

1. Who runs #119's evidence stage (5 to 10 dashboard captures sent to two or
   three current models), and if nobody will, should phase 3 be closed with a
   note in `EMBED.md` instead of staying open?
2. Once #119 resolves, is the embed epic #86 finished, or does it stay open
   for the "Not built" items in `EMBED.md` (cropped element capture,
   `getDisplayMedia`, React component name, the `usePaste2Prompt()` hook)?
3. Which Later item, if any, should an Architect propose first? The design
   documents list them without an order.
4. Will the embed packages be published to public npm under PolyForm
   Noncommercial, or stay on GitHub Packages only?
5. The README still says "Status: early". What has to be true for the
   standalone app to drop that label, and is any standalone work wanted
   beyond the v1 flow that is built?
