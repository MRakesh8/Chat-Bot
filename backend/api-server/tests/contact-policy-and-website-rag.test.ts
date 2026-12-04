import assert from "node:assert";
import http from "node:http";
import express from "express";
import { db } from "@workspace/db";
import { UniversalRouterService } from "../src/services/ai-router/router";
import { registry } from "../src/services/ai-router/registry";
import { llmResponseCache } from "../src/services/cache-provider";
import {
  resolveEffectiveContactPolicy,
  buildTrustedContactPolicyPrompt,
  enforceContactSharingPolicy,
  getApprovedPublicContactLinks,
  getContactPolicyFingerprint,
} from "../src/services/contact-policy";
import {
  extractReadableWebsiteContent,
  deduplicatePagesBoilerplate,
  chunkStructuredText,
} from "../src/services/website-extractor";
import {
  searchProjectKnowledge,
  invalidateKnowledgeCache,
  extractSourceContent,
} from "../src/services/knowledge";
import widgetPublicRouter from "../src/routes/widget-public";

const PROJECT_ID = "99991111-aaaa-4aaa-8aaa-999911111111";
const USER_ID = "99992222-bbbb-4bbb-8bbb-999922222222";
const ORG_ID = "99993333-cccc-4ccc-8ccc-999933333333";
const WIDGET_TOKEN = "tok_policy_test_1234567890abcdef";

function extractQueryParams(node: any, out: string[] = [], visited = new Set<any>()): string[] {
  if (!node || typeof node !== "object" || visited.has(node)) return out;
  visited.add(node);
  if (Array.isArray(node)) {
    for (const item of node) extractQueryParams(item, out, visited);
    return out;
  }
  if ("value" in node) {
    if (typeof node.value === "string") out.push(node.value);
    else if (Array.isArray(node.value)) {
      for (const v of node.value) if (typeof v === "string") out.push(v);
    }
  }
  if (Array.isArray(node.queryChunks)) {
    for (const chunk of node.queryChunks) extractQueryParams(chunk, out, visited);
  }
  return out;
}

interface TestState {
  systemPrompt: string;
  humanHandoffLinks: Record<string, string>;
  appearance: Record<string, any>;
  privateWhatsappNumbers: string[];
  sources: Array<{
    id: string;
    projectId: string;
    title: string;
    tag: string;
    sourceType: string;
    sourceUrl: string;
    rawContent: string;
    summary: string;
    notes: string;
    keywordIndex: string;
    isWidgetExposed: boolean;
    customerId: string | null;
    categoryName: string;
    websiteLinks: string[];
    videoLinks: string[];
    githubLinks: string[];
  }>;
  streamedModelOutput: string[];
  lastSystemInstruction: string;
}

const state: TestState = {
  systemPrompt: "Show our WhatsApp number when a visitor asks for it.",
  humanHandoffLinks: {
    whatsapp: "+15550199",
    email: "public@acme.test",
    phone: "+15550101",
  },
  appearance: {},
  privateWhatsappNumbers: ["+15559998888"],
  sources: [],
  streamedModelOutput: ["Hello! How can I help you today?"],
  lastSystemInstruction: "",
};

const dbAny = db as any;
const origExecute = dbAny.execute;
const origSelect = dbAny.select;
const origInsert = dbAny.insert;
const origUpdate = dbAny.update;
const origQuery = dbAny.query;
const origTransaction = dbAny.transaction;
const origResolveCandidates = UniversalRouterService.resolveCandidates;
const origExecuteStream = UniversalRouterService.executeStream;
const origExecuteChat = UniversalRouterService.executeChat;
const origGetProviders = registry.getProviders;

function makeQueryChain(rowsResolver: () => any[]) {
  const chain: any = {
    from: () => chain,
    where: () => chain,
    leftJoin: () => chain,
    innerJoin: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    then: (resolve: any, reject: any) => Promise.resolve(rowsResolver()).then(resolve, reject),
  };
  return chain;
}

