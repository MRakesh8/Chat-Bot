import { createRequire } from "node:module";
import type {} from "jsdom";

let _cachedJSDOM: any = null;
function getJSDOM(): any {
  if (!_cachedJSDOM) {
    const req = createRequire(import.meta.url);
    _cachedJSDOM = req("jsdom").JSDOM;
  }
  return _cachedJSDOM;
}

export interface ExtractedWebsitePage {
  title: string;
  description: string;
  url: string;
  text: string;
  wordCount: number;
  isEmpty: boolean;
}

const NOISE_SELECTORS = [
  "script",
  "style",
  "noscript",
  "svg",
  "iframe",
  "template",
  "canvas",
  "object",
  "embed",
  "[hidden]",
  "[aria-hidden='true']",
  "[id*='cookie' i]",
  "[class*='cookie' i]",
  "[id*='consent' i]",
  "[class*='consent' i]",
  ".gdpr",
  "#gdpr",
  "[role='dialog'][aria-modal='true']",
  ".advertisement",
  "[class*='social-share' i]",
].join(", ");

const CHROME_SELECTORS = [
  "nav",
  "header",
  "footer",
  "aside",
  "[role='navigation']",
  "[role='banner']",
  "[role='contentinfo']",
  "[role='complementary']",
].join(", ");

function cleanInlineText(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function resolveHref(href: string | null, baseUrl?: string): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#") || /^javascript:/i.test(trimmed)) {
    return null;
  }
  if (/^(mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (!baseUrl) return trimmed;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return trimmed;
  }
}

function serializeInline(node: Node, baseUrl?: string): string {
  if (node.nodeType === 3) {
    return node.textContent || "";
  }
  if (node.nodeType !== 1) return "";

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "script" || tag === "style" || tag === "noscript" || tag === "svg") {
    return "";
  }

  const childrenText = Array.from(el.childNodes)
    .map((child) => serializeInline(child, baseUrl))
    .join("");

  if (tag === "a") {
    const label = cleanInlineText(childrenText);
    const href = resolveHref(el.getAttribute("href"), baseUrl);
    if (!label) return "";
    if (href && /^https?:\/\//i.test(href) && !label.includes(href)) {
      return `${label} (${href})`;
    }
    return label;
  }

  return childrenText;
}

function serializeTable(table: Element, baseUrl?: string): string {
  const rows = Array.from(table.querySelectorAll("tr"));
  if (rows.length === 0) return "";

  const formattedRows: string[] = [];
  rows.forEach((row, rowIdx) => {
    const cells = Array.from(row.querySelectorAll("th, td")).map((cell) =>
      cleanInlineText(serializeInline(cell, baseUrl)).replace(/\|/g, "\\|")
    );
    if (cells.every((c) => !c)) return;
    formattedRows.push(`| ${cells.join(" | ")} |`);
    if (rowIdx === 0 && row.querySelectorAll("th").length > 0) {
      formattedRows.push(`| ${cells.map(() => "---").join(" | ")} |`);
    }
  });

  return formattedRows.length > 0 ? `\n${formattedRows.join("\n")}\n` : "";
}

function serializeBlocks(root: Element, baseUrl?: string): string[] {
  const blocks: string[] = [];

  const walk = (el: Element) => {
    const tag = el.tagName.toLowerCase();

    if (/^h[1-6]$/.test(tag)) {
      const level = parseInt(tag[1], 10);
      const text = cleanInlineText(serializeInline(el, baseUrl));
      if (text) blocks.push(`${"#".repeat(level)} ${text}`);
      return;
    }

    if (tag === "table") {
      const tbl = serializeTable(el, baseUrl);
      if (tbl.trim()) blocks.push(tbl.trim());
      return;
    }

    if (tag === "ul" || tag === "ol") {
      const items = Array.from(el.children)
        .filter((c) => c.tagName.toLowerCase() === "li")
        .map((li, idx) => {
          const txt = cleanInlineText(serializeInline(li, baseUrl));
          if (!txt) return "";
          return tag === "ol" ? `${idx + 1}. ${txt}` : `- ${txt}`;
        })
        .filter(Boolean);
      if (items.length > 0) blocks.push(items.join("\n"));
      return;
    }

    if (tag === "details") {
      const summaryEl = el.querySelector("summary");
      const q = summaryEl ? cleanInlineText(serializeInline(summaryEl, baseUrl)) : "";
      const clone = el.cloneNode(true) as Element;
      clone.querySelector("summary")?.remove();
      const a = cleanInlineText(serializeInline(clone, baseUrl));
      if (q && a) {
        blocks.push(`Q: ${q}\nA: ${a}`);
      } else if (a) {
        blocks.push(a);
      }
      return;
    }

    if (tag === "p" || tag === "blockquote" || tag === "pre") {
      const text = tag === "pre"
        ? (el.textContent || "").trim()
        : cleanInlineText(serializeInline(el, baseUrl));
      if (text) blocks.push(text);
      return;
    }

    // Container element: recurse into element children, or capture direct text if leaf-like
    const hasBlockChildren = Array.from(el.children).some((child) =>
      /^(h[1-6]|p|div|section|article|main|ul|ol|table|blockquote|pre|details|figure|form|dl)$/i.test(
        child.tagName
      )
    );

    if (hasBlockChildren) {
      for (const child of Array.from(el.children)) {
        walk(child);
      }
    } else {
      const text = cleanInlineText(serializeInline(el, baseUrl));
      if (text) blocks.push(text);
    }
  };

  walk(root);
  return blocks;
}

