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

/**
 * A small HTML to Markdown converter for GameMaker manual articles. It only
 * handles the plain, semantic HTML that the manual (RoboHelp) produces.
 */

interface ElementNode {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

interface TextNode {
  tag: "#text";
  text: string;
}

type HtmlNode = ElementNode | TextNode;

const VOID_TAGS = new Set(["br", "img", "hr", "meta", "link", "input"]);
const SKIPPED_CLASSES =
  /(^|\s)(topic-header|topic-header-shadow|footer|rh-hide)(\s|$)/;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    try {
      if (/^#x/i.test(body)) {
        return String.fromCodePoint(parseInt(body.slice(2), 16));
      }
      if (body.startsWith("#")) {
        return String.fromCodePoint(parseInt(body.slice(1), 10));
      }
    } catch {
      return whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  for (const m of raw.matchAll(pattern)) {
    const name = m[1];
    if (name) {
      attrs[name.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
    }
  }
  return attrs;
}

function parseHtml(html: string): ElementNode {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
  const bodyStart = cleaned.search(/<body[\s>]/i);
  const source = bodyStart >= 0 ? cleaned.slice(bodyStart) : cleaned;

  const root: ElementNode = { tag: "#root", attrs: {}, children: [] };
  const stack: ElementNode[] = [root];
  const current = () => stack[stack.length - 1] ?? root;

  const tokens = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*?)(\/?)>|([^<]+|<)/g;
  for (const m of source.matchAll(tokens)) {
    if (m[5] !== undefined) {
      current().children.push({ tag: "#text", text: decodeEntities(m[5]) });
      continue;
    }
    const tag = (m[2] ?? "").toLowerCase();
    if (m[1] === "/") {
      // Close up to the nearest matching open element, ignoring stray closers
      const index = stack.map((n) => n.tag).lastIndexOf(tag);
      if (index > 0) {
        stack.length = index;
      }
      continue;
    }
    const node: ElementNode = {
      tag,
      attrs: parseAttrs(m[3] ?? ""),
      children: [],
    };
    current().children.push(node);
    if (!VOID_TAGS.has(tag) && m[4] !== "/") {
      stack.push(node);
    }
  }
  return root;
}

export interface ConvertOptions {
  /** Rewrites a link target found in the article, e.g. to an absolute URL. */
  resolveHref: (href: string) => string;
}

function hasClass(el: ElementNode, name: string): boolean {
  return (el.attrs["class"] ?? "").split(/\s+/).includes(name);
}

function isSkipped(el: ElementNode): boolean {
  return (
    el.tag === "head" ||
    el.tag === "title" ||
    SKIPPED_CLASSES.test(el.attrs["class"] ?? "")
  );
}

function collapse(s: string): string {
  return s.replace(/\s+/g, " ");
}

/** Wraps text in a Markdown marker, keeping any outer spaces outside it. */
function wrap(open: string, close: string, text: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!m?.[2]) {
    return text;
  }
  return `${m[1] ?? ""}${open}${m[2]}${close}${m[3] ?? ""}`;
}

/**
 * The text content of a node. Line breaks come from `<br>`. Unless
 * `preserveWhitespace` is set (for `<pre>`), whitespace in the HTML source is
 * collapsed, because browsers don't display it either.
 */
function plainText(node: HtmlNode, preserveWhitespace = false): string {
  if (node.tag === "#text") {
    const text = (node as TextNode).text;
    return preserveWhitespace ? text : collapse(text);
  }
  const el = node as ElementNode;
  if (el.tag === "br") {
    return "\n";
  }
  return el.children.map((c) => plainText(c, preserveWhitespace)).join("");
}

function fence(code: string): string {
  return `\`\`\`\n${code}\n\`\`\``;
}

class Converter {
  constructor(private readonly options: ConvertOptions) {}

  private inline(nodes: HtmlNode[]): string {
    return nodes.map((n) => this.inlineNode(n)).join("");
  }

  private inlineNode(node: HtmlNode): string {
    if (node.tag === "#text") {
      return collapse((node as TextNode).text);
    }
    const el = node as ElementNode;
    if (isSkipped(el)) {
      return "";
    }
    const inner = () => this.inline(el.children);
    switch (el.tag) {
      case "br":
        return " ";
      case "img":
        return "";
      case "i":
      case "em":
        return wrap("*", "*", inner());
      case "b":
      case "strong":
        return wrap("**", "**", inner());
      case "code":
      case "tt":
        return wrap("`", "`", collapse(plainText(el)));
      case "a":
        return this.link(el);
      case "span": {
        // The manual marks inline code with classes like "inline2" or "inline3_func"
        const isCode = (el.attrs["class"] ?? "")
          .split(/\s+/)
          .some((c) => /^inline\d*(_\w+)?$/.test(c));
        const text = inner();
        return isCode && !text.includes("[") ? wrap("`", "`", text) : text;
      }
      default:
        return inner();
    }
  }

