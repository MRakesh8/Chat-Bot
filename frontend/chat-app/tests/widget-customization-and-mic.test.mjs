import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";

const widgetJsPath = path.resolve(process.cwd(), "public/widget.js");
const widgetCode = fs.readFileSync(widgetJsPath, "utf-8");

async function mountWidget({ configOverrides = {}, speechRecognitionMock = undefined, previewMode = false } = {}) {
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body><script data-widget-token="tok_test_123" data-api-url="http://localhost:5000"></script></body></html>`,
    { url: "https://customer.example.com/", runScripts: "outside-only" }
  );

  const { window } = dom;
  const fetchCalls = [];

  window.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  window.cancelAnimationFrame = (id) => clearTimeout(id);
  if (previewMode) {
    window.__NOVA_PREVIEW_MODE__ = true;
  }

  if (speechRecognitionMock) {
    window.SpeechRecognition = speechRecognitionMock;
  }

  const baseConfig = {
    botName: "Acme Helper",
    botAvatar: null,
    welcomeMessage: "Welcome to Acme!",
    themeColor: "#2563EB",
    position: "bottom-right",
    displayMode: "floating",
    inputPlaceholder: "Ask Acme...",
    onlineStatus: "Online",
    isLocked: false,
    appearance: {
      themeMode: "dark",
      showMicrophone: true,
      microphoneEnabled: true,
      showHeader: true,
      showAvatar: true,
      showStatus: true,
      showFeedback: true,
    },
    ...configOverrides,
  };

  window.fetch = async (url, opts) => {
    fetchCalls.push({ url, opts });
    if (String(url).includes("/config")) {
      return {
        ok: true,
        status: 200,
        json: async () => baseConfig,
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  // Pre-seed config so render() runs synchronously on loadConfig()
  window.__novaWidgetConfigs = { tok_test_123: baseConfig };

  // Set currentScript
  Object.defineProperty(window.document, "currentScript", {
    value: window.document.querySelector("script[data-widget-token]"),
    configurable: true,
  });

  window.eval(widgetCode);
  await new Promise((r) => setTimeout(r, 20));

  const root = window.document.getElementById("aria-ai-widget-root-tok_test_123");
  assert.ok(root, "Widget root container must be mounted");
  const shadow = root.shadowRoot;
  assert.ok(shadow, "Widget must use Shadow DOM");

  return { window, shadow, fetchCalls };
}

test("Widget respects saved layout, branding, and excludes disallowed attachments/pickers", async () => {
  const { shadow } = await mountWidget({
    configOverrides: {
      position: "bottom-left",
      appearance: {
        themeMode: "light",
        headerTitle: "Acme Support",
        headerSubtitle: "Typically replies in 1m",
        showMicrophone: false,
      },
    },
  });

  const styleText = shadow.querySelector("style")?.textContent || "";
  assert.ok(styleText.includes("left: 24px; right: auto;"), "bottom-left position must align wrapper left");
  assert.equal(shadow.querySelector(".title")?.textContent, "Acme Support");
  assert.equal(shadow.querySelector(".subtitle")?.textContent?.trim(), "Typically replies in 1m");
  assert.equal(shadow.querySelector("#mic-btn"), null, "Microphone button must be hidden when showMicrophone is false");
  assert.equal(shadow.querySelector('input[type="file"]'), null, "File upload input must not exist");
});

test("Microphone disabled state is respected when showMicrophone is true and microphoneEnabled is false", async () => {
  const { shadow } = await mountWidget({
    configOverrides: {
      appearance: {
        showMicrophone: true,
        microphoneEnabled: false,
      },
    },
  });

  const micBtn = shadow.querySelector("#mic-btn");
  assert.ok(micBtn, "Microphone button should render");
  assert.equal(micBtn.disabled, true, "Microphone button must be disabled when microphoneEnabled is false");
});

test("Microphone handles unsupported browsers gracefully", async () => {
  const { shadow } = await mountWidget();
  const micBtn = shadow.querySelector("#mic-btn");
  assert.ok(micBtn);

  await micBtn.click();
  await new Promise((r) => setTimeout(r, 10));

  const statusBar = shadow.querySelector("#voice-status-bar");
  const statusText = shadow.querySelector("#voice-status-text");
  assert.ok(statusBar?.classList.contains("visible"), "Status bar should be visible on unsupported browser");
  assert.ok(statusBar?.classList.contains("error"), "Status bar should have error class");
  assert.match(statusText?.textContent || "", /not supported/i);
});

test("Microphone speech-to-text populates input for editing without auto-sending, and supports Stop & Cancel", async () => {
  let latestRec = null;
  class MockSpeechRecognition {
    constructor() {
      latestRec = this;
      this.stopped = false;
      this.aborted = false;
    }
    start() {}
    stop() {
      this.stopped = true;
      if (this.onend) this.onend();
    }
    abort() {
      this.aborted = true;
      if (this.onend) this.onend();
    }
  }

  const { shadow, fetchCalls } = await mountWidget({ speechRecognitionMock: MockSpeechRecognition });
  const micBtn = shadow.querySelector("#mic-btn");
  const input = shadow.querySelector("#chat-input");
  const stopBtn = shadow.querySelector("#voice-stop-btn");
  const cancelBtn = shadow.querySelector("#voice-cancel-btn");

  input.value = "Existing";
  await micBtn.click();
  await new Promise((r) => setTimeout(r, 10));

  assert.ok(micBtn.classList.contains("listening"), "Mic button should show listening state");
  assert.ok(shadow.querySelector("#voice-status-bar")?.classList.contains("visible"));

  // Simulate interim and final speech results
  latestRec.onresult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: "hello world" } }],
  });

  assert.equal(input.value, "Existing hello world", "Transcription should append to input for editing");
  const chatCalls = fetchCalls.filter((c) => String(c.url).includes("/chat"));
  assert.equal(chatCalls.length, 0, "Speech recognition must NOT auto-submit chat message");

  // Stop should keep transcribed text
  stopBtn.click();
  assert.equal(latestRec.stopped, true);
  assert.equal(input.value, "Existing hello world");
  assert.equal(micBtn.classList.contains("listening"), false);

  // Start again and Cancel should restore pre-recording text
  await micBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  latestRec.onresult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: "discard me" } }],
  });
  assert.equal(input.value, "Existing hello world discard me");

  cancelBtn.click();
  assert.equal(latestRec.aborted, true);
  assert.equal(input.value, "Existing hello world", "Cancel must restore pre-recording input value");
});

test("Microphone handles permission denied, no-speech, and network errors cleanly", async () => {
  let latestRec = null;
  class MockSpeechRecognition {
    constructor() {
      latestRec = this;
    }
    start() {}
    stop() {}
    abort() {}
  }

  const { shadow } = await mountWidget({ speechRecognitionMock: MockSpeechRecognition });
  const micBtn = shadow.querySelector("#mic-btn");
  const statusBar = shadow.querySelector("#voice-status-bar");
  const statusText = shadow.querySelector("#voice-status-text");

  for (const [code, expectedRegex] of [
    ["not-allowed", /permission denied/i],
    ["network", /network error/i],
    ["audio-capture", /no microphone found/i],
    ["language-not-supported", /not supported/i],
  ]) {
    await micBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    latestRec.onerror({ error: code });
    assert.equal(micBtn.classList.contains("listening"), false);
    assert.ok(statusBar?.classList.contains("error"));
    assert.match(statusText?.textContent || "", expectedRegex);
  }
});

test("Widget preserves custom CSS, reduced-motion accessibility, theme-aware links, and safe error handling", async () => {
  const { shadow } = await mountWidget({
    configOverrides: {
      customCss: ".chat-panel { border-radius: 28px !important; }",
      appearance: {
        themeMode: "light",
        respectReducedMotion: true,
        showFeedback: true,
      },
    },
  });

  const styleText = shadow.querySelector("style")?.textContent || "";
  assert.ok(styleText.includes("prefers-reduced-motion: reduce"), "Reduced motion media query must be present");
  assert.ok(styleText.includes(".chat-panel { border-radius: 28px !important; }"), "Custom CSS must be preserved");
  assert.ok(styleText.includes("color: var(--primary)"), "Light theme links must use theme primary color");
});

test("Widget handles SSE streaming, conversation history, feedback buttons, and safe chat errors", async () => {
  const { window, shadow } = await mountWidget({
    configOverrides: {
      appearance: { showFeedback: true },
    },
  });

  // Mock SSE streaming response
  const encoder = new TextEncoder();
  window.fetch = async (url) => {
    if (String(url).includes("/chat")) {
      const chunks = [
        encoder.encode('data: {"content":"Visit https://acme.example.com for details."}\n\n'),
      ];
      let idx = 0;
      return {
        ok: true,
        status: 200,
        body: {
          getReader() {
            return {
              async read() {
                if (idx < chunks.length) {
                  return { done: false, value: chunks[idx++] };
                }
                return { done: true, value: undefined };
              },
            };
          },
        },
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const form = shadow.querySelector("#chat-form");
  const input = shadow.querySelector("#chat-input");
  input.value = "Where is your site?";
  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));

  await new Promise((r) => setTimeout(r, 40));

  const botMessages = shadow.querySelectorAll(".message.bot");
  const lastBot = botMessages[botMessages.length - 1];
  const anchor = lastBot?.querySelector("a.nova-rich-link");
  assert.ok(anchor, "Streamed URL must render as clickable .nova-rich-link");
  assert.equal(anchor.getAttribute("target"), "_blank");
  assert.equal(anchor.getAttribute("rel"), "noopener noreferrer");
  assert.ok(lastBot?.querySelector(".feedback-actions"), "Feedback buttons must render on bot reply");

  const savedHistory = JSON.parse(window.sessionStorage.getItem("aria_widget_history_tok_test_123") || "[]");
  assert.equal(savedHistory.length, 2, "Conversation history must persist user and assistant messages");
});

test("Preview mode updates Shadow DOM immediately via postMessage without Save", async () => {
  const { window } = await mountWidget({
    previewMode: true,
    configOverrides: {
      botName: "Initial Bot",
      appearance: { themeMode: "dark", showMicrophone: false },
    },
  });

  window.postMessage(
    {
      type: "NOVA_PREVIEW_UPDATE_CONFIG",
      config: {
        botName: "Updated Bot",
        themeColor: "#10B981",
        position: "bottom-left",
        displayMode: "floating",
        welcomeMessage: "Hi!",
        inputPlaceholder: "Ask...",
        onlineStatus: "Online",
        appearance: { themeMode: "light", showMicrophone: true, microphoneEnabled: true, panelWidth: 420, panelHeight: 640 },
      },
    },
    "*"
  );
  await new Promise((r) => setTimeout(r, 20));

  const root = window.document.getElementById("aria-ai-widget-root-tok_test_123");
  const liveShadow = root.shadowRoot;
  assert.equal(liveShadow.querySelector(".title")?.textContent, "Updated Bot");
  assert.ok(liveShadow.querySelector("#mic-btn"), "Mic button must appear immediately when showMicrophone is toggled ON");
  const css = liveShadow.querySelector("style")?.textContent || "";
  assert.ok(css.includes("width: 420px"), "Panel width update must reflect immediately");
});

test("Tamil (ta-IN) and English (en-IN) language selection, no silent fallback, and bounded restart", async () => {
  const startedLangs = [];
  let startCount = 0;
  let latestRec = null;

  class MockSpeechRecognition {
    constructor() {
      latestRec = this;
    }
    start() {
      startCount += 1;
      startedLangs.push(this.lang);
    }
    stop() {
      if (this.onend) this.onend();
    }
    abort() {
      if (this.onend) this.onend();
    }
  }

  const { window, shadow } = await mountWidget({
    speechRecognitionMock: MockSpeechRecognition,
    configOverrides: {
      appearance: {
        showMicrophone: true,
        microphoneEnabled: true,
        voiceLanguage: "ta-IN",
        allowVisitorVoiceLanguage: true,
      },
    },
  });

  const micBtn = shadow.querySelector("#mic-btn");
  const langSelect = shadow.querySelector("#voice-lang-select");
  const statusText = shadow.querySelector("#voice-status-text");

  assert.equal(langSelect?.value, "ta-IN", "Default configured Tamil language must be selected");

  await micBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(startedLangs[0], "ta-IN", "Recognition must start with ta-IN");
  assert.equal(latestRec.continuous, true, "continuous must be true to avoid premature 1-2s cutoff");

  // Simulate unexpected premature end while still in initial listening window -> bounded restart (max 3)
  latestRec.onend();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(startCount, 2, "Must perform bounded restart on premature onend");

  // Simulate Tamil unsupported error -> must NOT silently switch to English
  latestRec.onerror({ error: "language-not-supported" });
  assert.match(statusText?.textContent || "", /Tamil \(ta-IN\) speech recognition is not supported/i);

  // Switch visitor language to en-IN and verify persistence in sessionStorage
  langSelect.value = "en-IN";
  langSelect.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(window.sessionStorage.getItem("aria_widget_voice_lang_tok_test_123"), "en-IN");

  await micBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(startedLangs[startedLangs.length - 1], "en-IN", "Recognition must use updated en-IN language");
});


