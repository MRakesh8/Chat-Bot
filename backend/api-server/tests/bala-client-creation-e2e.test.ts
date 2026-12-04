import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import { JSDOM } from "jsdom";
import { db } from "@workspace/db";
import { VerificationAgent } from "../src/agents/verification";
import { CoordinatorAgent } from "../src/agents/coordinator";
import { generateActionConfirmationToken } from "../src/security";
import widgetPublicRouter from "../src/routes/widget-public";

const PROJECT_ID = "11111111-aaaa-4aaa-8aaa-111111111111";
const SESSION_ID = "22222222-bbbb-4bbb-8bbb-222222222222";
const EXECUTION_ID = "33333333-cccc-4ccc-8ccc-333333333333";
const OTHER_EXECUTION_ID = "44444444-dddd-4ddd-8ddd-444444444444";
const ACTION_ID = "55555555-eeee-4eee-8eee-555555555555";
const WIDGET_TOKEN = "tok_bala_e2e_1234567890abcdef";

const actionEngineSource = fs.readFileSync(
  path.resolve(process.cwd(), "../../frontend/chat-app/public/widget-action-engine.js"),
  "utf8"
);

// In-memory isolated test DB state
interface StepRow {
  id: string;
  executionId: string;
  actionType: string;
  actionTarget: string;
  actionValue: string;
  status: string;
  retryCount: number;
  verificationResult: any;
  error: string | null;
}

const mockDbState = {
  steps: new Map<string, StepRow>(),
  executions: new Map<string, any>(),
  crmClients: new Map<string, { id: string; name: string; email: string; company: string | null; phone: string | null }>(),
  crmNextId: 1,
  crmMode: "ok" as "ok" | "400" | "401" | "403" | "500" | "no_id" | "network_error",
};

const dbAny = db as any;
const origTransaction = dbAny.transaction;
const origSelect = dbAny.select;
const origUpdate = dbAny.update;
const origInsert = dbAny.insert;

function setupDbMocks() {
  dbAny.transaction = async (fn: any) => fn(dbAny);
  dbAny.insert = () => ({
    values: () => ({
      returning: async () => [{ id: "row-1", createdAt: new Date() }],
      then: (r: any) => Promise.resolve([]).then(r),
    }),
  });
  dbAny.update = (tbl: any) => {
    const symName = tbl && Object.getOwnPropertySymbols(tbl).map((s) => tbl[s]).find((v) => typeof v === "string");
    const tName = String(tbl?._?.name || symName || "");
    return {
      set: (vals: any) => ({
        where: () => ({
          returning: async () => [],
          then: (r: any) => {
            if (tName.includes("execution_steps")) {
              const s = mockDbState.steps.get(ACTION_ID);
              if (s) Object.assign(s, vals);
            } else if (tName.includes("workflow_executions")) {
              const e = mockDbState.executions.get(EXECUTION_ID);
              if (e) Object.assign(e, vals);
            }
            return Promise.resolve([]).then(r);
          },
        }),
      }),
    };
  };
  dbAny.select = (fields: any) => {
    const keys = fields && typeof fields === "object" ? Object.keys(fields) : [];
    const chain: any = {
      _tName: "",
      from: (tbl: any) => {
        const symName = tbl && Object.getOwnPropertySymbols(tbl).map((s) => tbl[s]).find((v) => typeof v === "string");
        chain._tName = String(tbl?._?.name || symName || "");
        return chain;
      },
      leftJoin: () => chain,
      innerJoin: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      where: () => chain,
      then: (resolve: any, reject: any) => {
        const t = chain._tName;
        let out: any[] = [];
        if (t.includes("widget_settings")) {
          out = [{ projectId: PROJECT_ID, widgetToken: WIDGET_TOKEN, isEnabled: true, allowedDomains: ["*"] }];
        } else if (t.includes("execution_steps")) {
          const s = mockDbState.steps.get(ACTION_ID);
          out = s ? [s] : [];
        } else if (t.includes("workflow_executions")) {
          const e = mockDbState.executions.get(EXECUTION_ID);
          out = e ? [e] : [];
        } else if (t.includes("chat_sessions")) {
          out = [{ id: SESSION_ID, projectId: PROJECT_ID }];
        } else if (keys.includes("project") && keys.includes("entitlement")) {
          out = [{
            project: { id: PROJECT_ID, userId: "u1", organizationId: null, isActive: true, status: "active", deploymentPaid: true },
            license: null,
            entitlement: { projectId: PROJECT_ID, entitlementStatus: "SUBSCRIPTION_ACTIVE" },
          }];
        }
        return Promise.resolve(out).then(resolve, reject);
      },
    };
    return chain;
  };
}

