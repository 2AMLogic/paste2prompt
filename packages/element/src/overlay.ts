import appCss from "../../../crates/web/style.css";
import chromeCss from "./chrome.css";
import { captureViewport } from "./capture.js";
import { type Hotkey, matchesHotkey, parseHotkey } from "./hotkey.js";
import { type Editor, type IssueOptions, loadEditor } from "./load-wasm.js";
import { runSubmit, submitEnabled, type SubmitHandler } from "./submit.js";
import { type PickedElement, type PickSession, pickBoxes, startPicker } from "./picker.js";

/** Where the launcher button floats. */
export type LauncherPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left";

/** The custom element's tag name. */
export const TAG_NAME = "paste2prompt-overlay";

const DISCARD_PROMPT = "Close and discard your marks?";

// A pencil over a frame.
const LAUNCHER_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="m9 15 1.5-4L16 5.5a1.4 1.4 0 0 1 2 2L12.5 13z"/></svg>`;

// Server-side rendering imports this module without a DOM; only the
// browser ever constructs the element.
const Base: typeof HTMLElement =
  typeof HTMLElement === "undefined" ? (class {} as typeof HTMLElement) : HTMLElement;

let sheet: CSSStyleSheet | undefined;

/**
 * The overlay that is picking, capturing or showing its editor. The embed
 * keeps one editor root per page, so a second overlay must not open over it.
 */
let active: Paste2PromptOverlay | undefined;

function styles(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(`${chromeCss}\n${appCss}`);
  }
  return sheet;
}

/**
 * `<paste2prompt-overlay>`: a floating launcher button that lets the user
 * pick elements of the page, captures it and opens the paste2prompt editor
 * over it, with a hint edit on each picked element.
 *
 * Attributes:
 * - `position`: where the launcher floats (`bottom-right` by default).
 * - `no-launcher`: hide the launcher; open with {@link open} instead.
 * - `no-picker`: capture straight away, without picking elements first.
 * - `issue-repo`: `owner/name` of a GitHub repository. The panel then has
 *   an **Open issue** button: it copies the annotated PNG and opens that
 *   repository's new-issue page, pre-filled with the page address and the
 *   caption, for the user to paste the image into and submit.
 * - `issue-labels`: comma-separated labels for that issue.
 *
 * - `submit-notice`: text naming where the host sends the output, such as
 *   "Sends to dashboard.example.com". With the {@link onSubmit} property it
 *   adds a **Submit** button, with this notice shown before it.
 * - `hotkey`: one chord, such as `Alt+Shift+P`, that opens the overlay as a
 *   click on the launcher does. Opt-in: without the attribute no key
 *   listener is installed. The chord needs at least one modifier; a value
 *   that does not parse is ignored with a `console.warn`. The chord does
 *   nothing while the editor is open, and is ignored while focus is in a
 *   text field or other editable element of the page
 *   (`hotkey.ts` holds the parsing and matching).
 *
 * The {@link issueContext} property adds lines to the issue body (a build
 * version, say). The {@link onSubmit} property is the host's callback for
 * Submit.
 *
 * Events (on the element): `paste2prompt-open` once the editor shows,
 * `paste2prompt-close` once it is gone.
 *
 * The capture goes straight into the editor, and the editor's output goes
 * to the clipboard or a download. The one exception (CLAUDE.md rule 1) is
 * Open issue: on that click, the new-issue URL carries the title, labels,
 * page address and caption text to github.com. The image stays on the
 * clipboard until the user pastes it. The other is Submit (operator,
 * 2026-11-05): only when the host opts in with both `submit-notice` and
 * {@link onSubmit}, and only on that click, the embed hands
 * `{ png, caption, document, page }` to the host's callback. The embed makes
 * no network call of its own; what the callback does is the host's.
 */
export class Paste2PromptOverlay extends Base {
  #shadow: ShadowRoot;
  #launcher: HTMLButtonElement;
  #panel: HTMLElement;
  #title: HTMLElement;
  #notice: HTMLElement;
  #issueButton: HTMLButtonElement;
  #submitNotice: HTMLElement;
  #submitButton: HTMLButtonElement;
  #closeButton: HTMLButtonElement;
  /** The captured page's address, for the issue body. */
  #pageAddress = "";
  #page: HTMLElement;
  #editor: Editor | undefined;
  /** The element pick in progress, before the capture. */
  #picking: PickSession | undefined;
  #busy = false;
  /** Bumped by every open and close, so a superseded open stops. */
  #attempt = 0;
  /** The parsed `hotkey` attribute, when it holds a valid chord. */
  #hotkey: Hotkey | undefined;

  static observedAttributes = ["hotkey"];

  /** Extra lines for the body of an issue opened from the editor. */
  issueContext = "";

  /**
   * The host's Submit callback. Called once per click on **Submit**, never
   * on open, edit or close. The button shows only with this and the
   * `submit-notice` attribute both set (read when the editor opens).
   */
  onSubmit: SubmitHandler | undefined;

  constructor() {
    super();
    this.#shadow = this.attachShadow({ mode: "open" });
    this.#shadow.adoptedStyleSheets = [styles()];
    this.#shadow.innerHTML = `
      <button type="button" class="launcher" part="launcher"
        aria-label="Annotate this page with paste2prompt"
        title="Annotate this page (paste2prompt)">${LAUNCHER_ICON}</button>
      <div class="panel" part="panel" role="dialog" aria-modal="true"
        aria-label="paste2prompt" hidden>
        <div class="bar">
          <span class="title"></span>
          <span class="bar-notice" role="status"></span>
          <span class="submit-notice" hidden></span>
          <button type="button" class="submit" hidden>Submit</button>
          <button type="button" class="issue" hidden></button>
          <button type="button" class="close">Close</button>
        </div>
        <div class="p2p-page"></div>
      </div>`;
    const $ = <T extends Element>(selector: string) => this.#shadow.querySelector<T>(selector)!;
    this.#launcher = $("button.launcher");
    this.#panel = $(".panel");
    this.#title = $(".title");
    this.#notice = $(".bar-notice");
    this.#issueButton = $("button.issue");
    this.#submitNotice = $(".submit-notice");
    this.#submitButton = $("button.submit");
    this.#submitButton.addEventListener("click", () => void this.#submit());
    this.#issueButton.addEventListener("click", () => this.#openIssue());
    this.#page = $(".p2p-page");
    this.#launcher.addEventListener("click", () => void this.open());
    this.#closeButton = $("button.close");
    this.#closeButton.addEventListener("click", () => this.close());
  }

  /**
   * The `hotkey` attribute, re-read on every change: a valid chord arms the
   * document keydown listener, anything else disarms it, with one warning
   * for a value that does not parse.
   */
  attributeChangedCallback(name: string, oldValue: string | null, value: string | null): void {
    if (name !== "hotkey") return;
    this.#hotkey = undefined;
    this.#unlistenHotkey();
    if (value === null) return;
    const hotkey = parseHotkey(value);
    if (!hotkey) {
      console.warn(
        `paste2prompt: ignoring hotkey ${JSON.stringify(value)}: expected one chord like ` +
          `"Alt+Shift+P" (at least one modifier, then a key)`,
      );
      return;
    }
    this.#hotkey = hotkey;
    if (this.isConnected) document.addEventListener("keydown", this.#onHotkeyDown);
  }

  connectedCallback(): void {
    if (this.#hotkey) document.addEventListener("keydown", this.#onHotkeyDown);
  }

  /** The chord: like clicking the launcher, unless the page is being typed in. */
  #onHotkeyDown = (event: KeyboardEvent): void => {
    if (!this.#hotkey || !matchesHotkey(this.#hotkey, event)) return;
    const target = event.composedPath()[0] ?? event.target;
    if (target instanceof HTMLElement) {
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
        return;
      }
    }
    if (this.isOpen) return;
    event.preventDefault();
    void this.open();
  };

  #unlistenHotkey(): void {
    document.removeEventListener("keydown", this.#onHotkeyDown);
  }

  /** Whether the editor is showing. */
  get isOpen(): boolean {
    return this.#editor !== undefined;
  }

  /**
   * Lets the user pick elements (unless `no-picker` is set), then captures
   * the viewport and opens the editor with it. Does nothing if the editor
   * is already open or opening, or if another overlay on the page is.
   */
  async open(): Promise<void> {
    if (this.#editor || this.#busy) return;
    if (active && active !== this) return;
    active = this;
    const attempt = ++this.#attempt;
    const stale = () => attempt !== this.#attempt;
    this.#busy = true;
    try {
      // Start loading the editor while the user picks and the page is
      // captured.
      const editor = loadEditor();
      // Handled below; this only stops an unhandled rejection when the
      // capture fails first.
      editor.catch(() => {});
      let picked: PickedElement[] = [];
      if (!this.hasAttribute("no-picker")) {
        // The pick bar covers the launcher's corner.
        this.#launcher.hidden = true;
        this.#picking = startPicker(this.#shadow, this);
        const result = await this.#picking.done;
        this.#picking = undefined;
        this.#launcher.hidden = false;
        if (stale()) return;
        if (result === null) {
          // Cancelled: nothing is open, so let any overlay open.
          if (active === this) active = undefined;
          return;
        }
        picked = result;
      }
      this.#launcher.setAttribute("aria-busy", "true");
      // The page address without the query string, which often carries
      // tokens. The hash stays here, since hash-routed apps keep the route
      // there; before it leaves the page (the Open issue URL, the Submit
      // payload) it is dropped unless it is a `#/…` route, because an OAuth
      // redirect puts credentials in the hash.
      this.#pageAddress = `${location.origin}${location.pathname}${location.hash}`;
      this.#title.textContent = `Annotating ${location.host}${location.pathname}${location.hash}`;
      // The panel is part of this element, which the capture leaves out.
      this.#status("Capturing the page…");
      this.#panel.hidden = false;
      // The dialog is modal: move focus into it. Close returns it to the
      // launcher.
      this.#closeButton.focus();
      // Measured now, against the viewport the capture is about to take.
      const picks = pickBoxes(picked);
      let image: Blob;
      try {
        image = await captureViewport(this);
        if (stale()) return;
      } catch (err) {
        if (stale()) return;
        console.error("paste2prompt: page capture failed", err);
        this.#failed("Couldn't capture the page. See the console for details.");
        return;
      }
      this.#status("Loading the editor…");
      let mod;
      try {
        mod = await editor;
        if (stale()) return;
      } catch (err) {
        if (stale()) return;
        console.error("paste2prompt: the editor failed to load", err);
        this.#failed("The editor failed to load. See the console for details.");
        return;
      }
      this.#page.replaceChildren();
      this.#editor = mod.open(this.#shadow, this.#page, image, "Page capture", picks);
      const issue = this.#issue();
      this.#issueButton.hidden = !issue;
      if (issue) this.#issueButton.textContent = `Open issue in ${issue.repo}`;
      const notice = this.getAttribute("submit-notice")?.trim() ?? "";
      const submit = submitEnabled(notice, this.onSubmit);
      this.#submitNotice.textContent = submit ? notice : "";
      this.#submitNotice.hidden = !submit;
      this.#submitButton.hidden = !submit;
      this.dispatchEvent(new CustomEvent("paste2prompt-open"));
    } finally {
      if (!stale()) this.#idle();
    }
  }

  #idle(): void {
    this.#busy = false;
    this.#launcher.removeAttribute("aria-busy");
  }

  /** The Open issue settings from the attributes, if `issue-repo` is set. */
  #issue(): IssueOptions | undefined {
    const repo = this.getAttribute("issue-repo")?.trim();
    if (!repo) return undefined;
    const labels = (this.getAttribute("issue-labels") ?? "")
      .split(",")
      .map((l) => l.trim())
      .filter(Boolean);
    return { repo, labels, context: this.issueContext, page: this.#pageAddress };
  }

  /**
   * Open issue: copies the PNG, then opens the pre-filled new-issue page.
   * In that order: a tab opened first takes the focus, and the clipboard
   * refuses a page without it. The copy starts in the click itself (Safari
   * refuses one that starts after an await). The tab therefore opens after an
   * await, so a popup blocker may stop it; the bar then shows the same URL as
   * a link (and does the same if the copy fails), so nothing is lost.
   */
  #openIssue(): void {
    const editor = this.#editor;
    const issue = this.#issue();
    if (!editor || !issue) return;
    let url: string;
    try {
      url = editor.issueUrl(issue);
    } catch (err) {
      this.#say(err instanceof Error ? err.message : String(err));
      return;
    }
    let copied: Promise<void>;
    try {
      copied = navigator.clipboard.write([new ClipboardItem({ "image/png": editor.renderPng() })]);
    } catch (err) {
      copied = Promise.reject(err);
    }
    this.#say("Copying the image…");
    copied.then(
      () => {
        if (openTab(url)) this.#say("Image copied. Paste it into the new issue.");
        else this.#say("Image copied. Open the new issue and paste it there:", url);
      },
      (err: unknown) => {
        console.warn("paste2prompt: couldn't copy the image", err);
        this.#say("Couldn't copy the image. Download the PNG and attach it to the new issue:", url);
      },
    );
  }

  /** Submit: hands the output to the host's callback, once per click. */
  async #submit(): Promise<void> {
    const editor = this.#editor;
    const handler = this.onSubmit;
    if (!editor || !handler || this.#submitButton.disabled) return;
    this.#submitButton.disabled = true;
    this.#say("Submitting…");
    try {
      const error = await runSubmit(handler, editor, this.#pageAddress);
      // The editor may have closed meanwhile; its bar is cleared then.
      if (this.#editor === editor) this.#say(error ?? "Submitted.");
    } finally {
      this.#submitButton.disabled = false;
    }
  }

  /** Shows a message in the bar, with a link to the new issue if given. */
  #say(message: string, issueUrl?: string): void {
    const parts: Node[] = [document.createTextNode(message)];
    if (issueUrl) {
      const a = document.createElement("a");
      a.href = issueUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Open the new issue";
      parts.push(document.createTextNode(" "), a);
    }
    this.#notice.replaceChildren(...parts);
  }

  /** Shows progress where the editor will be, in visible text. */
  #status(message: string): void {
    const p = document.createElement("p");
    p.className = "p2p-status";
    p.setAttribute("role", "status");
    p.textContent = message;
    this.#page.replaceChildren(p);
  }

  /** Shows why opening failed, with a retry. */
  #failed(message: string): void {
    const p = document.createElement("p");
    p.className = "p2p-status error";
    p.setAttribute("role", "alert");
    p.textContent = message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => {
      this.#panel.hidden = true;
      void this.open();
    });
    this.#page.replaceChildren(p, retry);
  }

  /**
   * Closes the editor. Asks first when there are marks to lose, unless
   * `force` is set.
   */
  close(force = false): void {
    const editor = this.#editor;
    if (editor && !force && editor.hasEdits() && !window.confirm(DISCARD_PROMPT)) return;
    // Also stops an open still picking, capturing or loading.
    this.#attempt++;
    this.#picking?.cancel();
    this.#picking = undefined;
    this.#launcher.hidden = false;
    this.#idle();
    this.#editor = undefined;
    if (active === this) active = undefined;
    editor?.close();
    this.#page.replaceChildren();
    this.#notice.replaceChildren();
    this.#issueButton.hidden = true;
    this.#submitButton.hidden = true;
    this.#submitNotice.hidden = true;
    this.#panel.hidden = true;
    if (editor) {
      this.dispatchEvent(new CustomEvent("paste2prompt-close"));
      this.#launcher.focus();
    }
  }

  disconnectedCallback(): void {
    this.#unlistenHotkey();
    this.close(true);
  }
}

/**
 * Opens `url` in a new tab with no handle back to this page. `false` when
 * the browser blocked it. (Opened blank, then sent on: `noopener` in the
 * features would make `open` return null, hiding whether it was blocked.)
 */
function openTab(url: string): boolean {
  const tab = window.open("", "_blank");
  if (!tab) return false;
  tab.opener = null;
  tab.location.href = url;
  return true;
}

/** Registers `<paste2prompt-overlay>` once. Safe to call during SSR. */
export function defineOverlay(): void {
  if (typeof customElements !== "undefined" && !customElements.get(TAG_NAME)) {
    customElements.define(TAG_NAME, Paste2PromptOverlay);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    [TAG_NAME]: Paste2PromptOverlay;
  }
}
