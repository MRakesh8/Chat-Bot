import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";

const widgetSource = fs.readFileSync(
  path.resolve(process.cwd(), "public/widget.js"),
  "utf8"
);

let formatMessageText;
let doc;

before(() => {
  const dom = new JSDOM(
    `<!DOCTYPE html><html><body><script data-widget-token="tok_link_test" data-api-url="https://api.example.com"></script></body></html>`,
    { url: "https://customer-site.test/", runScripts: "dangerously" }
  );
  const win = dom.window;
  doc = win.document;

  win.fetch = async () => ({
    ok: true,
    json: async () => ({
      botName: "NOVA",
      welcomeMessage: "Hello! Visit https://example.com",
      themeColor: "#8B5CF6",
      position: "bottom-right",
      displayMode: "floating",
    }),
  });

  // Ensure currentScript is set while evaluating widget.js
  Object.defineProperty(doc, "currentScript", {
    value: doc.querySelector("script[data-widget-token]"),
    configurable: true,
  });

  win.eval(widgetSource);
  formatMessageText = win.__novaFormatMessageText;
  assert.strictEqual(typeof formatMessageText, "function", "__novaFormatMessageText must be exposed");
});

function parseHtml(html) {
  const container = doc.createElement("div");
  container.innerHTML = html;
  return container;
}

