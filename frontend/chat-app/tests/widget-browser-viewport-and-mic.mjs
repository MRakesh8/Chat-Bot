import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const puppeteer = require(path.resolve(process.cwd(), "../../backend/api-server/node_modules/puppeteer"));

const widgetJsPath = path.resolve(process.cwd(), "public/widget.js");
const widgetJsContent = fs.readFileSync(widgetJsPath, "utf-8");

const VIEWPORTS = [
  { name: "Desktop 1440x900", width: 1440, height: 900, isMobile: false },
  { name: "Desktop 1920x1080", width: 1920, height: 1080, isMobile: false },
  { name: "Desktop 1280x800", width: 1280, height: 800, isMobile: false },
  { name: "Desktop 1024x768", width: 1024, height: 768, isMobile: false },
  { name: "Tablet 768x1024", width: 768, height: 1024, isMobile: true },
  { name: "Mobile 412x915", width: 412, height: 915, isMobile: true },
  { name: "Mobile 390x844", width: 390, height: 844, isMobile: true },
  { name: "Mobile 360x800", width: 360, height: 800, isMobile: true },
  { name: "Mobile 320x640", width: 320, height: 640, isMobile: true },
];

const server = http.createServer((req, res) => {
  if (req.url === "/widget.js") {
    res.writeHead(200, { "Content-Type": "application/javascript" });
    res.end(widgetJsContent);
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Widget Real Browser Test</title></head>
<body style="margin:0;padding:24px;font-family:sans-serif;background:#0f172a;color:#fff;">
  <h1>Portfolio Test Page</h1>
  <p>Testing embedded widget.js across real Chromium viewports.</p>
  <script>
    window.__NOVA_PREVIEW_MODE__ = true;
    window.__novaWidgetConfigs = {
      "tok_browser_test": {
        botName: "NOVA Assistant",
        welcomeMessage: "Hello! Visit https://example.com for more info.",
        themeColor: "#8B5CF6",
        position: "bottom-right",
        displayMode: "floating",
        inputPlaceholder: "Ask a question...",
        onlineStatus: "Online",
        appearance: {
          themeMode: "dark",
          panelWidth: 380,
          panelHeight: 600,
          showMicrophone: true,
          microphoneEnabled: true,
          voiceLanguage: "ta-IN",
          allowVisitorVoiceLanguage: true,
          showFeedback: true,
          respectReducedMotion: true
        }
      }
    };
  </script>
  <script src="/widget.js" data-widget-token="tok_browser_test"></script>
</body>
</html>`);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

let browser;
try {
  browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
  const page = await browser.newPage();

  for (const vp of VIEWPORTS) {
    await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.isMobile });
    await page.goto(baseUrl, { waitUntil: "networkidle0" });

    const metrics = await page.evaluate(() => {
      const root = document.getElementById("aria-ai-widget-root-tok_browser_test");
      if (!root || !root.shadowRoot) return { error: "Missing Shadow DOM" };
      const shadow = root.shadowRoot;
      const panel = shadow.querySelector(".chat-panel");
      const header = shadow.querySelector(".header");
      const messages = shadow.querySelector(".messages");
      const inputArea = shadow.querySelector(".input-area");
      const micBtn = shadow.querySelector("#mic-btn");
      const sendBtn = shadow.querySelector(".send-btn");
      const link = shadow.querySelector("a.nova-rich-link");

      const pRect = panel?.getBoundingClientRect();
      const hRect = header?.getBoundingClientRect();
      const mRect = messages?.getBoundingClientRect();
      const iRect = inputArea?.getBoundingClientRect();
      const micRect = micBtn?.getBoundingClientRect();
      const sendRect = sendBtn?.getBoundingClientRect();

      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        panelOpen: panel?.classList.contains("open"),
        panelRect: pRect ? { left: pRect.left, top: pRect.top, right: pRect.right, bottom: pRect.bottom, width: pRect.width, height: pRect.height } : null,
        headerHeight: hRect?.height || 0,
        messagesHeight: mRect?.height || 0,
        inputAreaHeight: iRect?.height || 0,
        micVisible: Boolean(micRect && micRect.width > 0 && micRect.height > 0),
        sendVisible: Boolean(sendRect && sendRect.width > 0 && sendRect.height > 0),
        linkHref: link?.getAttribute("href") || null,
        linkTarget: link?.getAttribute("target") || null,
      };
    });

    assert.equal(metrics.error, undefined, `${vp.name}: ${metrics.error}`);
    assert.equal(metrics.overflowX, false, `${vp.name}: horizontal overflow (${metrics.scrollWidth} > ${metrics.innerWidth})`);
    assert.equal(metrics.panelOpen, true, `${vp.name}: panel must be open`);
    assert.ok(metrics.panelRect && metrics.panelRect.width > 0 && metrics.panelRect.height > 0, `${vp.name}: panel must have positive dimensions`);
    assert.ok(metrics.panelRect.left >= -1 && metrics.panelRect.top >= -1, `${vp.name}: panel must not clip off top/left`);
    assert.ok(metrics.panelRect.right <= vp.width + 1 && metrics.panelRect.bottom <= vp.height + 1, `${vp.name}: panel must not clip off bottom/right`);
    assert.ok(metrics.headerHeight > 0 && metrics.messagesHeight > 0 && metrics.inputAreaHeight > 0, `${vp.name}: header, messages, and composer must render`);
    assert.equal(metrics.micVisible, true, `${vp.name}: microphone button must be visible`);
    assert.equal(metrics.sendVisible, true, `${vp.name}: send button must be visible`);
    assert.equal(metrics.linkHref, "https://example.com/", `${vp.name}: clickable link href`);
    assert.equal(metrics.linkTarget, "_blank", `${vp.name}: clickable link target`);

    console.log(`✓ ${vp.name}: panel=${Math.round(metrics.panelRect.width)}x${Math.round(metrics.panelRect.height)}, no overflow, header/messages/composer/mic/send verified`);
  }

  console.log("ALL 9 REAL CHROMIUM VIEWPORT TESTS PASSED!");
} finally {
  if (browser) await browser.close();
  server.close();
}
