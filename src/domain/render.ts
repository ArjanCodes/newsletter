import { Marked, type RendererObject, type Tokens } from "marked";

/**
 * One Markdown source, rendered three ways: an email's HTML part, its
 * plain-text part, and the page of the public archive. On top of Markdown
 * (GitHub's flavour) there is one shortcode, a button, on a line of its own:
 *
 *     ::button[Watch the video](https://www.youtube.com/…)
 *
 * Images (`![alt](url)`) and dividers (`---`) are Markdown's own. Raw HTML
 * in the source is shown as text, and a link or an image whose address
 * isn't http(s) or mailto keeps only its text.
 */

/** The email's HTML and plain-text parts. */
interface RenderedEmail {
  html: string;
  text: string;
}

export function renderEmail(source: string): RenderedEmail {
  return {
    html: emailLayout(emailMarkdown.parse(source) as string),
    text: plainText(textMarkdown.parse(source) as string),
  };
}

/** Semantic HTML for the website, without styles or tracking. */
export function renderWeb(source: string): string {
  return webMarkdown.parse(source) as string;
}

interface Button extends Tokens.Generic {
  type: "button";
  label: string;
  href: string;
}

const BUTTON = /^::button\[([^\]\n]+)\]\(([^)\s]+)\)[ \t]*(?:\n+|$)/;

/** Builds a parser whose button and HTML are rendered as given. */
function markdown(
  renderer: RendererObject,
  button: (button: Button) => string,
): Marked {
  return new Marked({
    gfm: true,
    // A line break in the source stays one, as in a letter.
    breaks: true,
    renderer,
    extensions: [
      {
        name: "button",
        level: "block",
        start: (src) => {
          const at = src.indexOf("::button[");
          return at < 0 ? undefined : at;
        },
        tokenizer: (src) => {
          const match = BUTTON.exec(src);
          if (!match) return;
          return {
            type: "button",
            raw: match[0],
            label: match[1] ?? "",
            href: match[2] ?? "",
          };
        },
        renderer: (token) => button(token as Button),
      },
    ],
  });
}

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