describe("Widget Universal Clickable Links & Social Icons", () => {
  it("1. Instagram URL becomes a clickable Instagram link with icon & attributes", () => {
    const root = parseHtml(formatMessageText("Follow us at https://instagram.com/novabusinessai"));
    const a = root.querySelector("a");
    assert.ok(a);
    assert.strictEqual(a.getAttribute("href"), "https://instagram.com/novabusinessai");
    assert.strictEqual(a.getAttribute("target"), "_blank");
    assert.strictEqual(a.getAttribute("rel"), "noopener noreferrer");
    assert.ok(a.textContent.includes("Instagram Profile"));
    assert.ok(a.querySelector("svg"));
  });

  it("2. Facebook URL becomes a clickable Facebook link", () => {
    const root = parseHtml(formatMessageText("https://www.facebook.com/novabiz"));
    const a = root.querySelector("a");
    assert.ok(a);
    assert.strictEqual(a.getAttribute("href"), "https://www.facebook.com/novabiz");
    assert.ok(a.textContent.includes("Facebook Page"));
    assert.ok(a.querySelector("svg"));
  });

  it("3. YouTube URL becomes a clickable YouTube link", () => {
    const ch = parseHtml(formatMessageText("https://youtube.com/@novachannel")).querySelector("a");
    assert.ok(ch);
    assert.ok(ch.textContent.includes("YouTube Channel"));
    const vid = parseHtml(formatMessageText("https://youtu.be/dQw4w9WgXcQ")).querySelector("a");
    assert.ok(vid);
    assert.ok(vid.textContent.includes("YouTube Video"));
  });

  it("4. LinkedIn, GitHub, X/Twitter, WhatsApp, Telegram, TikTok are detected", () => {
    const cases = [
      ["https://linkedin.com/in/rakesh", "LinkedIn Profile"],
      ["https://github.com/MRakesh8/Chat-Bot", "GitHub Repository"],
      ["https://x.com/nova_ai", "X (Twitter) Profile"],
      ["https://wa.me/15550199", "WhatsApp Chat"],
      ["https://t.me/nova_support", "Telegram"],
      ["https://www.tiktok.com/@nova", "TikTok Profile"],
    ];
    for (const [url, expectedLabel] of cases) {
      const a = parseHtml(formatMessageText(url)).querySelector("a");
      assert.ok(a, `Missing anchor for ${url}`);
      assert.strictEqual(a.getAttribute("href"), url);
      assert.ok(a.textContent.includes(expectedLabel), `Expected "${expectedLabel}" for ${url}, got "${a.textContent}"`);
      assert.ok(a.querySelector("svg"));
    }
  });

  it("5. Unknown valid URLs use a globe icon and readable domain label", () => {
    const a = parseHtml(formatMessageText("Visit https://www.acme-consulting.io/pricing for details.")).querySelector("a");
    assert.ok(a);
    assert.strictEqual(a.getAttribute("href"), "https://www.acme-consulting.io/pricing");
    assert.ok(a.textContent.includes("acme-consulting.io"));
    assert.ok(a.querySelector("svg"));
  });

  it("6. Email becomes a mailto link", () => {
    const a = parseHtml(formatMessageText("Email us at support@acme.test today.")).querySelector("a");
    assert.ok(a);
    assert.strictEqual(a.getAttribute("href"), "mailto:support@acme.test");
    assert.ok(a.textContent.includes("support@acme.test"));
    assert.strictEqual(a.getAttribute("target"), null);
  });

  it("7. Phone becomes a tel link", () => {
    const a = parseHtml(formatMessageText("Call us at +1 (555) 234-5678 anytime.")).querySelector("a");
    assert.ok(a);
    assert.ok(a.getAttribute("href").startsWith("tel:+1555"));
    assert.ok(a.textContent.includes("+1 (555) 234-5678"));
  });

  it("8 & 9. Multiple links embedded in normal sentences without duplicates or nested anchors", () => {
    const html = formatMessageText(
      "Reach us on https://instagram.com/nova or https://github.com/nova, or email hi@nova.ai!"
    );
    const root = parseHtml(html);
    const links = root.querySelectorAll("a");
    assert.strictEqual(links.length, 3);
    assert.strictEqual(root.querySelectorAll("a a").length, 0);
  });

  it("10. Markdown links render with custom label and safe target", () => {
    const a = parseHtml(formatMessageText("Check out [Our Docs](https://docs.example.com/guide?v=1&lang=en).")).querySelector("a");
    assert.ok(a);
    assert.strictEqual(a.getAttribute("href"), "https://docs.example.com/guide?v=1&lang=en");
    assert.ok(a.textContent.includes("Our Docs"));
  });

  it("11. Streaming responses hold back trailing incomplete URLs until complete", () => {
    const partial = parseHtml(formatMessageText("Follow us: https://instagr", false));
    assert.strictEqual(partial.querySelectorAll("a").length, 0, "Partial trailing URL must not create broken anchor during streaming");
    assert.ok(partial.textContent.includes("https://instagr"));

    const completed = parseHtml(formatMessageText("Follow us: https://instagram.com/nova", true));
    assert.strictEqual(completed.querySelectorAll("a").length, 1);
    assert.strictEqual(completed.querySelector("a").getAttribute("href"), "https://instagram.com/nova");
  });

  it("12 & 13. Malformed, javascript:, and data: URLs are rejected", () => {
    const jsMd = parseHtml(formatMessageText("[Click me](javascript:alert(1))"));
    assert.strictEqual(jsMd.querySelectorAll("a").length, 0);

    const dataMd = parseHtml(formatMessageText("[Click me](data:text/html,<script>alert(1)</script>)"));
    assert.strictEqual(dataMd.querySelectorAll("a").length, 0);

    const badHost = parseHtml(formatMessageText("http://notahost"));
    assert.strictEqual(badHost.querySelectorAll("a").length, 0);
  });

  it("14. XSS, HTML injection, and hostname spoofing attempts are neutralized", () => {
    const xss = parseHtml(formatMessageText('<img src=x onerror="alert(1)"> https://evil.com/?next=https://instagram.com/fake'));
    assert.strictEqual(xss.querySelectorAll("img").length, 0);
    const a = xss.querySelector("a");
    assert.ok(a);
    // Must detect evil.com (Website), NOT Instagram!
    assert.ok(a.textContent.includes("evil.com"));
    assert.ok(!a.textContent.includes("Instagram"));
  });

  it("15 & 16. Redacted contact placeholders remain non-clickable", () => {
    const root = parseHtml(
      formatMessageText("Contact: [whatsapp withheld per privacy policy] and [email withheld per privacy policy]")
    );
    assert.strictEqual(root.querySelectorAll("a").length, 0);
    assert.ok(root.textContent.includes("[whatsapp withheld per privacy policy]"));
  });

  it("17. Existing markdown bold, bullets, and line breaks still render cleanly", () => {
    const html = formatMessageText("**Services:**\n* AI Bots\n* Consulting");
    const root = parseHtml(html);
    assert.ok(root.querySelector("strong"));
    assert.strictEqual(root.querySelector("strong").textContent, "Services:");
    assert.ok(html.includes("&bull; AI Bots"));
    assert.ok(html.includes("<br>"));
  });
});