/**
 * Extracts clean, structured, readable main content from raw HTML,
 * removing navigation, footers, scripts, styles, and cookie banners while
 * preserving headings, paragraphs, lists, tables, FAQs, and links.
 */
export function extractReadableWebsiteContent(
  html: string,
  pageUrl = ""
): ExtractedWebsitePage {
  if (!html || !html.trim()) {
    return { title: "", description: "", url: pageUrl, text: "", wordCount: 0, isEmpty: true };
  }

  const JSDOM = getJSDOM();
  const dom = new JSDOM(html, { url: pageUrl || "https://example.com" });
  const doc = dom.window.document;

  const title = cleanInlineText(
    doc.querySelector("title")?.textContent ||
      doc.querySelector("h1")?.textContent ||
      ""
  );
  const description = cleanInlineText(
    doc.querySelector('meta[name="description"]')?.getAttribute("content") ||
      doc.querySelector('meta[property="og:description"]')?.getAttribute("content") ||
      ""
  );

  // Extract JSON-LD FAQs / Products / Services before stripping scripts
  const structuredHighlights: string[] = [];
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]')) as Element[]) {
    try {
      const data = JSON.parse(script.textContent || "{}");
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        if (item?.["@type"] === "FAQPage" && Array.isArray(item.mainEntity)) {
          for (const q of item.mainEntity) {
            if (q?.name && q?.acceptedAnswer?.text) {
              structuredHighlights.push(
                `Q: ${cleanInlineText(q.name)}\nA: ${cleanInlineText(String(q.acceptedAnswer.text).replace(/<[^>]+>/g, " "))}`
              );
            }
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }

  // Remove noise elements everywhere
  doc.querySelectorAll(NOISE_SELECTORS).forEach((el: Element) => el.remove());

  // Choose main content container
  const mainCandidates = [
    doc.querySelector("main"),
    doc.querySelector('[role="main"]'),
    doc.querySelector("article"),
    doc.querySelector("#main-content, .main-content, #content, .content"),
  ].filter((el): el is Element => Boolean(el));

  let contentRoot: Element | null = null;
  for (const cand of mainCandidates) {
    const clone = cand.cloneNode(true) as Element;
    clone.querySelectorAll(CHROME_SELECTORS).forEach((el) => el.remove());
    if (cleanInlineText(clone.textContent || "").length >= 120) {
      contentRoot = clone;
      break;
    }
  }

  if (!contentRoot && doc.body) {
    const bodyClone = doc.body.cloneNode(true) as Element;
    bodyClone.querySelectorAll(CHROME_SELECTORS).forEach((el) => el.remove());
    contentRoot = bodyClone;
  }

  const rawBlocks = contentRoot ? serializeBlocks(contentRoot, pageUrl) : [];

  // Deduplicate identical consecutive or repeated boilerplate blocks
  const seenBlocks = new Set<string>();
  const uniqueBlocks: string[] = [];

  if (title) {
    uniqueBlocks.push(`Page Title: ${title}`);
  }
  if (description) {
    uniqueBlocks.push(`Summary: ${description}`);
  }
  if (pageUrl) {
    uniqueBlocks.push(`Source URL: ${pageUrl}`);
  }

  for (const block of rawBlocks) {
    const norm = block.toLowerCase().replace(/\s+/g, " ").trim();
    if (!norm || norm.length < 2) continue;
    if (seenBlocks.has(norm)) continue;
    seenBlocks.add(norm);
    uniqueBlocks.push(block);
  }

  for (const hl of structuredHighlights) {
    const norm = hl.toLowerCase().replace(/\s+/g, " ").trim();
    if (norm && !seenBlocks.has(norm)) {
      seenBlocks.add(norm);
      uniqueBlocks.push(hl);
    }
  }

  const text = uniqueBlocks.join("\n\n").trim();
  const wordCount = text ? text.split(/\s+/).length : 0;

  return {
    title,
    description,
    url: pageUrl,
    text,
    wordCount,
    isEmpty: wordCount < 5,
  };
}

/**
 * Removes short repeated boilerplate blocks (e.g. nav/footer remnants)
 * that appear identically across >= 3 crawled pages.
 */
export function deduplicatePagesBoilerplate<T extends { url: string; text: string }>(
  pages: T[]
): T[] {
  if (pages.length < 3) return pages;

  const blockFrequency = new Map<string, number>();
  for (const page of pages) {
    const seenInPage = new Set<string>();
    for (const block of page.text.split(/\n{2,}/)) {
      const norm = block.toLowerCase().replace(/\s+/g, " ").trim();
      if (norm.length >= 10 && norm.length <= 220 && !seenInPage.has(norm)) {
        seenInPage.add(norm);
        blockFrequency.set(norm, (blockFrequency.get(norm) || 0) + 1);
      }
    }
  }

  const threshold = Math.max(3, Math.ceil(pages.length * 0.6));
  const boilerplateSet = new Set<string>();
  for (const [norm, count] of blockFrequency.entries()) {
    if (count >= threshold && !norm.startsWith("page title:") && !norm.startsWith("source url:")) {
      boilerplateSet.add(norm);
    }
  }

  if (boilerplateSet.size === 0) return pages;

  return pages.map((page, idx) => {
    if (idx === 0) return page; // Keep first occurrence on homepage if needed
    const filteredBlocks = page.text.split(/\n{2,}/).filter((block) => {
      const norm = block.toLowerCase().replace(/\s+/g, " ").trim();
      return !boilerplateSet.has(norm);
    });
    return {
      ...page,
      text: filteredBlocks.join("\n\n").trim(),
    };
  });
}

/**
 * Splits structured text into semantically coherent chunks while preserving
 * heading hierarchy, sentence/table boundaries, and source metadata.
 */
export function chunkStructuredText(
  text: string,
  opts?: {
    chunkSize?: number;
    overlap?: number;
    sourceUrl?: string | null;
    pageTitle?: string | null;
  }
): string[] {
  const chunkSize = opts?.chunkSize ?? 1100;
  const overlap = opts?.overlap ?? 180;
  const sourceUrl = opts?.sourceUrl?.trim() || "";
  const pageTitle = opts?.pageTitle?.trim() || "";

  if (!text || !text.trim()) return [];

  // Parse into sections keyed by heading breadcrumb
  const lines = text.split(/\r?\n/);
  const headingStack: Array<{ level: number; title: string }> = [];
  const sections: Array<{ heading: string; blocks: string[] }> = [];
  let currentHeading = pageTitle || "General";
  let currentBlocks: string[] = [];
  let buffer: string[] = [];

  const flushBuffer = () => {
    const joined = buffer.join("\n").trim();
    if (joined) currentBlocks.push(joined);
    buffer = [];
  };

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushBuffer();
      if (currentBlocks.length > 0) {
        sections.push({ heading: currentHeading, blocks: currentBlocks });
        currentBlocks = [];
      }
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
      currentHeading = headingStack.map((h) => h.title).join(" > ");
    } else if (line.trim() === "") {
      flushBuffer();
    } else {
      buffer.push(line);
    }
  }
  flushBuffer();
  if (currentBlocks.length > 0) {
    sections.push({ heading: currentHeading, blocks: currentBlocks });
  }

  const finalChunks: string[] = [];

  const formatChunk = (heading: string, body: string): string => {
    const metaParts: string[] = [];
    if (pageTitle) metaParts.push(`Page: ${pageTitle}`);
    if (heading && heading !== pageTitle) metaParts.push(`Section: ${heading}`);
    if (sourceUrl) metaParts.push(`URL: ${sourceUrl}`);
    const header = metaParts.length > 0 ? `[${metaParts.join(" | ")}]\n` : "";
    return `${header}${body.trim()}`;
  };

  for (const section of sections) {
    let current = "";
    for (const block of section.blocks) {
      if (current.length > 0 && current.length + block.length + 2 > chunkSize) {
        finalChunks.push(formatChunk(section.heading, current));
        // Carry tail overlap from previous block/sentences
        const tail = current.slice(-overlap);
        const sentenceStart = tail.search(/(?<=[.!?]\s+)/);
        const cleanOverlap = sentenceStart > 0 ? tail.slice(sentenceStart).trim() : "";
        current = cleanOverlap ? `${cleanOverlap}\n\n${block}` : block;
      } else if (block.length > chunkSize) {
        if (current) {
          finalChunks.push(formatChunk(section.heading, current));
          current = "";
        }
        // Split oversized block on sentence boundaries (keep table rows intact)
        const units = block.startsWith("|")
          ? block.split("\n")
          : block.split(/(?<=[.!?])\s+/);
        let sub = "";
        for (const unit of units) {
          const sep = block.startsWith("|") ? "\n" : " ";
          if (sub.length > 0 && sub.length + unit.length + 1 > chunkSize) {
            finalChunks.push(formatChunk(section.heading, sub));
            sub = unit;
          } else {
            sub = sub ? `${sub}${sep}${unit}` : unit;
          }
        }
        if (sub.trim()) current = sub;
      } else {
        current = current ? `${current}\n\n${block}` : block;
      }
    }
    if (current.trim()) {
      finalChunks.push(formatChunk(section.heading, current));
    }
  }

  return finalChunks;
}