function setupMocks() {
  dbAny.transaction = async (fn: any) => fn(dbAny);
  dbAny.execute = async () => [{ ok: 1 }];
  dbAny.insert = () => ({
    values: () => ({
      returning: async () => [{ id: "row-1", createdAt: new Date() }],
      then: (resolve: any) => Promise.resolve([]).then(resolve),
    }),
  });
  dbAny.update = () => ({
    set: () => ({
      where: () => ({
        returning: async () => [],
        then: (resolve: any) => Promise.resolve([]).then(resolve),
      }),
    }),
  });
  dbAny.query = {
    chatSessions: { findFirst: async () => null },
    customers: { findFirst: async () => null },
    widgetAnalytics: { findFirst: async () => null },
    knowledgeGaps: { findFirst: async () => null },
    projectWidgetSettings: {
      findFirst: async () => ({
        projectId: PROJECT_ID,
        widgetToken: WIDGET_TOKEN,
        isEnabled: true,
        allowedDomains: ["*"],
        botName: "Acme Bot",
        welcomeMessage: "Hi",
        themeColor: "#000000",
        position: "bottom-right",
        displayMode: "floating",
        humanHandoffLinks: state.humanHandoffLinks,
        appearance: state.appearance,
        leadsEnabled: false,
      }),
    },
  };

  dbAny.select = (fields: any) => {
    const keys = fields && typeof fields === "object" ? Object.keys(fields) : [];
    const chain: any = {
      _whereParams: [] as string[],
      _tableName: "",
      from: (tbl: any) => {
        const symName = tbl && Object.getOwnPropertySymbols(tbl).map((s) => tbl[s]).find((v) => typeof v === "string");
        chain._tableName = String(tbl?._?.name || symName || "");
        return chain;
      },
      leftJoin: () => chain,
      innerJoin: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      where: (expr: any) => {
        chain._whereParams = extractQueryParams(expr);
        return chain;
      },
      then: (resolve: any, reject: any) => {
        const t = chain._tableName;
        let result: any[] = [];
        if (keys.includes("project") && keys.includes("entitlement")) {
          result = [
            {
              project: {
                id: PROJECT_ID,
                userId: USER_ID,
                organizationId: null,
                name: "Acme",
                systemPrompt: state.systemPrompt,
                deploymentPaid: true,
                isActive: true,
                status: "active",
                trialEndsAt: new Date(Date.now() + 86400000),
              },
              license: null,
              entitlement: {
                projectId: PROJECT_ID,
                entitlementStatus: "SUBSCRIPTION_ACTIVE",
                subscriptionStatus: "active",
              },
            },
          ];
        } else if (t.includes("whatsapp_connections") || keys.includes("phoneNumber")) {
          result = state.privateWhatsappNumbers.map((p) => ({ phoneNumber: p }));
        } else if (t.includes("knowledge_chunks") && keys.length === 1) {
          result = [];
        } else if (t.includes("knowledge_sources") && keys.length === 1 && keys[0] === "id") {
          result = state.sources.length > 0 ? [{ id: state.sources[0].id }] : [];
        } else if (t.includes("knowledge_sources") && keys.includes("rawContent")) {
          result = state.sources.filter((s) => s.isWidgetExposed);
        } else if (t.includes("knowledge_chunks")) {
          result = [];
        } else if (t.includes("widget_settings") || chain._whereParams.includes(WIDGET_TOKEN)) {
          result = [
            {
              projectId: PROJECT_ID,
              widgetToken: WIDGET_TOKEN,
              isEnabled: true,
              allowedDomains: ["*"],
              botName: "Acme Bot",
              welcomeMessage: "Hi",
              themeColor: "#000000",
              position: "bottom-right",
              displayMode: "floating",
              humanHandoffLinks: state.humanHandoffLinks,
              appearance: state.appearance,
              leadsEnabled: false,
            },
          ];
        } else if (t.includes("context_settings") || (keys.includes("enabled") && keys.includes("maxContextSizeBytes"))) {
          result = [{ projectId: PROJECT_ID, enabled: false, maxContextSizeBytes: 6144, developerDebugMode: false }];
        } else if (t.includes("licenses")) {
          result = [];
        } else if (t.includes("entitlements")) {
          result = [{ projectId: PROJECT_ID, entitlementStatus: "SUBSCRIPTION_ACTIVE", subscriptionStatus: "active" }];
        } else if (t.includes("plans")) {
          result = [{ id: "pro", name: "pro", maxMessages: 100000, maxProjects: 50, maxKnowledgeMb: 500 }];
        } else if (t.includes("organizations")) {
          result = [{ id: ORG_ID, plan: "pro", name: "Acme Org" }];
        } else if (t.includes("organization_usage")) {
          result = [{ id: "usage-1", organizationId: ORG_ID, messagesSent: 1, crawlCount: 0, actionCount: 0 }];
        } else {
          result = [
            {
              id: PROJECT_ID,
              userId: USER_ID,
              organizationId: null,
              name: "Acme",
              systemPrompt: state.systemPrompt,
              deploymentPaid: true,
              isActive: true,
              status: "active",
              trialEndsAt: new Date(Date.now() + 86400000),
              plan: "pro",
            },
          ];
        }
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return chain;
  };

  (registry as any).getProviders = () => ["gemini"];
  (UniversalRouterService as any).resolveCandidates = async () => [
    { provider: "gemini", model: "gemini-2.5-flash", credential: { apiKey: "mock-key" } },
  ];
  (UniversalRouterService as any).executeChat = async (_req: any, msgs: any[]) => {
    const sys = msgs.find((m) => m.role === "system")?.content || "";
    state.lastSystemInstruction = sys;
    return { content: state.streamedModelOutput.join("") };
  };
  (UniversalRouterService as any).executeStream = async (_req: any, msgs: any[]) => {
    const sys = msgs.find((m) => m.role === "system")?.content || "";
    state.lastSystemInstruction = sys;
    const chunks = [...state.streamedModelOutput];
    return (async function* () {
      for (const c of chunks) {
        yield { text: c };
      }
    })();
  };
}

function restoreMocks() {
  dbAny.transaction = origTransaction;
  dbAny.execute = origExecute;
  dbAny.select = origSelect;
  dbAny.insert = origInsert;
  dbAny.update = origUpdate;
  dbAny.query = origQuery;
  UniversalRouterService.resolveCandidates = origResolveCandidates;
  UniversalRouterService.executeStream = origExecuteStream;
  UniversalRouterService.executeChat = origExecuteChat;
  registry.getProviders = origGetProviders;
}

async function httpRequest(
  server: http.Server,
  method: string,
  urlPath: string,
  body?: any
): Promise<{ status: number; text: string }> {
  const addr = server.address() as any;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: addr.port,
        path: urlPath,
        method,
        headers: {
          "Content-Type": "application/json",
          Origin: "https://acme.test",
        },
      },
      (res) => {
        let data = "";
        res.on("data", (d) => (data += d.toString()));
        res.on("end", () => resolve({ status: res.statusCode || 0, text: data }));
      }
    );
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function extractSseContent(rawSse: string): string {
  return rawSse
    .split("\n\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => {
      try {
        return JSON.parse(line.slice(6)).content || "";
      } catch {
        return "";
      }
    })
    .join("");
}