  private link(el: ElementNode): string {
    const text = this.inline(el.children);
    const href = el.attrs["href"];
    if (!href || href.startsWith("#") || /^javascript:/i.test(href)) {
      return text;
    }
    return wrap("[", `](${this.options.resolveHref(href)})`, text);
  }

  blocks(nodes: HtmlNode[]): string[] {
    const out: string[] = [];
    let run: HtmlNode[] = [];

    const flush = () => {
      const text = this.inline(run).trim();
      if (text) {
        out.push(text);
      }
      run = [];
    };

    for (const node of nodes) {
      if (node.tag === "#text") {
        run.push(node);
        continue;
      }
      const el = node as ElementNode;
      if (isSkipped(el)) {
        continue;
      }
      const block = this.block(el);
      if (block === undefined) {
        run.push(el);
      } else {
        flush();
        out.push(...block);
      }
    }
    flush();
    return out;
  }

  /** Markdown blocks for a block-level element, or undefined if it is inline. */
  private block(el: ElementNode): string[] | undefined {
    const heading = /^h([1-6])$/.exec(el.tag);
    if (heading) {
      const text = this.inline(el.children).trim();
      return text ? [`${"#".repeat(Number(heading[1]))} ${text}`] : [];
    }
    switch (el.tag) {
      case "p":
        return this.paragraph(el);
      case "pre":
        return [fence(plainText(el, true).trim())];
      case "ul":
      case "ol":
        return [this.list(el)];
      case "table":
        return this.table(el);
      case "hr":
        return ["---"];
      case "blockquote":
        return this.blocks(el.children).map((b) =>
          b
            .split("\n")
            .map((l) => `> ${l}`)
            .join("\n"),
        );
      case "div":
      case "section":
      case "article":
      case "body":
      case "main":
      case "dl":
      case "dd":
      case "dt":
        return this.blocks(el.children);
      default:
        return undefined;
    }
  }

  private paragraph(el: ElementNode): string[] {
    if (hasClass(el, "code")) {
      const code = plainText(el)
        .split("\n")
        .map((l) => l.trim())
        .join("\n")
        .trim();
      return code ? [fence(code)] : [];
    }
    const text = this.inline(el.children).trim();
    if (!text) {
      return [];
    }
    return [hasClass(el, "note") ? `> ${text}` : text];
  }

  private list(el: ElementNode): string {
    const ordered = el.tag === "ol";
    const items = el.children.filter((c): c is ElementNode => c.tag === "li");
    return items
      .map((li, i) => {
        const marker = ordered ? `${String(i + 1)}.` : "-";
        const lines = this.blocks(li.children).join("\n").split("\n");
        const indent = " ".repeat(marker.length + 1);
        return lines
          .map((l, n) => (n === 0 ? `${marker} ${l}` : l ? indent + l : l))
          .join("\n");
      })
      .join("\n");
  }

  private table(el: ElementNode): string[] {
    const rows: ElementNode[] = [];
    const collect = (nodes: HtmlNode[]) => {
      for (const n of nodes) {
        if (n.tag === "tr") {
          rows.push(n);
        } else if (n.tag !== "#text") {
          collect((n as ElementNode).children);
        }
      }
    };
    collect(el.children);

    const cellsOf = (tr: ElementNode) =>
      tr.children
        .filter((c): c is ElementNode => c.tag === "td" || c.tag === "th")
        .map((c) => this.blocks(c.children).join(" ").replace(/\|/g, "\\|"));

    const table = rows.map(cellsOf).filter((r) => r.length > 0);
    const [header, ...body] = table;
    if (!header) {
      return [];
    }
    const width = Math.max(...table.map((r) => r.length));
    const line = (cells: string[]) =>
      `| ${[...cells, ...Array<string>(width - cells.length).fill("")].join(" | ")} |`;
    return [
      [
        line(header),
        line(Array<string>(width).fill("---")),
        ...body.map(line),
      ].join("\n"),
    ];
  }
}

// Control characters other than tab, newline and carriage return, which would
// otherwise be interpreted by the terminal (e.g. escape sequences from &#27;)
const CONTROL_CHARACTERS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

/**
 * Removes control characters other than tab, newline and carriage return, so
 * text from the website can't send escape sequences to the terminal.
 */
export function stripControlCharacters(text: string): string {
  return text.replace(CONTROL_CHARACTERS, "");
}

/** Converts a manual article's HTML to Markdown. Returns "" if there is no content. */
export function htmlToMarkdown(html: string, options: ConvertOptions): string {
  const root = parseHtml(html);
  return stripControlCharacters(
    new Converter(options).blocks(root.children).join("\n\n"),
  ).trim();
}