function isSafe(href: string): boolean {
  return SAFE_URL.test(href);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// The web page: Markdown's own HTML, made safe.

const webMarkdown = markdown(
  {
    html: ({ text }) => escapeHtml(text),
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!isSafe(href)) return text;
      const titled = title ? ` title="${escapeHtml(title)}"` : "";
      return `<a href="${escapeHtml(href)}"${titled}>${text}</a>`;
    },
    image: ({ href, text, title }) => {
      if (!isSafe(href)) return escapeHtml(text);
      const titled = title ? ` title="${escapeHtml(title)}"` : "";
      return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${titled} loading="lazy">`;
    },
  },
  ({ label, href }) =>
    isSafe(href)
      ? `<p><a class="button" href="${escapeHtml(href)}">${escapeHtml(label)}</a></p>\n`
      : `<p>${escapeHtml(label)}</p>\n`,
);

// The email: the same elements, with their styles inline, as email clients
// ignore a stylesheet, and a layout of tables, which they all understand.

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "SFMono-Regular, Menlo, Consolas, monospace";
const INK = "#18181b";
const MUTED = "#52525b";
const ACCENT = "#2563eb";
const LINE = "#e4e4e7";
const PAPER = "#f4f4f5";

const HEADING_SIZES: Record<number, string> = {
  1: "26px",
  2: "21px",
  3: "18px",
};

const emailMarkdown = markdown(
  {
    html: ({ text }) => escapeHtml(text),
    paragraph({ tokens }) {
      return `<p style="margin:0 0 16px">${this.parser.parseInline(tokens)}</p>\n`;
    },
    heading({ tokens, depth }) {
      const size = HEADING_SIZES[depth] ?? "16px";
      // The title usually opens the email, under the padding of its column.
      const margin = depth === 1 ? "0 0 16px" : "32px 0 12px";
      return `<h${depth} style="margin:${margin};font-size:${size};line-height:1.3;font-weight:700;color:${INK}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!isSafe(href)) return text;
      return `<a href="${escapeHtml(href)}" style="color:${ACCENT};text-decoration:underline">${text}</a>`;
    },
    image: ({ href, text }) => {
      if (!isSafe(href)) return escapeHtml(text);
      return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0;margin:0 auto">`;
    },
    list({ ordered, start, items }) {
      const tag = ordered ? "ol" : "ul";
      const from =
        ordered && start !== "" && start !== 1 ? ` start="${start}"` : "";
      const body = items
        .map(
          (item) =>
            `<li style="margin:0 0 8px">${this.parser.parse(item.tokens)}</li>\n`,
        )
        .join("");
      return `<${tag}${from} style="margin:0 0 16px;padding-left:24px">\n${body}</${tag}>\n`;
    },
    blockquote({ tokens }) {
      return `<blockquote style="margin:0 0 16px;padding:0 0 0 16px;border-left:4px solid ${LINE};color:${MUTED}">\n${this.parser.parse(tokens)}</blockquote>\n`;
    },
    code: ({ text }) =>
      `<pre style="margin:0 0 16px;padding:16px;background:${PAPER};border-radius:6px;overflow-x:auto;font-family:${MONO};font-size:14px;line-height:1.5"><code>${escapeHtml(text)}</code></pre>\n`,
    codespan: ({ text }) =>
      `<code style="padding:2px 4px;background:${PAPER};border-radius:4px;font-family:${MONO};font-size:14px">${escapeHtml(text)}</code>`,
    hr: () =>
      `<hr style="margin:32px 0;border:0;border-top:1px solid ${LINE}">\n`,
    table({ header, rows }) {
      const cell = (tag: string, { tokens, align }: Tokens.TableCell) =>
        `<${tag} align="${align ?? "left"}" style="padding:8px 12px;border-bottom:1px solid ${LINE}">${this.parser.parseInline(tokens)}</${tag}>`;
      const head = header.map((c) => cell("th", c)).join("");
      const body = rows
        .map((row) => `<tr>${row.map((c) => cell("td", c)).join("")}</tr>\n`)
        .join("");
      return `<table cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;border-collapse:collapse;font-size:15px">\n<tr>${head}</tr>\n${body}</table>\n`;
    },
  },
  ({ label, href }) =>
    isSafe(href)
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px"><tr><td style="border-radius:6px;background:${ACCENT}"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;border-radius:6px;color:#ffffff;font-weight:600;text-decoration:none">${escapeHtml(label)}</a></td></tr></table>\n`
      : `<p style="margin:0 0 16px">${escapeHtml(label)}</p>\n`,
);

/** A single column, 600 pixels at most, on a light grey background. */
function emailLayout(content: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
</head>
<body style="margin:0;padding:0;background:${PAPER}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAPER}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px">
<tr><td style="padding:32px;font-family:${FONT};font-size:16px;line-height:1.6;color:${INK}">
${content}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

// The plain-text part: the text as written, with each link's address
// beside its text and each button as its label and address.

const textMarkdown = markdown(
  {
    html: ({ text }) => text,
    text(token) {
      return "tokens" in token && token.tokens
        ? this.parser.parseInline(token.tokens)
        : token.text;
    },
    checkbox: ({ checked }) => (checked ? "[x] " : "[ ] "),
    strong({ tokens }) {
      return this.parser.parseInline(tokens);
    },
    em({ tokens }) {
      return this.parser.parseInline(tokens);
    },
    del({ tokens }) {
      return this.parser.parseInline(tokens);
    },
    codespan: ({ text }) => text,
    br: () => "\n",
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!isSafe(href)) return text;
      const address = href.replace(/^mailto:/i, "");
      return text === href || text === address ? text : `${text} (${address})`;
    },
    image: ({ text }) => text,
    paragraph({ tokens }) {
      return `${this.parser.parseInline(tokens)}\n\n`;
    },
    heading({ tokens }) {
      return `${this.parser.parseInline(tokens)}\n\n`;
    },
    list({ ordered, start, items }) {
      const first = ordered && typeof start === "number" ? start : 1;
      const body = items
        .map((item, index) => {
          const marker = ordered ? `${first + index}. ` : "- ";
          // Each block on its own line: a nested list follows its text.
          const content = item.tokens
            .map((token) => this.parser.parse([token]).trim())
            .filter(Boolean)
            .join("\n")
            .replaceAll("\n", `\n${" ".repeat(marker.length)}`);
          return `${marker}${content}\n`;
        })
        .join("");
      return `${body}\n`;
    },
    blockquote({ tokens }) {
      const content = this.parser.parse(tokens).trim();
      return `${content.replace(/^/gm, "> ").replace(/^> $/gm, ">")}\n\n`;
    },
    code: ({ text }) => `${text.replace(/^/gm, "    ")}\n\n`,
    hr: () => "---\n\n",
    table({ header, rows }) {
      const row = (cells: Tokens.TableCell[]) =>
        cells.map((cell) => this.parser.parseInline(cell.tokens)).join(" | ");
      return `${[row(header), ...rows.map(row)].join("\n")}\n\n`;
    },
    space: () => "",
  },
  ({ label, href }) =>
    isSafe(href) ? `${label}: ${href}\n\n` : `${label}\n\n`,
);

/** At most one empty line in a row, and one line break at the end. */
function plainText(text: string): string {
  return `${text.replace(/\n{3,}/g, "\n\n").trim()}\n`;
}
