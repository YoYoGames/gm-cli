/**
 * Copyright 2026, Opera Norway AS
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at:
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { describe, expect, it } from "vitest";
import { htmlToMarkdown } from "./html-to-markdown";

const BASE = "https://manual.gamemaker.io/lts/en/a/b/page.htm";
const convert = (html: string) =>
  htmlToMarkdown(html, { resolveHref: (h) => new URL(h, BASE).href });

// Trimmed from the real array_pop article
const ARRAY_POP = `<html><head><title>array_pop</title><script>var x = "<p>no</p>";</script></head>
<body>
  <div class="topic-header rh-hide" id="rh-topic-header">
    <div class="title"><span>array_pop</span></div>
    <a href="#" onclick="rh._.goToFullLayout()">Click here to see this page in full context</a>
  </div>
  <h1><span data-field="title">array_pop</span></h1>
  <p>This function will remove the last element, and return its value. If the array is empty, <span class="inline2">undefined</span> is returned.</p>
  <p>It works like <span class="inline3_func"><a href="array_shift.htm">array_shift</a></span>, but removes the <i>last </i>element.</p>
  <p class="note"><span class="note">NOTE</span> To only read the last element, use <a href="array_last.htm">array_last</a>.</p>
  <p> </p>
  <h4>Syntax:</h4>
  <p class="code"><span data-field="title">array_pop</span>(array)</p>
  <table><tbody>
    <tr><th>Argument</th><th>Type</th><th>Description</th></tr>
    <tr><td>array</td><td><a href="../../GML_Overview/Arrays.htm">Array</a></td><td>The array to use.</td></tr>
  </tbody></table>
  <h4>Example:</h4>
  <p class="code">var _last = array_pop(scores);<br/>
    draw_text(32, 32, &quot;Last = &quot; + string(_last));</p>
  <div class="footer"><div>Back: <a href="Array_Functions.htm">Array Functions</a></div><h5>© Copyright</h5></div>
  <script>window.__x = 1;</script>
</body></html>`;

describe("htmlToMarkdown", () => {
  const md = convert(ARRAY_POP);

  it("keeps the title as a heading and drops page chrome", () => {
    expect(md.startsWith("# array_pop\n")).toBe(true);
    expect(md).not.toContain("full context");
    expect(md).not.toContain("Copyright");
    expect(md).not.toContain("Back:");
    expect(md).not.toContain("window.__x");
    expect(md).not.toContain("no</p>");
  });

  it("formats inline code, emphasis and links", () => {
    expect(md).toContain("`undefined` is returned");
    expect(md).toContain(
      "[array_shift](https://manual.gamemaker.io/lts/en/a/b/array_shift.htm)",
    );
    expect(md).toContain("*last*");
  });

  it("renders notes as block quotes", () => {
    expect(md).toContain(
      "> NOTE To only read the last element, use [array_last](https://manual.gamemaker.io/lts/en/a/b/array_last.htm).",
    );
  });

  it("renders code paragraphs as fenced blocks, keeping line breaks", () => {
    expect(md).toContain("```\narray_pop(array)\n```");
    expect(md).toContain(
      '```\nvar _last = array_pop(scores);\ndraw_text(32, 32, "Last = " + string(_last));\n```',
    );
  });

  it("renders tables as Markdown tables with resolved links", () => {
    expect(md).toContain("| Argument | Type | Description |");
    expect(md).toContain("| --- | --- | --- |");
    expect(md).toContain(
      "| array | [Array](https://manual.gamemaker.io/lts/en/GML_Overview/Arrays.htm) | The array to use. |",
    );
  });

  it("renders sub-headings", () => {
    expect(md).toContain("#### Syntax:");
    expect(md).toContain("#### Example:");
  });

  it("skips empty paragraphs", () => {
    expect(md).not.toMatch(/\n\n\n/);
  });

  it("renders lists", () => {
    expect(
      convert("<body><ul><li>one</li><li>two <b>bold</b></li></ul></body>"),
    ).toBe("- one\n- two **bold**");
    expect(convert("<body><ol><li>a</li><li>b</li></ol></body>")).toBe(
      "1. a\n2. b",
    );
  });

  it("decodes entities, including numeric ones", () => {
    expect(
      convert("<body><p>a &amp; b &lt;c&gt; &#65; &#x42;</p></body>"),
    ).toBe("a & b <c> A B");
  });

  it("ignores in-page and javascript links", () => {
    expect(
      convert(
        '<body><p><a href="#top">top</a> <a href="javascript:x()">js</a></p></body>',
      ),
    ).toBe("top js");
  });

  it("returns an empty string when there is no content", () => {
    expect(convert("<html><body></body></html>")).toBe("");
    expect(convert("")).toBe("");
  });

  it("removes control characters, such as terminal escape sequences", () => {
    expect(convert("<body><p>a&#27;[31mb&#0;c&#127;d&#x9b;e</p></body>")).toBe(
      "a[31mbcde",
    );
  });

  it("keeps tabs and newlines in code", () => {
    expect(convert("<body><pre>a\n\tb</pre></body>")).toBe("```\na\n\tb\n```");
  });

  it("survives malformed markup", () => {
    expect(() =>
      convert("<body><p>unclosed <b>bold<div>x</p></i></body>"),
    ).not.toThrow();
  });
});