let passed = 0;
let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ✗ FAIL: ${name}\n    ${err?.stack || err}`);
    failed++;
  }
}

async function main() {
  console.log("══════════════════════════════════════════════════════════════════");
  console.log("  CONTACT SHARING POLICY & WEBSITE CONTENT RAG TEST SUITE");
  console.log("══════════════════════════════════════════════════════════════════");

  setupMocks();
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.log = { info: () => {}, warn: () => {}, error: () => {} };
    next();
  });
  app.use("/api/widget", widgetPublicRouter);

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    // ── CONTACT SHARING TESTS (1-9) ──
    await test("C1: Admin enables WhatsApp sharing -> prompt includes approved number and chatbot provides it", async () => {
      state.systemPrompt = "Show our WhatsApp number when a visitor asks for it.";
      state.appearance = { contactSharingPolicy: { whatsapp: "always" } };
      state.streamedModelOutput = ["You can reach us on WhatsApp at +15550199."];

      const res = await httpRequest(server, "POST", `/api/widget/public/${WIDGET_TOKEN}/chat`, {
        messages: [{ role: "user", content: "What is your WhatsApp number?" }],
      });
      assert.strictEqual(res.status, 200, `Unexpected status ${res.status}: ${res.text}`);
      const out = extractSseContent(res.text);
      assert.ok(out.includes("+15550199"), `Expected approved WhatsApp number, got: ${out}`);
      assert.ok(state.lastSystemInstruction.includes("+15550199"));
    });

    await test("C2: Admin disables WhatsApp sharing -> chatbot does not reveal it even if model outputs it", async () => {
      state.systemPrompt = "Never reveal our WhatsApp number.";
      state.appearance = {};
      state.streamedModelOutput = ["Sure, our WhatsApp is +15550199."];

      const res = await httpRequest(server, "POST", `/api/widget/public/${WIDGET_TOKEN}/chat`, {
        messages: [{ role: "user", content: "Give me your WhatsApp number" }],
      });
      assert.strictEqual(res.status, 200, `Unexpected status ${res.status}: ${res.text}`);
      const out = extractSseContent(res.text);
      assert.ok(!out.includes("+15550199"), `Restricted WhatsApp leaked: ${out}`);
      assert.ok(state.lastSystemInstruction.includes("NEVER REVEAL OR SHARE: WhatsApp"));
    });

    await test("C3: Admin allows sharing only on explicit request -> hidden on unrelated query, shown on explicit request", async () => {
      state.systemPrompt = "Show our WhatsApp number only when the user explicitly asks for it.";
      state.appearance = {};

      // Unrelated query where model tries to volunteer the number
      state.streamedModelOutput = ["We offer consulting! Also our WhatsApp is +15550199."];
      const res1 = await httpRequest(server, "POST", `/api/widget/public/${WIDGET_TOKEN}/chat`, {
        messages: [{ role: "user", content: "What services do you offer?" }],
      });
      const out1 = extractSseContent(res1.text);
      assert.ok(!out1.includes("+15550199"), `Should not leak on unrelated query: ${out1}`);

      // Explicit request
      state.streamedModelOutput = ["Our WhatsApp number is +15550199."];
      const res2 = await httpRequest(server, "POST", `/api/widget/public/${WIDGET_TOKEN}/chat`, {
        messages: [{ role: "user", content: "Can I get your WhatsApp number?" }],
      });
      const out2 = extractSseContent(res2.text);
      assert.ok(out2.includes("+15550199"), `Should share when explicitly asked: ${out2}`);
    });

    await test("C4: Private administrative number -> never exposed through public /config or chat", async () => {
      state.systemPrompt = "Show our WhatsApp number when a visitor asks for it.";
      state.appearance = { contactSharingPolicy: { whatsapp: "never" } };

      const cfgRes = await httpRequest(server, "GET", `/api/widget/public/${WIDGET_TOKEN}/config`);
      assert.strictEqual(cfgRes.status, 200);
      const cfg = JSON.parse(cfgRes.text);
      assert.ok(!cfg.humanHandoffLinks?.whatsapp, "Never-shared WhatsApp must be omitted from /config");
      assert.ok(!cfgRes.text.includes("+15559998888"), "Private admin number must never appear in /config");
    });

    await test("C5: Website content contains a private/restricted number -> privacy policy redacts it", () => {
      const policy = resolveEffectiveContactPolicy({
        systemPrompt: "Never reveal our WhatsApp number.",
        widgetSettings: { humanHandoffLinks: { whatsapp: "+15550199" } },
      });
      const enforced = enforceContactSharingPolicy({
        text: "From our website: contact +1 555 0199 or private +1 (555) 999-8888 or https://wa.me/15550199.",
        policy,
        links: { whatsapp: "+15550199" },
        privateNumbers: ["+15559998888"],
        userMessage: "Give me contact info",
      });
      assert.strictEqual(enforced.violated, true);
      assert.ok(!enforced.text.includes("555 0199"));
      assert.ok(!enforced.text.includes("999-8888"));
      assert.ok(!enforced.text.includes("wa.me"));
    });

    await test("C6: Cached response contains old number -> policy change invalidates/bypasses old cache", async () => {
      state.systemPrompt = "Always show our WhatsApp number.";
      state.appearance = { contactSharingPolicy: { whatsapp: "always" } };
      state.streamedModelOutput = ["Reach us at +15550199."];

      const res1 = await httpRequest(server, "POST", `/api/widget/public/${WIDGET_TOKEN}/chat`, {
        messages: [{ role: "user", content: "Cache test whatsapp" }],
      });
      assert.ok(extractSseContent(res1.text).includes("+15550199"));

      // Admin changes policy to NEVER
      state.systemPrompt = "Never reveal our WhatsApp number.";
      state.appearance = { contactSharingPolicy: { whatsapp: "never" } };
      state.streamedModelOutput = ["Sorry, I cannot share our WhatsApp number."];

      const res2 = await httpRequest(server, "POST", `/api/widget/public/${WIDGET_TOKEN}/chat`, {
        messages: [{ role: "user", content: "Cache test whatsapp" }],
      });
      const out2 = extractSseContent(res2.text);
      assert.ok(!out2.includes("+15550199"), `Old cached number leaked after policy change: ${out2}`);
    });

    await test("C7: Streamed response splits restricted number across chunks -> zero partial leak", async () => {
      state.systemPrompt = "Never reveal our WhatsApp number.";
      state.appearance = { contactSharingPolicy: { whatsapp: "never" } };
      // Split across 3 chunks!
      state.streamedModelOutput = ["Our number is +15", "5501", "99 for support."];

      const res = await httpRequest(server, "POST", `/api/widget/public/${WIDGET_TOKEN}/chat`, {
        messages: [{ role: "user", content: "What is your number?" }],
      });
      const out = extractSseContent(res.text);
      assert.ok(!out.includes("+15550199"), `Split chunk leaked full number: ${out}`);
      assert.ok(!out.includes("5501"), `Split chunk leaked partial number: ${out}`);
    });

    await test("C8 & C9: Fallback and agent-generated responses follow the same policy", () => {
      const policy = resolveEffectiveContactPolicy({
        systemPrompt: "Never share our phone number or WhatsApp.",
        widgetSettings: { humanHandoffLinks: { whatsapp: "+15550199", phone: "+15550101" } },
      });
      const fallbackEnforced = enforceContactSharingPolicy({
        text: "I don't have that info. Please call +15550101 or WhatsApp +15550199.",
        policy,
        links: { whatsapp: "+15550199", phone: "+15550101" },
        privateNumbers: ["+15559998888"],
        userMessage: "help",
      });
      assert.strictEqual(fallbackEnforced.violated, true);
      assert.ok(!fallbackEnforced.text.includes("+15550101"));
      assert.ok(!fallbackEnforced.text.includes("+15550199"));
    });

    // ── WEBSITE CONTENT TESTS (1-12) ──
    await test("W1-W4: Extract main content, ignore nav/footer/cookies, preserve headings/lists/tables/URL", () => {
      const html = `
        <html>
          <head><title>Acme Cloud Pricing</title><meta name="description" content="Transparent cloud plans"></head>
          <body>
            <nav><a href="/">Home</a> <a href="/about">About</a> <a href="/login">Login</a></nav>
            <div class="cookie-banner">We use cookies to track you. Accept all.</div>
            <main>
              <h1>Cloud Hosting Plans</h1>
              <p>Choose a plan that fits your workload.</p>
              <h2>Plan Comparison</h2>
              <table>
                <tr><th>Plan</th><th>Price</th></tr>
                <tr><td>Starter</td><td>$29/mo</td></tr>
                <tr><td>Enterprise</td><td>$199/mo</td></tr>
              </table>
              <ul>
                <li>99.99% Uptime SLA</li>
                <li>24/7 Priority Support</li>
              </ul>
            </main>
            <footer>Copyright 2026 Acme Inc. Privacy Policy.</footer>
          </body>
        </html>
      `;
      const extracted = extractReadableWebsiteContent(html, "https://acme.test/pricing");
      assert.strictEqual(extracted.isEmpty, false);
      assert.ok(extracted.text.includes("# Cloud Hosting Plans"));
      assert.ok(extracted.text.includes("| Starter | $29/mo |"));
      assert.ok(extracted.text.includes("- 99.99% Uptime SLA"));
      assert.ok(extracted.text.includes("https://acme.test/pricing"));
      assert.ok(!extracted.text.includes("We use cookies"), "Cookie banner must be stripped");
      assert.ok(!extracted.text.includes("Copyright 2026"), "Footer must be stripped");
      assert.ok(!extracted.text.includes("Login"), "Nav must be stripped");
    });

    await test("W5-W8: Structured chunking preserves headings & tables, avoids duplicates, and retrieves multi-part answers", async () => {
      const pages = deduplicatePagesBoilerplate([
        { url: "https://acme.test/", text: "Page Title: Home\n\nRepeated Nav Item\n\n# Welcome\n\nAcme builds AI bots." },
        { url: "https://acme.test/pricing", text: "Page Title: Pricing\n\nRepeated Nav Item\n\n# Pricing\n\nStarter is $29/mo." },
        { url: "https://acme.test/services", text: "Page Title: Services\n\nRepeated Nav Item\n\n# Services\n\nWe offer custom RAG pipelines." },
      ]);
      assert.ok(!pages[1].text.includes("Repeated Nav Item"), "Boilerplate across 3 pages should be deduplicated");
      assert.ok(!pages[2].text.includes("Repeated Nav Item"), "Boilerplate across 3 pages should be deduplicated");

      const chunks = chunkStructuredText(
        "# Services\n\n## AI Chatbots\n\nWe build custom AI chatbots for SaaS.\n\n## Pricing\n\nEnterprise starts at $199/mo.",
        { sourceUrl: "https://acme.test/services", pageTitle: "Services", chunkSize: 120, overlap: 20 }
      );
      assert.ok(chunks.length >= 2);
      assert.ok(chunks[0].includes("Section: Services > AI Chatbots"));
      assert.ok(chunks[0].includes("URL: https://acme.test/services"));

      state.sources = [
        {
          id: "src-1",
          projectId: PROJECT_ID,
          title: "Acme Services",
          tag: "services",
          sourceType: "website",
          sourceUrl: "https://acme.test/services",
          rawContent: "# Services\n\nWe build custom AI chatbots and RAG pipelines.",
          summary: "Custom AI chatbots and RAG pipelines.",
          notes: "",
          keywordIndex: "services chatbots rag pipelines",
          isWidgetExposed: true,
          customerId: null,
          categoryName: "Services",
          websiteLinks: [],
          videoLinks: [],
          githubLinks: [],
        },
        {
          id: "src-2",
          projectId: PROJECT_ID,
          title: "Acme Pricing",
          tag: "pricing",
          sourceType: "website",
          sourceUrl: "https://acme.test/pricing",
          rawContent: "# Pricing\n\nStarter is $29/mo and Enterprise is $199/mo.",
          summary: "Starter $29/mo, Enterprise $199/mo.",
          notes: "",
          keywordIndex: "pricing starter enterprise",
          isWidgetExposed: true,
          customerId: null,
          categoryName: "Pricing",
          websiteLinks: [],
          videoLinks: [],
          githubLinks: [],
        },
      ];
      await invalidateKnowledgeCache(PROJECT_ID);

      const ragRes = await searchProjectKnowledge({
        projectIds: [PROJECT_ID],
        userId: "public_visitor",
        query: "What services and pricing do you offer?",
        limit: 5,
        widgetOnly: true,
      });
      assert.ok(ragRes.contextString.includes("custom AI chatbots"));
      assert.ok(ragRes.contextString.includes("$199/mo"));
      assert.ok(ragRes.contextString.includes("https://acme.test/services"));
      assert.ok(ragRes.contextString.includes("https://acme.test/pricing"));
    });

    await test("W9-W10: Unavailable page fails extraction cleanly and missing content returns empty RAG", async () => {
      let threw = false;
      try {
        await extractSourceContent({
          sourceType: "website",
          sourceUrl: "http://127.0.0.1:9999/unavailable",
        });
      } catch {
        threw = true;
      }
      assert.strictEqual(threw, true, "Private/unavailable URL must throw instead of silently succeeding");

      const emptyRes = await searchProjectKnowledge({
        projectIds: [PROJECT_ID],
        userId: "public_visitor",
        query: "Quantum rocket fuel specifications",
        limit: 5,
        widgetOnly: true,
      });
      assert.strictEqual(emptyRes.retrievedIds.length, 0);
    });

    await test("W11-W12: Website content updates and re-indexing immediately reflect new price", async () => {
      state.sources[1].rawContent = "# Pricing\n\nStarter is $39/mo and Enterprise is $249/mo.";
      state.sources[1].summary = "Starter $39/mo, Enterprise $249/mo.";
      await invalidateKnowledgeCache(PROJECT_ID);

      const updatedRes = await searchProjectKnowledge({
        projectIds: [PROJECT_ID],
        userId: "public_visitor",
        query: "What is the Enterprise pricing?",
        limit: 5,
        widgetOnly: true,
      });
      assert.ok(updatedRes.contextString.includes("$249/mo"));
      assert.ok(!updatedRes.contextString.includes("$199/mo"));
    });
  } finally {
    server.close();
    restoreMocks();
  }

  console.log("══════════════════════════════════════════════════════════════════");
  console.log(`  RESULTS: PASSED: ${passed} | FAILED: ${failed}`);
  console.log("══════════════════════════════════════════════════════════════════");
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