function restoreDbMocks() {
  dbAny.transaction = origTransaction;
  dbAny.select = origSelect;
  dbAny.update = origUpdate;
  dbAny.insert = origInsert;
}

function createClientsDom(opts?: { modalOpenInitially?: boolean; submitDisabled?: boolean }) {
  const dom = new JSDOM(
    `<!DOCTYPE html><html><body>
      <form id="global-search-form">
        <input name="query" placeholder="Search site..." />
        <button type="submit">Search</button>
      </form>
      <div id="clients-page">
        <button id="open-add-client">Add Client</button>
        <div id="client-modal" role="dialog" style="display:${opts?.modalOpenInitially ? "block" : "none"}">
          <form id="create-client-form">
            <label for="client-name">Name *</label>
            <input id="client-name" name="name" required />
            <label for="client-email">Email *</label>
            <input id="client-email" name="email" type="email" required />
            <label for="client-company">Company</label>
            <input id="client-company" name="company" />
            <label for="client-phone">Phone</label>
            <input id="client-phone" name="phone" type="tel" />
            <button id="submit-client-btn" type="submit" ${opts?.submitDisabled ? "disabled" : ""}>Save Client</button>
          </form>
        </div>
      </div>
    </body></html>`,
    { url: "https://crm.test/clients", runScripts: "dangerously" }
  );

  const win = dom.window as any;
  win.eval(actionEngineSource);
  return dom;
}

