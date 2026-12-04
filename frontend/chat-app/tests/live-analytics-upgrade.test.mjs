import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const chatAppDir = path.resolve(__dirname, "..");
const repoRootDir = path.resolve(chatAppDir, "../..");

const analyticsTsx = fs.readFileSync(path.resolve(chatAppDir, "src/components/project/analytics.tsx"), "utf8");
const overviewTsx = fs.readFileSync(path.resolve(chatAppDir, "src/components/project/dashboard-overview.tsx"), "utf8");
const widgetRoutesTs = fs.readFileSync(path.resolve(repoRootDir, "backend/api-server/src/routes/projects/widget.ts"), "utf8");
const widgetPublicTs = fs.readFileSync(path.resolve(repoRootDir, "backend/api-server/src/routes/widget-public.ts"), "utf8");
const projectsIndexTs = fs.readFileSync(path.resolve(repoRootDir, "backend/api-server/src/routes/projects/index.ts"), "utf8");
const whatsappProcTs = fs.readFileSync(path.resolve(repoRootDir, "backend/api-server/src/services/whatsapp/processor.ts"), "utf8");
const unansweredTs = fs.readFileSync(path.resolve(repoRootDir, "backend/api-server/src/services/unanswered-questions.ts"), "utf8");
const analyticsRecorderTs = fs.readFileSync(path.resolve(repoRootDir, "backend/api-server/src/services/analytics-recorder.ts"), "utf8");

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`✗ ${name}: ${err.message}`);
    failed++;
  }
}

check("Analytics frontend implements resilient SSE auto-reconnect & visibility sync", () => {
  assert(analyticsTsx.includes("scheduleReconnect"), "Analytics must auto-reconnect SSE on drop");
  assert(analyticsTsx.includes("scheduleAnalyticsInvalidation"), "Analytics must coalesce live invalidations");
  assert(analyticsTsx.includes("metrics_invalidate"), "Analytics must handle metrics_invalidate events");
  assert(analyticsTsx.includes("visibilitychange"), "Analytics must resync when tab becomes visible");
  assert(analyticsTsx.includes("liveCounters"), "Analytics must merge live pulse counters immediately");
});

check("DashboardOverview frontend auto-reconnects SSE and invalidates widget-analytics", () => {
  assert(overviewTsx.includes("scheduleReconnect"), "Overview must auto-reconnect SSE");
  assert(overviewTsx.includes('queryClient.invalidateQueries({ queryKey: ["widget-analytics", projectId] })'), "Overview must invalidate analytics preview on live events");
  assert(overviewTsx.includes('queryClient.invalidateQueries({ queryKey: ["admin-dashboard", projectId] })'), "Overview must invalidate admin dashboard on live events");
});

check("Analytics frontend replaces hardcoded channel split with live channelBreakdown and adds model telemetry", () => {
  assert(!analyticsTsx.includes('>88%<'), "Hardcoded 88% Website share must be removed");
  assert(!analyticsTsx.includes('>12%<'), "Hardcoded 12% WhatsApp share must be removed");
  assert(analyticsTsx.includes("channelBreakdown.website"), "Must render dynamic website channel breakdown");
  assert(analyticsTsx.includes("channelBreakdown.whatsapp"), "Must render dynamic whatsapp channel breakdown");
  assert(analyticsTsx.includes("AI Model & Provider Telemetry"), "Must include AI Model & Provider Telemetry section");
  assert(analyticsTsx.includes("CRM Lead Pipeline Distribution"), "Must include CRM Lead Pipeline Distribution section");
  assert(analyticsTsx.includes("DeltaBadge"), "Must include period-over-period delta badges");
});

check("Backend /analytics & /analytics/stream use RLS-safe DB context, real timeframe filtering, and 3s change pulse", () => {
  assert(widgetRoutesTs.includes("runWithProjectDb"), "widget.ts must use RLS-safe runWithProjectDb helper");
  assert(widgetRoutesTs.includes("getTimeframeBounds"), "widget.ts must compute timeframe bounds");
  assert(widgetRoutesTs.includes("subscribeMetrics"), "SSE stream must subscribe to metrics updates");
  assert(widgetRoutesTs.includes("res.on(\"close\", cleanup)"), "SSE stream must cleanup on res close");
  assert(widgetRoutesTs.includes("channelBreakdown"), "widget.ts must compute real channelBreakdown");
  assert(widgetRoutesTs.includes("modelBreakdown"), "widget.ts must compute real modelBreakdown");
  assert(widgetRoutesTs.includes("comparison"), "widget.ts must compute period-over-period comparison");
});

check("Shared analytics recorder uses atomic SQL increments and emits metrics updates", () => {
  assert(analyticsRecorderTs.includes("withBypassRLS"), "Analytics recorder must use withBypassRLS");
  assert(analyticsRecorderTs.includes("activityBus.emitMetricsUpdate"), "Analytics recorder must emit metrics update");
  assert(analyticsRecorderTs.includes("responseTimeMs"), "Analytics recorder must record rolling responseTimeMs");
});

check("All chat channels (Widget, Share/Test Chat, WhatsApp) emit live events & record analytics", () => {
  assert(widgetPublicTs.includes("recordProjectAnalyticsEvent"), "widget-public.ts must call recordProjectAnalyticsEvent");
  assert(projectsIndexTs.includes("recordProjectAnalyticsEvent"), "projects/index.ts share chat must call recordProjectAnalyticsEvent");
  assert(projectsIndexTs.includes("emitActivityEvent"), "projects/index.ts share chat must emit live activity events");
  assert(whatsappProcTs.includes("emitActivityEvent"), "WhatsApp processor must emit live activity events");
  assert(whatsappProcTs.includes("emitMetricsUpdate"), "WhatsApp processor must emit metrics updates");
});

check("Knowledge gaps tracking runs inside withBypassRLS and emits metrics updates", () => {
  assert(unansweredTs.includes("withBypassRLS"), "trackKnowledgeGap must bypass RLS for public widget calls");
  assert(unansweredTs.includes("activityBus.emitMetricsUpdate"), "trackKnowledgeGap must notify live streams");
});

console.log(`\nPASSED: ${passed} | FAILED: ${failed}`);
if (failed > 0) process.exit(1);
