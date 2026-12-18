import { describe, expect, test } from "vitest";
import { renderEmail, renderWeb } from "../../src/domain/render.ts";

const source = `# Hello & welcome

This week: **types**, a [video](https://example.com/v?a=1&b=2) and \`code\`.

::button[Watch it](https://example.com/watch)

![A diagram](https://cdn.example.com/d.png)

---

- one
- two
  1. nested
`;

describe("the web page", () => {
  test("is semantic HTML without styles", () => {
    const html = renderWeb(source);

    expect(html).toContain("<h1>Hello &amp; welcome</h1>");
    expect(html).toContain(
      '<a href="https://example.com/v?a=1&amp;b=2">video</a>',
    );
    expect(html).toContain(
      '<p><a class="button" href="https://example.com/watch">Watch it</a></p>',
    );
    expect(html).toContain(
      '<img src="https://cdn.example.com/d.png" alt="A diagram" loading="lazy">',
    );
    expect(html).toContain("<hr>");
    expect(html).not.toContain("style=");
  });
});

describe("the email", () => {
  test("is a whole document with its styles inline", () => {
    const { html } = renderEmail(source);

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain("Hello &amp; welcome</h1>");
    expect(html).toMatch(
      /<a href="https:\/\/example.com\/watch" style="[^"]+">Watch it<\/a><\/td><\/tr><\/table>/,
    );
    expect(html).toMatch(
      /<img src="https:\/\/cdn.example.com\/d.png" alt="A diagram" [^>]*style="[^"]*max-width/,
    );
    expect(html).not.toMatch(/<(p|h1|ul|ol|li|a|hr)>/);
  });

  test("has a plain-text part from the same source", () => {
    const { text } = renderEmail(source);

    expect(text).toBe(`Hello & welcome

This week: types, a video (https://example.com/v?a=1&b=2) and code.

Watch it: https://example.com/watch

A diagram

---

- one
- two
  1. nested
`);
  });
});

describe("what the source can't do", () => {
  const unsafe = `<script>alert(1)</script>

A <b onclick="x()">tag</b>, [a link](javascript:alert(1)) and ![an image](data:image/png;base64,AA).

::button[Click](javascript:alert(1))
`;

  test("raw HTML is shown as text", () => {
    for (const html of [renderWeb(unsafe), renderEmail(unsafe).html]) {
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(html).toContain("&lt;b onclick=");
      expect(html).not.toMatch(/<(script|b)[ >]/);
    }
  });

  test("a link, an image or a button that isn't http(s) or mailto keeps only its text", () => {
    for (const html of [renderWeb(unsafe), renderEmail(unsafe).html]) {
      expect(html).not.toMatch(/javascript:|data:/);
      expect(html).toContain("a link");
      expect(html).toContain("an image");
      expect(html).toContain("Click");
    }
    expect(renderEmail(unsafe).text).not.toMatch(/javascript:|data:/);
  });
});

test("a line break in the source stays one", () => {
  const source = "Until next week,\nArjan";

  expect(renderWeb(source)).toBe("<p>Until next week,<br>Arjan</p>\n");
  expect(renderEmail(source).text).toBe("Until next week,\nArjan\n");
});