async function httpRequest(server: http.Server, method: string, urlPath: string, body?: any) {
  const addr = server.address() as any;
  return new Promise<{ status: number; json: any }>((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: addr.port,
        path: urlPath,
        method,
        headers: { "Content-Type": "application/json", Origin: "https://crm.test" },
      },
      (res) => {
        let data = "";
        res.on("data", (d) => (data += d.toString()));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode || 0, json: JSON.parse(data || "{}") });
          } catch {
            resolve({ status: res.statusCode || 0, json: { raw: data } });
          }
        });
      }
    );
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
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
  console.log("  BALA CLIENT CREATION E2E, FAILURE & REGRESSION TEST SUITE");
  console.log("══════════════════════════════════════════════════════════════════");

  setupDbMocks();

  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.log = { info: () => {}, warn: () => {}, error: () => {} };
    next();
  });

  // Isolated test CRM API
  app.post("/api/crm/clients", (req, res) => {
    if (mockDbState.crmMode === "400") return res.status(400).json({ error: "Invalid email address" });
    if (mockDbState.crmMode === "401") return res.status(401).json({ error: "Unauthorized" });
    if (mockDbState.crmMode === "403") return res.status(403).json({ error: "Forbidden" });
    if (mockDbState.crmMode === "500") return res.status(500).json({ error: "Database constraint violation" });
    if (mockDbState.crmMode === "no_id") return res.status(200).json({ ok: true });

    const { name, email, company, phone } = req.body || {};
    if (!name || !email) return res.status(400).json({ error: "Name and email are required" });

    const id = `cli_${mockDbState.crmNextId++}`;
    const record = { id, name, email, company: company || null, phone: phone || null };
    mockDbState.crmClients.set(id, record);
    return res.status(201).json({ id, client: record });
  });

  app.get("/api/crm/clients/:id", (req, res) => {
    const rec = mockDbState.crmClients.get(req.params.id);
    if (!rec) return res.status(404).json({ error: "Not found" });
    return res.json(rec);
  });

  app.use("/api/widget", widgetPublicRouter);

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const resetWorkflowStep = (actionType = "create_record") => {
    mockDbState.steps.set(ACTION_ID, {
      id: ACTION_ID,
      executionId: EXECUTION_ID,
      actionType,
      actionTarget: "#create-client-form",
      actionValue: "",
      status: "pending_approval",
      retryCount: 0,
      verificationResult: {},
      error: null,
    });
    mockDbState.executions.set(EXECUTION_ID, {
      id: EXECUTION_ID,
      sessionId: SESSION_ID,
      status: "active",
      plan: [{ type: actionType }],
      currentStepIndex: 0,
    });
  };

  try {
    // ── 1. BALA E2E SCENARIO ──
    await test("E2E: Bala (bala@gmail.com) with blank optional company/phone opens modal, fills scoped form, persists in CRM DB, verifies & reads back", async () => {
      mockDbState.crmMode = "ok";
      mockDbState.crmClients.clear();
      resetWorkflowStep("create_record");

      const dom = createClientsDom({ modalOpenInitially: false });
      const win = dom.window as any;
      const doc = win.document;

      // Wire real fetch to our local Express server (preserve headers/origin)
      win.fetch = (url: string, init?: any) => {
        const fullUrl = url.startsWith("http") ? url : `${baseUrl}${url}`;
        const headers = Object.assign({ Origin: "https://crm.test" }, (init && init.headers) || {});
        return fetch(fullUrl, Object.assign({}, init || {}, { headers }));
      };

      // Wire "Add Client" button to open the modal
      doc.getElementById("open-add-client").addEventListener("click", () => {
        doc.getElementById("client-modal").style.display = "block";
      });

      // Wire form submit to real CRM POST API
      doc.getElementById("create-client-form").addEventListener("submit", (e: any) => {
        e.preventDefault();
        const payload = {
          name: doc.getElementById("client-name").value,
          email: doc.getElementById("client-email").value,
          company: doc.getElementById("client-company").value || null,
          phone: doc.getElementById("client-phone").value || null,
        };
        win.fetch(`${baseUrl}/api/crm/clients`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      });

      const { token } = generateActionConfirmationToken({
        userId: "public_visitor",
        projectId: PROJECT_ID,
        sessionId: SESSION_ID,
        actionId: ACTION_ID,
        actionType: "create_record",
        actionTarget: "#create-client-form",
      });

      const engine = new win.AriaActionEngine();
      const result = await engine.executeAction(
        {
          id: ACTION_ID,
          type: "create_record",
          fields: { name: "Bala", email: "bala@gmail.com", company: "", phone: "" },
          requiredFields: ["name", "email"],
        },
        WIDGET_TOKEN,
        EXECUTION_ID,
        baseUrl,
        token
      );

      assert.strictEqual(result.status, "success", `Unexpected result: ${JSON.stringify(result)}`);
      assert.strictEqual(result.verified, true, `Expected verified=true, got: ${JSON.stringify(result)}`);
      assert.strictEqual(result.verificationStatus, "SUCCEEDED");
      assert.ok(result.verification.recordId, "Must capture created recordId");

      // Verify search form was untouched
      assert.strictEqual(doc.querySelector('#global-search-form input[name="query"]').value, "");

      // Read-back from CRM API
      const readBack = await fetch(`${baseUrl}/api/crm/clients/${result.verification.recordId}`);
      assert.strictEqual(readBack.status, 200);
      const saved = (await readBack.json()) as any;
      assert.strictEqual(saved.name, "Bala");
      assert.strictEqual(saved.email, "bala@gmail.com");
      assert.strictEqual(saved.company, null);
      assert.strictEqual(saved.phone, null);

      // Duplicate execution of same confirmed action must NOT create a duplicate Bala
      const replay = await engine.executeAction(
        {
          id: ACTION_ID,
          type: "create_record",
          fields: { name: "Bala", email: "bala@gmail.com" },
        },
        WIDGET_TOKEN,
        EXECUTION_ID,
        baseUrl,
        token
      );
      assert.strictEqual(mockDbState.crmClients.size, 1, "Idempotency must prevent duplicate Bala record");
      assert.strictEqual(replay.verification.recordId, result.verification.recordId);
    });

    // ── 2. FAILURE TESTS ──
    await test("Failure: API returns 400/401/403/500 -> reported as failed, never false success", async () => {
      for (const errMode of ["400", "401", "403", "500"] as const) {
        mockDbState.crmMode = errMode;
        const dom = createClientsDom({ modalOpenInitially: true });
        const win = dom.window as any;
        const doc = win.document;
        win.fetch = (url: string, init?: any) => fetch(url.startsWith("http") ? url : `${baseUrl}${url}`, init);
        doc.getElementById("create-client-form").addEventListener("submit", (e: any) => {
          e.preventDefault();
          win.fetch(`${baseUrl}/api/crm/clients`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Bala", email: "bala@gmail.com" }),
          });
        });

        const engine = new win.AriaActionEngine();
        const res = await engine.executeAction({
          id: `act-${errMode}`,
          type: "create_record",
          fields: { name: "Bala", email: "bala@gmail.com" },
        });
        assert.strictEqual(res.status, "failed", `Expected failed for HTTP ${errMode}`);
      }
      mockDbState.crmMode = "ok";
    });

    await test("Failure: Missing required field & disabled submit button -> blocked before submit", async () => {
      const dom1 = createClientsDom({ modalOpenInitially: true });
      const win1 = dom1.window as any;
      const res1 = await new win1.AriaActionEngine().executeAction({
        id: "act-req",
        type: "create_record",
        fields: { name: "Bala", email: "" },
        requiredFields: ["name", "email"],
      });
      assert.strictEqual(res1.status, "failed");
      assert.ok(res1.error.includes("email"));

      const dom2 = createClientsDom({ modalOpenInitially: true, submitDisabled: true });
      const win2 = dom2.window as any;
      const res2 = await new win2.AriaActionEngine().executeAction({
        id: "act-dis",
        type: "create_record",
        fields: { name: "Bala", email: "bala@gmail.com" },
      });
      assert.strictEqual(res2.status, "failed");
      assert.ok(res2.error.toLowerCase().includes("disabled"));
    });

    await test("Failure: DOM mutates with NO API response / NO recordId -> UNVERIFIED (never SUCCEEDED)", async () => {
      resetWorkflowStep("create_record");
      const { token } = generateActionConfirmationToken({
        userId: "public_visitor",
        projectId: PROJECT_ID,
        sessionId: SESSION_ID,
        actionId: ACTION_ID,
        actionType: "create_record",
        actionTarget: "#create-client-form",
      });

      const cbRes = await httpRequest(server, "POST", `/api/widget/${WIDGET_TOKEN}/action-result`, {
        executionId: EXECUTION_ID,
        actionId: ACTION_ID,
        status: "success", // Client claims success based on DOM mutation only!
        tool: "create_record",
        verification: { domMutated: true, elementFound: true, apiObserved: false },
        confirmationToken: token,
      });

      assert.strictEqual(cbRes.status, 200);
      assert.strictEqual(cbRes.json.verified, false);
      assert.strictEqual(cbRes.json.verificationStatus, "UNVERIFIED");
      assert.strictEqual(cbRes.json.status, "unverified");
    });

    await test("Security & Idempotency: Mismatched executionId, invalid status enum, invalid token, and duplicate callbacks", async () => {
      resetWorkflowStep("create_record");
      const badStatus = await httpRequest(server, "POST", `/api/widget/${WIDGET_TOKEN}/action-result`, {
        executionId: EXECUTION_ID,
        actionId: ACTION_ID,
        status: "bogus_status",
      });
      assert.strictEqual(badStatus.status, 400);

      const mismatch = await httpRequest(server, "POST", `/api/widget/${WIDGET_TOKEN}/action-result`, {
        executionId: OTHER_EXECUTION_ID,
        actionId: ACTION_ID,
        status: "success",
      });
      assert.strictEqual(mismatch.status, 403);

      const badToken = await httpRequest(server, "POST", `/api/widget/${WIDGET_TOKEN}/action-result`, {
        executionId: EXECUTION_ID,
        actionId: ACTION_ID,
        status: "success",
        confirmationToken: "invalid-token",
      });
      assert.strictEqual(badToken.status, 403);

      // Valid verified callback followed by duplicate replay
      resetWorkflowStep("create_record");
      const { token } = generateActionConfirmationToken({
        userId: "public_visitor",
        projectId: PROJECT_ID,
        sessionId: SESSION_ID,
        actionId: ACTION_ID,
        actionType: "create_record",
        actionTarget: "#create-client-form",
      });
      const first = await httpRequest(server, "POST", `/api/widget/${WIDGET_TOKEN}/action-result`, {
        executionId: EXECUTION_ID,
        actionId: ACTION_ID,
        status: "success",
        tool: "create_record",
        verification: { apiObserved: true, apiStatus: 201, recordId: "cli_99" },
        confirmationToken: token,
      });
      assert.strictEqual(first.json.verified, true);
      assert.strictEqual(first.json.status, "success");

      const replay = await httpRequest(server, "POST", `/api/widget/${WIDGET_TOKEN}/action-result`, {
        executionId: EXECUTION_ID,
        actionId: ACTION_ID,
        status: "success",
        tool: "create_record",
        verification: { apiObserved: true, apiStatus: 201, recordId: "cli_99" },
        confirmationToken: token,
      });
      assert.strictEqual(replay.json.idempotentReplay, true);
    });

    // ── 3. REGRESSION TESTS ──
    await test("Regression: VerificationAgent handles navigate, shopify_create_product, and unverified workflow steps", () => {
      const va = new VerificationAgent();
      const nav = va.verifySingleResult({ tool: "navigate", route: "/clients" });
      assert.strictEqual(nav.verified, true);
      assert.strictEqual(nav.status, "SUCCEEDED");

      const prod = va.verifySingleResult({ toolExecuted: "shopify_create_product", data: { product: { id: 123 } } });
      assert.strictEqual(prod.verified, true);

      const wf = va.verifyWorkflow([
        { stepId: "s1", actionType: "create_record", status: "COMPLETED", result: {}, verification: { verified: false, status: "UNVERIFIED", reason: "No ID" } },
      ]);
      assert.strictEqual(wf.allVerified, false);
      assert.strictEqual(wf.unverifiedCount, 1);
    });
  } finally {
    server.close();
    restoreDbMocks();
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
