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
  browser = await puppeteer.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });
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

  // Real Chromium Composer, Microphone Visibility, Live Waveform, Stop/Cancel/Send & Reduced-Motion Tests
  await page.evaluateOnNewDocument(() => {
    window.__chatFetchCount = 0;
    const origFetch = window.fetch;
    window.fetch = async (url, opts) => {
      if (String(url).includes("/chat")) window.__chatFetchCount += 1;
      return origFetch(url, opts);
    };
    window.__startedLangs = [];
    window.__latestRec = null;
    window.SpeechRecognition = class MockChromiumSpeechRecognition {
      constructor() { window.__latestRec = this; }
      start() { window.__startedLangs.push(this.lang); }
      stop() { if (this.onend) this.onend(); }
      abort() { if (this.onend) this.onend(); }
    };
  });

  for (const vp of [
    { name: "Desktop 1440x900", width: 1440, height: 900, isMobile: false },
    { name: "Tablet 768x1024", width: 768, height: 1024, isMobile: true },
    { name: "Mobile 390x844", width: 390, height: 844, isMobile: true },
    { name: "Mobile 320x640", width: 320, height: 640, isMobile: true },
  ]) {
    await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.isMobile });

    await page.goto(baseUrl, { waitUntil: "networkidle0" });

    // 1. Idle state: mic visible, waveform hidden, send visible
    const idleState = await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      const form = s.querySelector("#chat-form");
      const mic = s.querySelector("#mic-btn");
      const send = s.querySelector(".send-btn");
      const bar = s.querySelector("#voice-status-bar");
      return {
        voiceState: form?.getAttribute("data-voice-state"),
        micVisible: mic && mic.getBoundingClientRect().width > 0,
        sendVisible: send && send.getBoundingClientRect().width > 0,
        barDisplay: bar ? getComputedStyle(bar).display : null,
      };
    });
    assert.equal(idleState.voiceState, "idle", `${vp.name}: initial voice state must be idle`);
    assert.equal(idleState.micVisible, true, `${vp.name}: mic must be visible in idle`);
    assert.equal(idleState.sendVisible, true, `${vp.name}: send must be visible in idle`);
    assert.equal(idleState.barDisplay, "none", `${vp.name}: waveform bar must be hidden in idle`);

    // 2. Click mic -> recording starts, mic REMAINS visible, waveform appears, no overlap/overflow
    const clickDebug = await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      s.querySelector("#chat-input").value = "Initial";
      s.querySelector("#mic-btn").click();
      return {
        hasSR: Boolean(window.SpeechRecognition),
        micDisabled: s.querySelector("#mic-btn").disabled,
      };
    });
    try {
      await page.waitForFunction(
        () => {
          const s = document.getElementById("aria-ai-widget-root-tok_browser_test")?.shadowRoot;
          return s?.querySelector("#chat-form")?.getAttribute("data-voice-state") === "listening";
        },
        { polling: 50, timeout: 5000 }
      );
    } catch (e) {
      const dbg = await page.evaluate(() => {
        const s = document.getElementById("aria-ai-widget-root-tok_browser_test")?.shadowRoot;
        return {
          clickDebug: true,
          state: s?.querySelector("#chat-form")?.getAttribute("data-voice-state"),
          statusText: s?.querySelector("#voice-status-text")?.textContent,
          micClass: s?.querySelector("#mic-btn")?.className,
        };
      });
      throw new Error(`${vp.name} failed (${JSON.stringify({ clickDebug, dbg })}): ${e.message}`);
    }

    const recState = await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      const form = s.querySelector("#chat-form");
      const mic = s.querySelector("#mic-btn");
      const send = s.querySelector(".send-btn");
      const stop = s.querySelector("#voice-stop-btn");
      const cancel = s.querySelector("#voice-cancel-btn");
      const wf = s.querySelector("#voice-waveform");
      const bars = s.querySelectorAll(".voice-wave-bar");

      const fRect = form.getBoundingClientRect();
      const mRect = mic.getBoundingClientRect();
      const sRect = send.getBoundingClientRect();
      const stRect = stop.getBoundingClientRect();
      const caRect = cancel.getBoundingClientRect();
      const wfRect = wf.getBoundingClientRect();

      const rectsOverlap = (a, b) => !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);

      return {
        voiceState: form.getAttribute("data-voice-state"),
        micListening: mic.classList.contains("listening"),
        micVisible: mRect.width > 0 && mRect.height > 0,
        sendVisible: sRect.width > 0 && sRect.height > 0,
        wfVisible: wfRect.width > 0 && wfRect.height > 0,
        barCount: bars.length,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        stopInsideForm: stRect.right <= fRect.right + 2 && stRect.left >= fRect.left - 2,
        stopCancelOverlap: rectsOverlap(stRect, caRect),
        micSendOverlap: rectsOverlap(mRect, sRect),
        startedLang: window.__startedLangs[0],
      };
    });

    assert.equal(recState.voiceState, "listening", `${vp.name}: state must be listening`);
    assert.equal(recState.micListening, true, `${vp.name}: mic must have .listening`);
    assert.equal(recState.micVisible, true, `${vp.name}: mic MUST remain visible during recording`);
    assert.equal(recState.sendVisible, true, `${vp.name}: send must remain visible during recording`);
    assert.equal(recState.wfVisible, true, `${vp.name}: waveform must appear during recording`);
    assert.equal(recState.barCount, 16, `${vp.name}: 16 waveform bars expected`);
    assert.equal(recState.overflowX, false, `${vp.name}: no horizontal overflow during recording`);
    assert.equal(recState.stopInsideForm, true, `${vp.name}: stop button must not clip outside composer`);
    assert.equal(recState.stopCancelOverlap, false, `${vp.name}: stop and cancel must not overlap`);
    assert.equal(recState.micSendOverlap, false, `${vp.name}: mic and send must not overlap`);
    assert.equal(recState.startedLang, "ta-IN", `${vp.name}: configured ta-IN language preserved`);

    // 3. Simulate speech -> Stop preserves text and does NOT auto-send
    const afterStop = await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      window.__latestRec.onresult({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: "வணக்கம்" } }],
      });
      s.querySelector("#voice-stop-btn").click();
      const form = s.querySelector("#chat-form");
      const mic = s.querySelector("#mic-btn");
      const bar = s.querySelector("#voice-status-bar");
      return {
        inputVal: s.querySelector("#chat-input").value,
        voiceState: form.getAttribute("data-voice-state"),
        micListening: mic.classList.contains("listening"),
        barDisplay: getComputedStyle(bar).display,
        chatFetchCount: window.__chatFetchCount,
      };
    });

    assert.equal(afterStop.inputVal, "Initial வணக்கம்", `${vp.name}: Stop must preserve transcription`);
    assert.equal(afterStop.voiceState, "idle", `${vp.name}: composer returns to idle after Stop`);
    assert.equal(afterStop.micListening, false, `${vp.name}: mic returns to idle`);
    assert.equal(afterStop.barDisplay, "none", `${vp.name}: waveform hides after Stop`);
    assert.equal(afterStop.chatFetchCount, 0, `${vp.name}: must NOT auto-send after Stop`);

    // 4. Start again -> Cancel restores pre-recording text and hides waveform
    await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      s.querySelector("#mic-btn").click();
    });
    await page.waitForFunction(
      () => {
        const s = document.getElementById("aria-ai-widget-root-tok_browser_test")?.shadowRoot;
        return s?.querySelector("#chat-form")?.getAttribute("data-voice-state") === "listening";
      },
      { polling: 50, timeout: 5000 }
    );
    const afterCancel = await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      window.__latestRec.onresult({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: "discard" } }],
      });
      s.querySelector("#voice-cancel-btn").click();
      return {
        inputVal: s.querySelector("#chat-input").value,
        voiceState: s.querySelector("#chat-form").getAttribute("data-voice-state"),
        barDisplay: getComputedStyle(s.querySelector("#voice-status-bar")).display,
      };
    });
    assert.equal(afterCancel.inputVal, "Initial வணக்கம்", `${vp.name}: Cancel must restore pre-recording input`);
    assert.equal(afterCancel.voiceState, "idle", `${vp.name}: composer returns to idle after Cancel`);
    assert.equal(afterCancel.barDisplay, "none", `${vp.name}: waveform hides after Cancel`);

    // 5. Recognition error restores usable composer
    await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      s.querySelector("#mic-btn").click();
    });
    await page.waitForFunction(
      () => {
        const s = document.getElementById("aria-ai-widget-root-tok_browser_test")?.shadowRoot;
        return s?.querySelector("#chat-form")?.getAttribute("data-voice-state") === "listening";
      },
      { polling: 50, timeout: 5000 }
    );
    const afterErr = await page.evaluate(() => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
      window.__latestRec.onerror({ error: "not-allowed" });
      return {
        voiceState: s.querySelector("#chat-form").getAttribute("data-voice-state"),
        micDisabled: s.querySelector("#mic-btn").disabled,
        inputDisabled: s.querySelector("#chat-input").disabled,
        sendDisabled: s.querySelector(".send-btn").disabled,
      };
    });
    assert.equal(afterErr.voiceState, "error", `${vp.name}: error state shown`);
    assert.equal(afterErr.micDisabled, false, `${vp.name}: mic remains usable after error`);
    assert.equal(afterErr.inputDisabled, false, `${vp.name}: input remains usable after error`);
    assert.equal(afterErr.sendDisabled, false, `${vp.name}: send remains usable after error`);

    console.log(`✓ ${vp.name}: mic visibility, waveform, Stop/Cancel/Send, error recovery & layout verified`);
  }

  // 6. Reduced-motion check in real Chromium
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(baseUrl, { waitUntil: "networkidle0" });
  await page.evaluate(() => {
    const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
    s.querySelector("#mic-btn").click();
  });
  await page.waitForFunction(
    () => {
      const s = document.getElementById("aria-ai-widget-root-tok_browser_test")?.shadowRoot;
      return s?.querySelector("#chat-form")?.getAttribute("data-voice-state") === "listening";
    },
    { polling: 50, timeout: 5000 }
  );
  const rmMode = await page.evaluate(() => {
    const s = document.getElementById("aria-ai-widget-root-tok_browser_test").shadowRoot;
    return s.querySelector("#voice-waveform")?.getAttribute("data-waveform-mode");
  });
  assert.equal(rmMode, "reduced-motion", "Reduced motion must set data-waveform-mode=reduced-motion");
  console.log("✓ Reduced-motion waveform mode verified in Chromium");

  console.log("ALL REAL CHROMIUM VIEWPORT + MICROPHONE + WAVEFORM TESTS PASSED!");
} finally {
  if (browser) await browser.close();
  server.close();
}
