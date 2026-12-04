import { Router, Request, Response } from "express";
import { db, crypto as dbCrypto, withTenantContext, withBypassRLS } from "@workspace/db";
import {
  projects,
  projectWidgetSettings,
  projectApiKeys,
  widgetAnalytics,
  widgetLeads,
  projectContextSettings,
  chatSessions,
  messages,
  frequentQuestions,
  knowledgeGaps,
  enterpriseAuditLogs,
  messageFeedback,
  projectFeedback,
  whatsappConversations,
  whatsappMessages,
  whatsappAnalytics,
  apiLogs,
  customers,
} from "@workspace/db/schema";
import { eq, and, sql, ne, desc, gte, lt, inArray } from "drizzle-orm";
import crypto from "crypto";
import { ai } from "@workspace/integrations-gemini-ai";
import { authorizeMembership } from "../../middlewares/authorizeMembership";
import { entitlementGuard } from "../../security";
import { isDemoProjectId, getDemoWidgetSettings } from "../../services/demo-project";
import { activityBus, emitActivityEvent, ActivityItem } from "../../services/activity";
import { validateWidgetSettingsUpdate } from "../../lib/widget-settings-validator";

const router = Router({ mergeParams: true });

// Enforce project ownership/membership for all widget admin routes
router.use(authorizeMembership("viewer"));

function generateWidgetToken() {
  return crypto.randomBytes(32).toString("hex");
}

router.get("/settings", async (req: any, res: Response) => {
  const { projectId } = req.params;
  if (isDemoProjectId(projectId)) {
    return res.json(getDemoWidgetSettings());
  }
  const defaultSettings = {
    projectId,
    botName: "AI Assistant",
    welcomeMessage: "Hello 👋",
    themeColor: "#8B5CF6",
    position: "bottom-right",
    displayMode: "floating",
    inputPlaceholder: "Ask a question...",
    onlineStatus: "Online",
    appearance: {
      themeMode: "all",
      themeColor: "#8B5CF6"
    },
    allowedDomains: [],
    leadsEnabled: false,
    isEnabled: true,
    widgetToken: generateWidgetToken(),
  };

  try {
    let settings = await db.query.projectWidgetSettings.findFirst({
      where: eq(projectWidgetSettings.projectId, projectId)
    });

    if (!settings) {
      // Try to create default settings
      try {
        await db.insert(projectWidgetSettings).values(defaultSettings as any);
        settings = await db.query.projectWidgetSettings.findFirst({
          where: eq(projectWidgetSettings.projectId, projectId)
        });
      } catch (insertError: any) {
        // Migration might be missing or DB error
        req.log.error(insertError, `Failed to insert default widget settings for project ${projectId}`);
        return res.json(defaultSettings);
      }
    }

    const responseSettings = settings || defaultSettings;
    return res.json({
      ...responseSettings,
      contactSharingPolicy: (responseSettings as any)?.appearance?.contactSharingPolicy || {},
    });
  } catch (error: any) {
    // If table doesn't exist or DB is down
    const queryError = error.message;
    const tableExists = !queryError.includes("does not exist");
    req.log.error({ tableExists, projectId, err: error }, `Failed to fetch widget settings for project ${projectId}`);
    // Never return 500 for first-time projects. Use safe defaults.
    return res.json(defaultSettings);
  }
});

router.put("/settings", async (req: any, res: Response): Promise<any> => {
  const { projectId } = req.params;
  if (isDemoProjectId(projectId)) {
    return res.status(403).json({ error: "Demo project settings cannot be modified." });
  }

  const validation = validateWidgetSettingsUpdate(req.body);
  if (!validation.success) {
    const firstIssue = validation.error.issues[0];
    return res.status(400).json({
      error: firstIssue ? `${firstIssue.path.join(".") || "settings"}: ${firstIssue.message}` : "Invalid widget settings payload",
      issues: validation.error.issues,
    });
  }

  const updates = validation.data;

  try {
    const existing = await db.query.projectWidgetSettings.findFirst({
      where: eq(projectWidgetSettings.projectId, projectId)
    });

    const VALID_CONTACT_MODES = new Set(["follow_prompt", "always", "on_request", "never"]);
    const VALID_CONTACT_CHANNELS = ["whatsapp", "phone", "email", "telegram", "address"] as const;

    let mergedAppearance = updates.appearance !== undefined
      ? { ...(existing?.appearance || {}), ...(updates.appearance || {}) }
      : (existing?.appearance ? { ...existing.appearance } : undefined);

    if (updates.contactSharingPolicy && typeof updates.contactSharingPolicy === "object") {
      const sanitizedPolicy: Record<string, string> = {};
      for (const ch of VALID_CONTACT_CHANNELS) {
        const mode = updates.contactSharingPolicy[ch];
        if (mode !== undefined) {
          if (!VALID_CONTACT_MODES.has(mode)) {
            return res.status(400).json({ error: `Invalid contactSharingPolicy mode for ${ch}: ${mode}` });
          }
          sanitizedPolicy[ch] = mode;
        }
      }
      mergedAppearance = { ...(mergedAppearance || {}), contactSharingPolicy: sanitizedPolicy };
    }

    let sanitizedHandoffLinks = updates.humanHandoffLinks;
    if (sanitizedHandoffLinks && typeof sanitizedHandoffLinks === "object") {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(sanitizedHandoffLinks)) {
        if (typeof v === "string") {
          const trimmed = v.trim();
          if (trimmed) {
            if (k === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
              return res.status(400).json({ error: "Invalid support email format in Public Contact Details." });
            }
            cleaned[k] = trimmed;
          }
        }
      }
      sanitizedHandoffLinks = cleaned;
    }

    const safeUpdates = {
      botName: updates.botName,
      botAvatar: updates.botAvatar,
      welcomeMessage: updates.welcomeMessage,
      themeColor: updates.themeColor,
      position: updates.position,
      displayMode: updates.displayMode,
      customContainerId: updates.customContainerId,
      allowedDomains: updates.allowedDomains,
      customCss: updates.customCss,
      inputPlaceholder: updates.inputPlaceholder,
      onlineStatus: updates.onlineStatus,
      appearance: mergedAppearance,
      leadsEnabled: updates.leadsEnabled,
      humanHandoffLinks: sanitizedHandoffLinks,
      isEnabled: updates.isEnabled,
    };

    // Remove undefined values
    Object.keys(safeUpdates).forEach(key => {
      if ((safeUpdates as any)[key] === undefined) {
        delete (safeUpdates as any)[key];
      }
    });

    // Server-side guard: reject non-CSS content from being saved to customCss
    if (typeof safeUpdates.customCss === "string" && safeUpdates.customCss.trim() && looksLikeNonCSS(safeUpdates.customCss)) {
      req.log.warn(`Blocked non-CSS content from being saved to customCss for project ${projectId}`);
      safeUpdates.customCss = "";
    }

    if (!existing) {
      const defaultSettings = {
        projectId,
        botName: safeUpdates.botName || "AI Assistant",
        botAvatar: safeUpdates.botAvatar ?? null,
        welcomeMessage: safeUpdates.welcomeMessage || "Hello 👋",
        themeColor: safeUpdates.themeColor || "#8B5CF6",
        position: safeUpdates.position || "bottom-right",
        displayMode: safeUpdates.displayMode || "floating",
        allowedDomains: safeUpdates.allowedDomains || [],
        customCss: safeUpdates.customCss,
        customContainerId: safeUpdates.customContainerId,
        inputPlaceholder: safeUpdates.inputPlaceholder || "Ask a question...",
        onlineStatus: safeUpdates.onlineStatus || "Online",
        appearance: safeUpdates.appearance || { themeMode: "all" },
        humanHandoffLinks: safeUpdates.humanHandoffLinks || {},
        leadsEnabled: safeUpdates.leadsEnabled || false,
        isEnabled: safeUpdates.isEnabled ?? true,
        widgetToken: generateWidgetToken(),
      };
      await db.insert(projectWidgetSettings).values(defaultSettings as any);
    } else {
      await db.update(projectWidgetSettings)
        .set({
          ...safeUpdates,
          updatedAt: new Date()
        })
        .where(eq(projectWidgetSettings.projectId, projectId));
    }

    const newSettings = await db.query.projectWidgetSettings.findFirst({
      where: eq(projectWidgetSettings.projectId, projectId)
    });
    
    return res.json({
      ...newSettings,
      contactSharingPolicy: (newSettings as any)?.appearance?.contactSharingPolicy || {},
    });
  } catch (error) {
    req.log.error(error, "Failed to update widget settings");
    return res.status(500).json({ error: "Failed to update widget settings" });
  }
});

// API Keys routes for project
router.get("/api-keys", async (req: any, res: Response): Promise<void> => {
  const { projectId } = req.params;
  if (isDemoProjectId(projectId)) {
    res.json([]);
    return;
  }
  try {
    const keys = await db
      .select({
        id: projectApiKeys.id,
        name: projectApiKeys.name,
        provider: projectApiKeys.provider,
        maskedKey: projectApiKeys.maskedKey,
        model: projectApiKeys.model,
        isPrimary: projectApiKeys.isPrimary,
        isEnabled: projectApiKeys.isEnabled,
        status: projectApiKeys.status,
        lastSuccess: projectApiKeys.lastSuccess,
        lastFailure: projectApiKeys.lastFailure,
        failureReason: projectApiKeys.failureReason,
        cooldownUntil: projectApiKeys.cooldownUntil,
        createdAt: projectApiKeys.createdAt,
      })
      .from(projectApiKeys)
      .where(eq(projectApiKeys.projectId, projectId));
    
    const now = Date.now();
    const safeKeys = keys.map(k => ({
      id: k.id,
      name: k.name,
      provider: k.provider,
      maskedKey: k.maskedKey,
      model: k.model,
      isPrimary: k.isPrimary,
      isEnabled: k.isEnabled,
      status: k.status,
      lastSuccess: k.lastSuccess,
      lastFailure: k.lastFailure,
      failureReason: k.failureReason,
      cooldownRemaining: k.cooldownUntil && k.cooldownUntil.getTime() > now ? Math.ceil((k.cooldownUntil.getTime() - now) / 60000) : 0,
      createdAt: k.createdAt,
    }));
    
    res.json(safeKeys);
  } catch (error: any) {
    req.log.error({ projectId, err: error }, "Failed to fetch project keys");
    res.status(500).json({ error: "Failed to fetch project keys" });
  }
});

import { ProviderVerifier } from "../../services/provider-verifier";
import { updateKeyStats } from "../../services/api-health";

router.post("/api-keys", async (req: any, res: Response) => {
  const { projectId } = req.params;
  const { apiKey, name } = req.body;

  if (!apiKey) {
    return res.status(400).json({ error: "API Key is required" });
  }

  try {
    // Detect provider and fetch models automatically
    const verified = await ProviderVerifier.verifyAndFetchModels(apiKey);
    
    // Basic masking (e.g., sk-12...abcd)
    let maskedKey = apiKey.substring(0, 5) + "..." + apiKey.substring(apiKey.length - 4);
    if (verified.provider === "gemini") {
      maskedKey = `AIza****${apiKey.slice(-4)}`;
    }

    // In real implementation, encrypt this with KMS or env secret
    const encryptedKey = dbCrypto.encrypt(apiKey);

    const existingKeys = await db.query.projectApiKeys.findMany({
      where: eq(projectApiKeys.projectId, projectId)
    });

    // Duplicate detection
    const isDuplicate = existingKeys.some(k => {
      try {
        return dbCrypto.decrypt(k.encryptedKey) === apiKey;
      } catch { return false; }
    });
    if (isDuplicate) return res.status(409).json({ error: "This API key already exists for this project." });

    await db.insert(projectApiKeys).values({
      projectId,
      name: name || `${verified.provider.toUpperCase()} Key ${existingKeys.length + 1}`,
      provider: verified.provider,
      encryptedKey,
      maskedKey,
      model: verified.defaultModel,
      availableModels: verified.models,
      isEnabled: true,
      isPrimary: existingKeys.length === 0,
      status: "HEALTHY",
      lastSuccess: new Date(),
    } as any);

    return res.json({ success: true, provider: verified.provider, model: verified.defaultModel });
  } catch (error: any) {
    req.log.error(error, "Failed to add project API key");
    return res.status(400).json({ error: error.message || "Failed to verify or add project key" });
  }
});

router.put("/api-keys/:keyId", async (req: any, res: Response): Promise<any> => {
  const { projectId, keyId } = req.params;
  const { model, name, apiKey } = req.body;
  try {
    const existing = await db.query.projectApiKeys.findFirst({
      where: and(eq(projectApiKeys.id, keyId as any), eq(projectApiKeys.projectId, projectId))
    });
    if (!existing) {
      return res.status(404).json({ error: "Key not found" });
    }

    let updateData: any = {};
    if (name) updateData.name = name;

    // Validate if the model is in availableModels
    if (model) {
      if (existing.availableModels && Array.isArray(existing.availableModels)) {
        if (!existing.availableModels.includes(model)) {
          res.status(400).json({ error: `Model ${model} is not supported by this API key.` });
          return;
        }
      }
      updateData.model = model;
    }

    if (apiKey) {
      try {
        const verified = await ProviderVerifier.verifyAndFetchModels(apiKey, existing.provider);
        updateData.encryptedKey = dbCrypto.encrypt(apiKey);
        let maskedKey = apiKey.substring(0, 5) + "..." + apiKey.substring(apiKey.length - 4);
        if (verified.provider === "gemini") {
          maskedKey = `AIza****${apiKey.slice(-4)}`;
        }
        updateData.maskedKey = maskedKey;
        updateData.status = "HEALTHY";
        updateData.lastSuccess = new Date();
        updateData.isEnabled = true;
        updateData.failureReason = null;
        updateData.cooldownUntil = null;
        updateData.provider = verified.provider;
        updateData.model = verified.defaultModel;
        updateData.availableModels = verified.models;
      } catch (e: any) {
        return res.status(400).json({ error: e.message || "Failed to verify replacement API key" });
      }
    }

    await db.update(projectApiKeys).set(updateData).where(and(
      eq(projectApiKeys.id, keyId as any),
      eq(projectApiKeys.projectId, projectId)
    ));
    res.json({ success: true, message: "Project API key updated successfully." });
  } catch (error) {
    res.status(500).json({ error: "Failed to update project key" });
  }
});

router.delete("/api-keys/:keyId", async (req: any, res: Response) => {
  const { projectId, keyId } = req.params;
  try {
    await db.delete(projectApiKeys).where(and(
      eq(projectApiKeys.id, keyId as any),
      eq(projectApiKeys.projectId, projectId)
    ));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: "Failed to delete project key" });
  }
});

// The provider verifier is imported at the top of the file

router.post("/api-keys/:keyId/verify", async (req: any, res: Response) => {
  const { projectId, keyId } = req.params;
  try {
    const key = await db.query.projectApiKeys.findFirst({
      where: and(eq(projectApiKeys.id, keyId as any), eq(projectApiKeys.projectId, projectId))
    });
    if (!key) return res.status(404).json({ error: "Key not found" });

    const decryptedKey = dbCrypto.decrypt(key.encryptedKey);
    const startTime = Date.now();

    const keyObj = {
      id: key.id,
      type: 'project' as const,
      provider: key.provider,
      rawDbKey: key
    };

    try {
      const verified = await ProviderVerifier.verifyAndFetchModels(decryptedKey, key.provider);
      const latencyMs = Date.now() - startTime;

      await updateKeyStats({
        key: keyObj,
        success: true,
        latencyMs,
        status: "HEALTHY",
        model: verified.defaultModel || "unknown"
      });
      
      if (verified.models && verified.models.length > 0) {
        await db.update(projectApiKeys).set({ availableModels: verified.models }).where(eq(projectApiKeys.id, key.id as any));
      }

      return res.json({ success: true, models: verified.models, defaultModel: verified.defaultModel });
    } catch (e: any) {
      const latencyMs = Date.now() - startTime;
      await updateKeyStats({
        key: keyObj,
        success: false,
        latencyMs,
        status: "INVALID_API_KEY",
        error: e,
        model: "unknown"
      });
      return res.status(400).json({ error: e.message || "Failed to verify API key" });
    }
  } catch (err: any) {
    return res.status(500).json({ error: "Failed to verify API key" });
  }
});

router.post("/api-keys/:keyId/test", async (req: any, res: Response) => {
  const { projectId, keyId } = req.params;
  try {
    const existing = await db.query.projectApiKeys.findFirst({
      where: and(eq(projectApiKeys.id, keyId as any), eq(projectApiKeys.projectId, projectId))
    });
    if (!existing) return res.status(404).json({ error: "Key not found" });

    const decryptedKey = dbCrypto.decrypt(existing.encryptedKey);
    if (!decryptedKey) {
      return res.status(422).json({
        error: "Unable to decrypt stored API key. Please verify that the correct ENCRYPTION_KEY is configured on the server.",
        code: "DECRYPTION_FAILED"
      });
    }
    
    try {
      const verified = await ProviderVerifier.verifyAndFetchModels(decryptedKey, existing.provider);
      await db.update(projectApiKeys).set({ 
        status: "HEALTHY", 
        isEnabled: true, 
        lastSuccess: new Date(), 
        failureReason: null,
        availableModels: verified.models // auto update models on test
      }).where(eq(projectApiKeys.id, keyId as any));
      return res.json({ status: "Healthy", models: verified.models });
    } catch (e: any) {
      const msg = e.message || "Invalid API key";
      if (msg.toLowerCase().includes("quota") || msg.toLowerCase().includes("429")) {
        await db.update(projectApiKeys).set({ status: "QUOTA_EXCEEDED", failureReason: msg }).where(eq(projectApiKeys.id, keyId as any));
        return res.json({ status: "Quota Exceeded" });
      } else {
        await db.update(projectApiKeys).set({ status: "INVALID", isEnabled: false, failureReason: msg }).where(eq(projectApiKeys.id, keyId as any));
        return res.json({ status: "Invalid" });
      }
    }
  } catch (err: any) {
    return res.status(500).json({ error: "Failed to test API key" });
  }
});

router.patch("/api-keys/:keyId/enable", async (req: any, res: Response) => {
  const { projectId, keyId } = req.params;
  try {
    await db.update(projectApiKeys).set({ isEnabled: true, status: "HEALTHY", failureReason: null }).where(and(eq(projectApiKeys.id, keyId as any), eq(projectApiKeys.projectId, projectId)));
    res.json({ success: true, message: "Key enabled." });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to enable API key" });
  }
});

router.patch("/api-keys/:keyId/disable", async (req: any, res: Response) => {
  const { projectId, keyId } = req.params;
  try {
    await db.update(projectApiKeys).set({ isEnabled: false, status: "DISABLED" }).where(and(eq(projectApiKeys.id, keyId as any), eq(projectApiKeys.projectId, projectId)));
    res.json({ success: true, message: "Key disabled." });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to disable API key" });
  }
});

router.post("/api-keys/:keyId/reset-cooldown", async (req: any, res: Response) => {
  const { projectId, keyId } = req.params;
  try {
    await db.update(projectApiKeys).set({
      cooldownUntil: null,
      status: "HEALTHY",
      failureReason: null
    }).where(and(eq(projectApiKeys.id, keyId as any), eq(projectApiKeys.projectId, projectId)));
    res.json({ success: true, message: "Cooldown cleared successfully." });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to clear cooldown" });
  }
});

router.patch("/api-keys/:keyId/primary", async (req: any, res: Response) => {
  const { projectId, keyId } = req.params;
  try {
    // Set all others to false
    await db.update(projectApiKeys).set({ isPrimary: false }).where(and(eq(projectApiKeys.projectId, projectId), ne(projectApiKeys.id, keyId as any)));
    // Set target to true
    await db.update(projectApiKeys).set({ isPrimary: true }).where(and(eq(projectApiKeys.projectId, projectId), eq(projectApiKeys.id, keyId as any)));
    
    res.json({ success: true, message: "Primary key updated." });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to update primary key" });
  }
});

// RLS-safe project database runner
async function runWithProjectDb<T>(req: any, projectId: string, fn: (tx: any) => Promise<T>): Promise<T> {
  const orgId = req?.organizationId;
  if (orgId && typeof orgId === "string" && orgId.trim()) {
    return await withTenantContext(orgId, fn);
  }
  const [proj] = await withBypassRLS(async (tx: any) => {
    return await tx
      .select({ organizationId: projects.organizationId })
      .from(projects)
      .where(eq(projects.id, projectId as any))
      .limit(1);
  });
  if (proj?.organizationId) {
    return await withTenantContext(proj.organizationId, fn);
  }
  return await withBypassRLS(fn);
}

function getTimeframeBounds(timeframe: string): {
  currentStart: Date | null;
  prevStart: Date | null;
  prevEnd: Date | null;
  daysCount: number;
} {
  const now = new Date();
  if (timeframe === "24h") {
    const currentStart = new Date(now.getTime() - 24 * 3600 * 1000);
    const prevStart = new Date(now.getTime() - 48 * 3600 * 1000);
    return { currentStart, prevStart, prevEnd: currentStart, daysCount: 1 };
  }
  if (timeframe === "30d" || timeframe === "90d" || timeframe === "7d") {
    const daysCount = timeframe === "30d" ? 30 : timeframe === "90d" ? 90 : 7;
    const currentStart = new Date(now);
    currentStart.setUTCHours(0, 0, 0, 0);
    currentStart.setUTCDate(currentStart.getUTCDate() - (daysCount - 1));
    const prevStart = new Date(currentStart);
    prevStart.setUTCDate(prevStart.getUTCDate() - daysCount);
    return { currentStart, prevStart, prevEnd: currentStart, daysCount };
  }
  return { currentStart: null, prevStart: null, prevEnd: null, daysCount: 60 };
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0 && current <= 0) return 0;
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

// Upgraded Analytics Endpoint
/**
 * GET /projects/:projectId/widget/analytics/stream
 * Real-time SSE Live Activity & Analytics Stream for the Chatbot Analytics screen
 */
router.get("/analytics/stream", async (req: any, res: Response): Promise<any> => {
  const { projectId } = req.params;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof (res as any).flushHeaders === "function") {
    (res as any).flushHeaders();
  }

  const writeSse = (payload: any) => {
    if (res.writableEnded) return;
    try {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      if (typeof (res as any).flush === "function") (res as any).flush();
    } catch {
      // client connection closed
    }
  };

  // Initial connection handshake
  writeSse({ type: "connected", projectId, timestamp: new Date().toISOString() });

  // Subscribe to real-time events for this authorized project
  const unsubscribeActivity = activityBus.subscribe(projectId, (event: ActivityItem) => {
    writeSse({ type: "activity", data: event, timestamp: new Date().toISOString() });
  });

  // Subscribe to metrics invalidation notifications (e.g. FAQ, gap, analytics upsert, lead update)
  const unsubscribeMetrics = activityBus.subscribeMetrics(projectId, (payload) => {
    writeSse({ type: "metrics_invalidate", reason: payload.reason, timestamp: payload.timestamp });
  });

  // Keepalive ping every 15s to keep proxy connections alive
  const keepalive = setInterval(() => {
    if (res.writableEnded) {
      clearInterval(keepalive);
      return;
    }
    try {
      res.write(`: keepalive\n\n`);
    } catch {
      clearInterval(keepalive);
    }
  }, 15000);

  let lastCountersSignature = "";
  let lastPulseAt = 0;

  // Periodic live pulse & delta check every 3 seconds
  const pulseInterval = setInterval(async () => {
    if (res.writableEnded) {
      clearInterval(pulseInterval);
      return;
    }
    try {
      if (isDemoProjectId(projectId)) {
        writeSse({
          type: "pulse",
          activeNow: 4,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const counters = await runWithProjectDb(req, projectId, async (tx: any) => {
        const activeCutoff = new Date(Date.now() - 15 * 60 * 1000);
        const [activeSessionsRes] = await tx.select({
          count: sql<number>`count(distinct ${chatSessions.id})`.mapWith(Number)
        })
        .from(chatSessions)
        .where(and(
          eq(chatSessions.projectId, projectId as any),
          sql`(${chatSessions.createdAt} >= ${activeCutoff} OR EXISTS (
            SELECT 1 FROM ${messages} 
            WHERE ${messages.sessionId} = ${chatSessions.id} 
            AND ${messages.createdAt} >= ${activeCutoff}
          ))`,
          sql`(${chatSessions.expiresAt} IS NULL OR ${chatSessions.expiresAt} > now())`
        ));

        const [convRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(chatSessions)
          .where(eq(chatSessions.projectId, projectId as any));

        const [msgRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(messages)
          .innerJoin(chatSessions, eq(messages.sessionId, chatSessions.id))
          .where(eq(chatSessions.projectId, projectId as any));

        const [leadRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(widgetLeads)
          .where(eq(widgetLeads.projectId, projectId as any));

        const [waMsgRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(whatsappMessages)
          .where(eq(whatsappMessages.projectId, projectId as any));

        const [gapRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(knowledgeGaps)
          .where(and(eq(knowledgeGaps.projectId, projectId as any), eq(knowledgeGaps.isResolved, false)));

        return {
          activeNow: activeSessionsRes?.count || 0,
          totalSessions: convRes?.count || 0,
          totalMsgs: (msgRes?.count || 0) + (waMsgRes?.count || 0),
          totalLeads: leadRes?.count || 0,
          unresolvedGaps: gapRes?.count || 0,
        };
      });

      const sig = `${counters.activeNow}:${counters.totalSessions}:${counters.totalMsgs}:${counters.totalLeads}:${counters.unresolvedGaps}`;
      const changed = lastCountersSignature !== "" && sig !== lastCountersSignature;
      const nowMs = Date.now();

      if (lastCountersSignature === "" || changed || nowMs - lastPulseAt >= 9000) {
        lastCountersSignature = sig;
        lastPulseAt = nowMs;
        writeSse({
          type: "pulse",
          activeNow: counters.activeNow,
          changed,
          counters,
          timestamp: new Date().toISOString(),
        });
      }
    } catch {
      // ignore transient DB errors on pulse
    }
  }, 3000);

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    unsubscribeActivity();
    unsubscribeMetrics();
    clearInterval(keepalive);
    clearInterval(pulseInterval);
  };

  res.on("close", cleanup);
  req.on("close", cleanup);
});

router.get("/analytics", async (req: any, res: Response): Promise<any> => {
  const { projectId } = req.params;
  const timeframe = (req.query.timeframe as string) || "7d"; // 24h, 7d, 30d, 90d, all

  // Demo Project Mode Handling
  if (isDemoProjectId(projectId)) {
    const demoDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const timeSeries = demoDays.map((d, i) => ({
      date: d,
      rawDate: new Date(Date.now() - (6 - i) * 86400000).toISOString().split("T")[0],
      conversations: 42 + i * 6,
      messages: 198 + i * 28,
      uniqueVisitors: 68 + i * 8,
      leads: 3 + (i % 3),
      tokenUsage: 78000 + i * 11000,
      aiCost: Number(((78000 + i * 11000) * 0.00000015).toFixed(4)),
      responseTimeMs: 380 + (i % 3) * 20,
    }));

    const demoFeedback = [
      { id: "demo-fb-1", category: "AI_RESPONSE_LIKE", comment: "Instant and accurate answer regarding digital transformation offerings.", createdAt: new Date(Date.now() - 3600000).toISOString() },
      { id: "demo-fb-2", category: "SUGGESTION", comment: "Would love a direct WhatsApp booking link right in the chatbot window.", createdAt: new Date(Date.now() - 7200000).toISOString() },
      { id: "demo-fb-3", category: "AI_RESPONSE_LIKE", comment: "Very helpful overview of corporate AI security practices.", createdAt: new Date(Date.now() - 14400000).toISOString() }
    ];

    const demoRecentActivity = [
      { id: "act-1", type: "lead", title: "Lead Captured: Sarah Connor", detail: "sarah@cyberdyne.com • Cyberdyne Systems", timestamp: new Date().toISOString() },
      { id: "act-2", type: "message", title: "Incoming Visitor Query", detail: "What are your enterprise AI automation consulting packages?", timestamp: new Date(Date.now() - 120000).toISOString() },
      { id: "act-3", type: "ai_response", title: "AI Assistant Response", detail: "Apex Dynamics provides end-to-end AI advisory and custom model deployment...", timestamp: new Date(Date.now() - 110000).toISOString() },
      { id: "act-4", type: "lead", title: "High-Intent Lead: Marcus Wright", detail: "marcus@resistance.org • +1 (555) 019-2834", timestamp: new Date(Date.now() - 3600000).toISOString() },
      { id: "act-5", type: "tool_execution", title: "Tool Executed: Calendar Booking Sync", detail: "Status: COMPLETED • Lead ID #24", timestamp: new Date(Date.now() - 5400000).toISOString() }
    ];

    const demoLeads = [
      { id: "demo-lead-1", name: "Sarah Connor", email: "sarah@cyberdyne.com", phone: "+1 (555) 019-8234", company: "Cyberdyne Systems", status: "QUALIFIED", score: "HIGH", scoreValue: 92, userIntent: "pricing", notes: "Interested in enterprise AI workflow automation. Requested quote.", createdAt: new Date().toISOString() },
      { id: "demo-lead-2", name: "Marcus Wright", email: "marcus@resistance.org", phone: "+1 (555) 019-2834", company: "Resistance Media", status: "CONTACTED", score: "HIGH", scoreValue: 88, userIntent: "demo", notes: "Requested product walkthrough for corporate migration.", createdAt: new Date(Date.now() - 86400000).toISOString() },
      { id: "demo-lead-3", name: "Elena Rostova", email: "elena@vanguard.io", phone: "+44 20 7946 0912", company: "Vanguard Tech", status: "NEW", score: "MEDIUM", scoreValue: 65, userIntent: "sales", notes: "Exploring custom chatbot deployment on corporate intranet.", createdAt: new Date(Date.now() - 172800000).toISOString() },
      { id: "demo-lead-4", name: "David Kim", email: "dkim@quantum.kr", phone: null, company: "Quantum Labs", status: "CONVERTED", score: "HIGH", scoreValue: 95, userIntent: "purchase", notes: "Closed annual enterprise license.", createdAt: new Date(Date.now() - 259200000).toISOString() }
    ];

    const demoPeakHours = Array.from({ length: 24 }, (_, h) => ({
      hour: `${h.toString().padStart(2, "0")}:00`,
      hourNum: h,
      messages: [12, 5, 2, 1, 0, 2, 8, 25, 48, 72, 85, 94, 88, 92, 104, 98, 86, 74, 62, 54, 42, 35, 24, 18][h] || 0
    }));

    return res.json({
      totalConversations: 342,
      totalMessages: 1840,
      uniqueVisitors: 1240,
      tokenUsage: 588800,
      aiCost: "0.0883",
      avgResponseTimeMs: 395,
      p95ResponseTimeMs: 740,
      activeUsersNow: 4,
      summary: {
        totalConversations: 342,
        totalMessages: 1840,
        uniqueVisitors: 1240,
        tokenUsage: 588800,
        promptTokens: 382720,
        completionTokens: 206080,
        aiCost: "0.0883",
        avgResponseTimeMs: 395,
        p95ResponseTimeMs: 740,
        capturedLeads: 28,
        leadsInWindow: 28,
        highIntentLeads: 12,
        conversionRate: "2.3",
        avgMessagesPerConv: "5.4",
        activeToday: 38,
        activeNow: 4,
        satisfactionRate: 98,
        resolutionRate: 96,
        pipeline: { NEW: 12, CONTACTED: 8, QUALIFIED: 5, CONVERTED: 3, LOST: 0 },
        intents: { pricing: 12, demo: 8, sales: 5, support: 2, general: 1 }
      },
      comparison: {
        conversationsDeltaPct: 18.4,
        messagesDeltaPct: 22.1,
        leadsDeltaPct: 14.3,
        visitorsDeltaPct: 15.8,
      },
      channelBreakdown: {
        website: { messages: 1620, conversations: 302, percentage: 88 },
        whatsapp: { messages: 220, conversations: 40, percentage: 12 },
      },
      modelBreakdown: [
        { provider: "gemini", model: "gemini-2.5-flash", requests: 890, successRate: 99.4, avgLatencyMs: 395, totalTokens: 588800, cost: "0.0883" }
      ],
      timeframe,
      timeSeries,
      topQuestions: [
        { id: "demo-fq-1", questionText: "What are your enterprise consulting rates?", count: 48, category: "Pricing" },
        { id: "demo-fq-2", questionText: "How do you integrate with corporate databases?", count: 35, category: "Integration" },
        { id: "demo-fq-3", questionText: "Can the AI handle customer support in multiple languages?", count: 29, category: "Capabilities" },
        { id: "demo-fq-4", questionText: "Is client training data kept private and SOC2 compliant?", count: 24, category: "Security" },
        { id: "demo-fq-5", questionText: "What is your onboarding and rollout timeline?", count: 18, category: "Onboarding" }
      ],
      unansweredQuestions: [
        { id: "demo-gap-1", questionText: "Do you have on-premise air-gapped GPU server deployments?", askedCount: 3, isResolved: false, reason: "Specific infrastructure detail missing" },
        { id: "demo-gap-2", questionText: "What are your custom SLA refund terms?", askedCount: 2, isResolved: true, reason: "Legal policy query" }
      ],
      recentActivity: demoRecentActivity,
      leads: demoLeads,
      feedback: demoFeedback,
      csat: { score: 98, hasFeedback: true, totalLikes: 78, totalDislikes: 2, totalFeedback: 80 },
      resolutionRate: 96,
      pipeline: { NEW: 12, CONTACTED: 8, QUALIFIED: 5, CONVERTED: 3, LOST: 0 },
      intentDistribution: { pricing: 12, demo: 8, sales: 5, support: 2, general: 1 },
      peakHours: demoPeakHours,
      conversionFunnel: [
        { stage: "Website Visitors", count: 1240, dropoff: "100%" },
        { stage: "Started Chats", count: 342, dropoff: "27.6%" },
        { stage: "Engaged Conversations", count: 285, dropoff: "83.3%" },
        { stage: "Captured Leads", count: 28, dropoff: "9.8%" },
        { stage: "High-Intent Deals", count: 12, dropoff: "42.9%" },
        { stage: "Converted Customers", count: 3, dropoff: "25.0%" }
      ]
    });
  }

  try {
    const { currentStart, prevStart, prevEnd, daysCount } = getTimeframeBounds(timeframe);

    const payload = await runWithProjectDb(req, projectId, async (tx: any) => {
      const dateWhere = (col: any) =>
        currentStart ? and(eq(col.projectId, projectId as any), gte(col.date ?? col.createdAt, currentStart)) : eq(col.projectId, projectId as any);

      // 1. Aggregate widgetAnalytics within timeframe
      const analyticsRows = await tx.select({
        totalConversations: sql<number>`coalesce(sum(${widgetAnalytics.conversations}), 0)`.mapWith(Number),
        totalMessages: sql<number>`coalesce(sum(${widgetAnalytics.messages}), 0)`.mapWith(Number),
        uniqueVisitors: sql<number>`coalesce(sum(${widgetAnalytics.uniqueVisitors}), 0)`.mapWith(Number),
        tokenUsage: sql<number>`coalesce(sum(${widgetAnalytics.tokenUsage}), 0)`.mapWith(Number),
        avgResponseTimeMs: sql<number>`coalesce(avg(nullif(${widgetAnalytics.responseTimeMs}, 0)), 0)`.mapWith(Number),
      })
      .from(widgetAnalytics)
      .where(
        currentStart
          ? and(eq(widgetAnalytics.projectId, projectId as any), gte(widgetAnalytics.date, currentStart))
          : eq(widgetAnalytics.projectId, projectId as any)
      );

      // 2. Real web session & message counts in timeframe
      const [webSessionCountRes] = await tx.select({
        count: sql<number>`count(*)`.mapWith(Number),
        distinctCustomers: sql<number>`count(distinct ${chatSessions.customerId})`.mapWith(Number),
        anonSessions: sql<number>`count(*) filter (where ${chatSessions.customerId} is null)`.mapWith(Number),
      })
      .from(chatSessions)
      .where(
        currentStart
          ? and(eq(chatSessions.projectId, projectId as any), gte(chatSessions.createdAt, currentStart))
          : eq(chatSessions.projectId, projectId as any)
      );

      const [webMessageCountRes] = await tx.select({
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(messages)
      .innerJoin(chatSessions, eq(messages.sessionId, chatSessions.id))
      .where(
        currentStart
          ? and(eq(chatSessions.projectId, projectId as any), gte(messages.createdAt, currentStart))
          : eq(chatSessions.projectId, projectId as any)
      );

      // 3. Real WhatsApp conversation & message counts in timeframe
      let waConversationsCount = 0;
      let waMessagesCount = 0;
      let waAvgLatencyMs = 0;
      try {
        const [waConvRes] = await tx.select({
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(whatsappConversations)
        .where(
          currentStart
            ? and(eq(whatsappConversations.projectId, projectId as any), gte(whatsappConversations.createdAt, currentStart))
            : eq(whatsappConversations.projectId, projectId as any)
        );

        const [waMsgRes] = await tx.select({
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(whatsappMessages)
        .where(
          currentStart
            ? and(eq(whatsappMessages.projectId, projectId as any), gte(whatsappMessages.createdAt, currentStart))
            : eq(whatsappMessages.projectId, projectId as any)
        );

        const [waAnalyticsRes] = await tx.select({
          avgLatency: sql<number>`coalesce(avg(nullif(${whatsappAnalytics.averageResponseTimeMs}, 0)), 0)`.mapWith(Number),
        })
        .from(whatsappAnalytics)
        .where(
          currentStart
            ? and(eq(whatsappAnalytics.projectId, projectId as any), gte(whatsappAnalytics.date, currentStart))
            : eq(whatsappAnalytics.projectId, projectId as any)
        );

        waConversationsCount = waConvRes?.count || 0;
        waMessagesCount = waMsgRes?.count || 0;
        waAvgLatencyMs = Math.round(waAnalyticsRes?.avgLatency || 0);
      } catch {
        // WhatsApp tables optional/empty
      }

      // 4. Real API Logs telemetry (latency, p95, tokens, cost, model breakdown)
      let apiLogsTotalTokens = 0;
      let apiLogsPromptTokens = 0;
      let apiLogsCompletionTokens = 0;
      let apiLogsCost = 0;
      let apiLogsAvgLatencyMs = 0;
      let p95ResponseTimeMs = 0;
      let modelBreakdown: Array<{
        provider: string;
        model: string;
        requests: number;
        successRate: number;
        avgLatencyMs: number;
        totalTokens: number;
        cost: string;
      }> = [];

      try {
        const apiCond = currentStart
          ? and(eq(apiLogs.projectId, projectId as any), gte(apiLogs.createdAt, currentStart))
          : eq(apiLogs.projectId, projectId as any);

        const [apiAgg] = await tx.select({
          requests: sql<number>`count(*)`.mapWith(Number),
          avgLatency: sql<number>`coalesce(avg(nullif(${apiLogs.latencyMs}, 0)), 0)`.mapWith(Number),
          p95Latency: sql<number>`coalesce(percentile_cont(0.95) within group (order by ${apiLogs.latencyMs}) filter (where ${apiLogs.latencyMs} > 0), 0)`.mapWith(Number),
          promptTokens: sql<number>`coalesce(sum(${apiLogs.promptTokens}), 0)`.mapWith(Number),
          completionTokens: sql<number>`coalesce(sum(${apiLogs.completionTokens}), 0)`.mapWith(Number),
          totalTokens: sql<number>`coalesce(sum(${apiLogs.totalTokens}), 0)`.mapWith(Number),
        })
        .from(apiLogs)
        .where(apiCond);

        apiLogsPromptTokens = apiAgg?.promptTokens || 0;
        apiLogsCompletionTokens = apiAgg?.completionTokens || 0;
        apiLogsTotalTokens = apiAgg?.totalTokens || 0;
        apiLogsAvgLatencyMs = Math.round(apiAgg?.avgLatency || 0);
        p95ResponseTimeMs = Math.round(apiAgg?.p95Latency || 0);

        const modelRows = await tx.select({
          provider: apiLogs.provider,
          model: apiLogs.model,
          requests: sql<number>`count(*)`.mapWith(Number),
          successCount: sql<number>`count(*) filter (where ${apiLogs.success} = true)`.mapWith(Number),
          avgLatency: sql<number>`coalesce(avg(nullif(${apiLogs.latencyMs}, 0)), 0)`.mapWith(Number),
          totalTokens: sql<number>`coalesce(sum(${apiLogs.totalTokens}), 0)`.mapWith(Number),
        })
        .from(apiLogs)
        .where(apiCond)
        .groupBy(apiLogs.provider, apiLogs.model)
        .orderBy(desc(sql`count(*)`))
        .limit(8);

        modelBreakdown = modelRows.map((m: any) => {
          const toks = m.totalTokens || 0;
          return {
            provider: m.provider || "gemini",
            model: m.model || "default",
            requests: m.requests || 0,
            successRate: m.requests > 0 ? Math.round(((m.successCount || 0) / m.requests) * 1000) / 10 : 100,
            avgLatencyMs: Math.round(m.avgLatency || 0),
            totalTokens: toks,
            cost: (toks * 0.00000015).toFixed(4),
          };
        });
      } catch {
        // apiLogs optional
      }

      // 5. Leads in timeframe + all project leads for CRM
      const [leadsAllRes] = await tx.select({
        count: sql<number>`count(*)`.mapWith(Number),
      }).from(widgetLeads).where(eq(widgetLeads.projectId, projectId as any));

      const [leadsWindowRes] = await tx.select({
        count: sql<number>`count(*)`.mapWith(Number),
      }).from(widgetLeads).where(
        currentStart
          ? and(eq(widgetLeads.projectId, projectId as any), gte(widgetLeads.createdAt, currentStart))
          : eq(widgetLeads.projectId, projectId as any)
      );

      const [highIntentRes] = await tx.select({
        count: sql<number>`count(*)`.mapWith(Number),
      }).from(widgetLeads).where(and(
        eq(widgetLeads.projectId, projectId as any),
        eq(widgetLeads.score, "HIGH"),
        ...(currentStart ? [gte(widgetLeads.createdAt, currentStart)] : [])
      ));

      const totalLeadsAll = leadsAllRes?.count || 0;
      const leadsInWindow = leadsWindowRes?.count || 0;
      const highIntentLeadsCount = highIntentRes?.count || 0;

      const webSessionsCount = webSessionCountRes?.count || 0;
      const webMessagesCount = webMessageCountRes?.count || 0;
      const webDistinctVisitors = (webSessionCountRes?.distinctCustomers || 0) + (webSessionCountRes?.anonSessions || 0);

      const baseWebConversations = Math.max(analyticsRows[0]?.totalConversations || 0, webSessionsCount);
      const baseTotalConversations = baseWebConversations + waConversationsCount;
      const baseWebMessages = Math.max(analyticsRows[0]?.totalMessages || 0, webMessagesCount);
      const totalMessages = baseWebMessages + waMessagesCount;
      const uniqueVisitors = Math.max(
        analyticsRows[0]?.uniqueVisitors || 0,
        webDistinctVisitors + waConversationsCount,
        baseTotalConversations
      );

      const tokenUsage = Math.max(
        analyticsRows[0]?.tokenUsage || 0,
        apiLogsTotalTokens,
        totalMessages > 0 ? totalMessages * 320 : 0
      );
      const rawCost = apiLogsCost > 0 ? apiLogsCost : tokenUsage * 0.00000015;
      const aiCostFormatted = rawCost.toFixed(4);

      const waLatencyCandidate = Math.round(analyticsRows[0]?.avgResponseTimeMs || 0);
      const avgResponseTimeMs =
        apiLogsAvgLatencyMs > 0
          ? apiLogsAvgLatencyMs
          : waLatencyCandidate > 0
          ? waLatencyCandidate
          : waAvgLatencyMs > 0
          ? waAvgLatencyMs
          : 0;

      if (p95ResponseTimeMs === 0 && avgResponseTimeMs > 0) {
        p95ResponseTimeMs = Math.round(avgResponseTimeMs * 1.45);
      }

      const conversionDenominator = uniqueVisitors > 0 ? uniqueVisitors : baseTotalConversations;
      const conversionRate = conversionDenominator > 0
        ? ((leadsInWindow / conversionDenominator) * 100).toFixed(1)
        : "0.0";

      const avgMessagesPerConv = baseTotalConversations > 0
        ? (totalMessages / baseTotalConversations).toFixed(1)
        : "0.0";

      // 6. Previous period comparison deltas
      let comparison: {
        conversationsDeltaPct: number | null;
        messagesDeltaPct: number | null;
        leadsDeltaPct: number | null;
        visitorsDeltaPct: number | null;
      } | null = null;

      if (prevStart && prevEnd) {
        try {
          const [prevSessRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
            .from(chatSessions)
            .where(and(eq(chatSessions.projectId, projectId as any), gte(chatSessions.createdAt, prevStart), lt(chatSessions.createdAt, prevEnd)));

          const [prevWaConvRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
            .from(whatsappConversations)
            .where(and(eq(whatsappConversations.projectId, projectId as any), gte(whatsappConversations.createdAt, prevStart), lt(whatsappConversations.createdAt, prevEnd)));

          const [prevMsgRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
            .from(messages)
            .innerJoin(chatSessions, eq(messages.sessionId, chatSessions.id))
            .where(and(eq(chatSessions.projectId, projectId as any), gte(messages.createdAt, prevStart), lt(messages.createdAt, prevEnd)));

          const [prevWaMsgRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
            .from(whatsappMessages)
            .where(and(eq(whatsappMessages.projectId, projectId as any), gte(whatsappMessages.createdAt, prevStart), lt(whatsappMessages.createdAt, prevEnd)));

          const [prevLeadRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
            .from(widgetLeads)
            .where(and(eq(widgetLeads.projectId, projectId as any), gte(widgetLeads.createdAt, prevStart), lt(widgetLeads.createdAt, prevEnd)));

          const prevConvs = (prevSessRes?.count || 0) + (prevWaConvRes?.count || 0);
          const prevMsgs = (prevMsgRes?.count || 0) + (prevWaMsgRes?.count || 0);
          const prevLeads = prevLeadRes?.count || 0;

          comparison = {
            conversationsDeltaPct: computeDeltaPct(baseTotalConversations, prevConvs),
            messagesDeltaPct: computeDeltaPct(totalMessages, prevMsgs),
            leadsDeltaPct: computeDeltaPct(leadsInWindow, prevLeads),
            visitorsDeltaPct: computeDeltaPct(uniqueVisitors, prevConvs),
          };
        } catch {
          comparison = null;
        }
      }

      // 7. CSAT (Satisfaction Score) & Feedback Counts (including both messageFeedback & projectFeedback AI_RESPONSE_*)
      let totalLikes = 0;
      let totalDislikes = 0;
      try {
        const msgFbCond = currentStart
          ? and(eq(messageFeedback.projectId, projectId as any), gte(messageFeedback.createdAt, currentStart))
          : eq(messageFeedback.projectId, projectId as any);

        const [likesRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(messageFeedback)
          .where(and(msgFbCond, eq(messageFeedback.type, "LIKE")));
        const [dislikesRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(messageFeedback)
          .where(and(msgFbCond, eq(messageFeedback.type, "DISLIKE")));

        const projFbCond = currentStart
          ? and(eq(projectFeedback.projectId, projectId as any), gte(projectFeedback.createdAt, currentStart))
          : eq(projectFeedback.projectId, projectId as any);

        const [pLikesRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(projectFeedback)
          .where(and(projFbCond, eq(projectFeedback.category, "AI_RESPONSE_LIKE")));
        const [pDislikesRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(projectFeedback)
          .where(and(projFbCond, eq(projectFeedback.category, "AI_RESPONSE_DISLIKE")));

        totalLikes = (likesRes?.count || 0) + (pLikesRes?.count || 0);
        totalDislikes = (dislikesRes?.count || 0) + (pDislikesRes?.count || 0);
      } catch {
        // fallback
      }

      const totalFeedbackCount = totalLikes + totalDislikes;
      const hasFeedback = totalFeedbackCount > 0;
      const satisfactionRate = hasFeedback
        ? Math.round((totalLikes / totalFeedbackCount) * 100)
        : 100;

      // 8. Bot Resolution Rate
      let unresolvedGapsCount = 0;
      try {
        const [unresolvedRes] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(knowledgeGaps)
          .where(and(eq(knowledgeGaps.projectId, projectId as any), eq(knowledgeGaps.isResolved, false)));
        unresolvedGapsCount = unresolvedRes?.count || 0;
      } catch {
        // fallback
      }

      const resolutionRate = baseTotalConversations > 0
        ? Math.max(0, Math.min(100, Math.round(((baseTotalConversations - Math.min(baseTotalConversations, unresolvedGapsCount)) / baseTotalConversations) * 100)))
        : 100;

      // 9. Lead Pipeline Stages Breakdown (aligned with CRM leads table)
      const pipeline = {
        NEW: 0,
        CONTACTED: 0,
        QUALIFIED: 0,
        CONVERTED: 0,
        LOST: 0
      };

      try {
        const pipelineRows = await tx.select({
          status: widgetLeads.status,
          count: sql<number>`count(*)`.mapWith(Number)
        })
        .from(widgetLeads)
        .where(eq(widgetLeads.projectId, projectId as any))
        .groupBy(widgetLeads.status);

        for (const row of pipelineRows) {
          const st = (row.status || "NEW").toUpperCase();
          if ((pipeline as any)[st] !== undefined) {
            (pipeline as any)[st] = row.count;
          }
        }
      } catch {
        // fallback
      }

      // 10. Lead Intent Distribution (timeframe-aware)
      const intentDistribution: Record<string, number> = {
        pricing: 0,
        demo: 0,
        sales: 0,
        support: 0,
        general: 0
      };

      try {
        const intentRows = await tx.select({
          intent: widgetLeads.userIntent,
          count: sql<number>`count(*)`.mapWith(Number)
        })
        .from(widgetLeads)
        .where(
          currentStart
            ? and(eq(widgetLeads.projectId, projectId as any), gte(widgetLeads.createdAt, currentStart))
            : eq(widgetLeads.projectId, projectId as any)
        )
        .groupBy(widgetLeads.userIntent);

        for (const row of intentRows) {
          const key = (row.intent || "general").toLowerCase();
          if (intentDistribution[key] !== undefined) {
            intentDistribution[key] += row.count;
          } else {
            intentDistribution.general += row.count;
          }
        }
      } catch {
        // fallback
      }

      // 11. Peak Traffic Hours (00:00 to 23:00 UTC combined Web + WhatsApp)
      let peakHours: Array<{ hour: string; hourNum: number; messages: number }> = [];
      try {
        const hourlyWeb = await tx.select({
          hour: sql<number>`extract(hour from ${messages.createdAt})`.mapWith(Number),
          count: sql<number>`count(*)`.mapWith(Number)
        })
        .from(messages)
        .innerJoin(chatSessions, eq(messages.sessionId, chatSessions.id))
        .where(
          currentStart
            ? and(eq(chatSessions.projectId, projectId as any), gte(messages.createdAt, currentStart))
            : eq(chatSessions.projectId, projectId as any)
        )
        .groupBy(sql`extract(hour from ${messages.createdAt})`);

        const hourlyWa = await tx.select({
          hour: sql<number>`extract(hour from ${whatsappMessages.createdAt})`.mapWith(Number),
          count: sql<number>`count(*)`.mapWith(Number)
        })
        .from(whatsappMessages)
        .where(
          currentStart
            ? and(eq(whatsappMessages.projectId, projectId as any), gte(whatsappMessages.createdAt, currentStart))
            : eq(whatsappMessages.projectId, projectId as any)
        )
        .groupBy(sql`extract(hour from ${whatsappMessages.createdAt})`);

        const hourMap = new Map<number, number>();
        for (const r of hourlyWeb) hourMap.set(r.hour, (hourMap.get(r.hour) || 0) + r.count);
        for (const r of hourlyWa) hourMap.set(r.hour, (hourMap.get(r.hour) || 0) + r.count);

        peakHours = Array.from({ length: 24 }, (_, h) => ({
          hour: `${h.toString().padStart(2, "0")}:00`,
          hourNum: h,
          messages: hourMap.get(h) || 0,
        }));
      } catch {
        peakHours = Array.from({ length: 24 }, (_, h) => ({
          hour: `${h.toString().padStart(2, "0")}:00`,
          hourNum: h,
          messages: 0
        }));
      }

      // 12. Time Series Breakdown (Hourly for 24h, Daily for 7d/30d/90d/all)
      const timeSeries: any[] = [];

      if (timeframe === "24h") {
        const nowFloor = new Date();
        nowFloor.setUTCMinutes(0, 0, 0);
        const past24h = new Date(nowFloor.getTime() - 23 * 3600 * 1000);

        const hourlyMsgMap = new Map<string, number>();
        const hourlySessMap = new Map<string, number>();
        const hourlyLeadMap = new Map<string, number>();

        try {
          const msgBucketExpr = sql`date_trunc('hour', ${messages.createdAt})`;
          const hourlyMsgRows = await tx.select({
            bucket: msgBucketExpr,
            count: sql<number>`count(*)`.mapWith(Number),
            sessions: sql<number>`count(distinct ${messages.sessionId})`.mapWith(Number),
          })
          .from(messages)
          .innerJoin(chatSessions, eq(messages.sessionId, chatSessions.id))
          .where(and(eq(chatSessions.projectId, projectId as any), gte(messages.createdAt, past24h)))
          .groupBy(msgBucketExpr);

          for (const row of hourlyMsgRows) {
            const key = new Date(row.bucket).toISOString().slice(0, 13);
            hourlyMsgMap.set(key, (hourlyMsgMap.get(key) || 0) + row.count);
            hourlySessMap.set(key, (hourlySessMap.get(key) || 0) + row.sessions);
          }

          const waBucketExpr = sql`date_trunc('hour', ${whatsappMessages.createdAt})`;
          const hourlyWaRows = await tx.select({
            bucket: waBucketExpr,
            count: sql<number>`count(*)`.mapWith(Number),
            convs: sql<number>`count(distinct ${whatsappMessages.conversationId})`.mapWith(Number),
          })
          .from(whatsappMessages)
          .where(and(eq(whatsappMessages.projectId, projectId as any), gte(whatsappMessages.createdAt, past24h)))
          .groupBy(waBucketExpr);

          for (const row of hourlyWaRows) {
            const key = new Date(row.bucket).toISOString().slice(0, 13);
            hourlyMsgMap.set(key, (hourlyMsgMap.get(key) || 0) + row.count);
            hourlySessMap.set(key, (hourlySessMap.get(key) || 0) + row.convs);
          }

          const leadBucketExpr = sql`date_trunc('hour', ${widgetLeads.createdAt})`;
          const hourlyLeadRows = await tx.select({
            bucket: leadBucketExpr,
            count: sql<number>`count(*)`.mapWith(Number),
          })
          .from(widgetLeads)
          .where(and(eq(widgetLeads.projectId, projectId as any), gte(widgetLeads.createdAt, past24h)))
          .groupBy(leadBucketExpr);

          for (const row of hourlyLeadRows) {
            const key = new Date(row.bucket).toISOString().slice(0, 13);
            hourlyLeadMap.set(key, row.count);
          }
        } catch {
          // ignore
        }

        for (let i = 23; i >= 0; i--) {
          const hDate = new Date(nowFloor.getTime() - i * 3600 * 1000);
          const bucketKey = hDate.toISOString().slice(0, 13);
          const hourLabel = `${hDate.getUTCHours().toString().padStart(2, "0")}:00`;
          const count = hourlyMsgMap.get(bucketKey) || 0;
          const convCount = hourlySessMap.get(bucketKey) || 0;
          const tokens = count * 280;

          timeSeries.push({
            date: hourLabel,
            rawDate: hDate.toISOString(),
            conversations: convCount,
            messages: count,
            uniqueVisitors: convCount,
            leads: hourlyLeadMap.get(bucketKey) || 0,
            tokenUsage: tokens,
            aiCost: Number((tokens * 0.00000015).toFixed(4)),
            responseTimeMs: count > 0 ? avgResponseTimeMs : 0,
          });
        }
      } else {
        const startDate = new Date();
        startDate.setUTCHours(0, 0, 0, 0);
        startDate.setUTCDate(startDate.getUTCDate() - (daysCount - 1));

        const dailyAnalyticsRows = await tx.select()
          .from(widgetAnalytics)
          .where(and(eq(widgetAnalytics.projectId, projectId as any), gte(widgetAnalytics.date, startDate)));

        const dailyMap = new Map<string, any>();
        for (const row of dailyAnalyticsRows) {
          const key = new Date(row.date).toISOString().split("T")[0];
          dailyMap.set(key, row);
        }

        // Also compute real daily sessions, messages, WhatsApp, and leads so every day is accurate even if widgetAnalytics had gaps
        const dailyWebSessMap = new Map<string, number>();
        const dailyWebMsgMap = new Map<string, number>();
        const dailyWaMsgMap = new Map<string, number>();
        const dailyLeadMap = new Map<string, number>();

        try {
          const sessDayExpr = sql`date_trunc('day', ${chatSessions.createdAt})`;
          const sessRows = await tx.select({
            day: sessDayExpr,
            count: sql<number>`count(*)`.mapWith(Number),
          })
          .from(chatSessions)
          .where(and(eq(chatSessions.projectId, projectId as any), gte(chatSessions.createdAt, startDate)))
          .groupBy(sessDayExpr);
          for (const r of sessRows) dailyWebSessMap.set(new Date(r.day).toISOString().split("T")[0], r.count);

          const msgDayExpr = sql`date_trunc('day', ${messages.createdAt})`;
          const msgRows = await tx.select({
            day: msgDayExpr,
            count: sql<number>`count(*)`.mapWith(Number),
          })
          .from(messages)
          .innerJoin(chatSessions, eq(messages.sessionId, chatSessions.id))
          .where(and(eq(chatSessions.projectId, projectId as any), gte(messages.createdAt, startDate)))
          .groupBy(msgDayExpr);
          for (const r of msgRows) dailyWebMsgMap.set(new Date(r.day).toISOString().split("T")[0], r.count);

          const waDayExpr = sql`date_trunc('day', ${whatsappMessages.createdAt})`;
          const waRows = await tx.select({
            day: waDayExpr,
            count: sql<number>`count(*)`.mapWith(Number),
          })
          .from(whatsappMessages)
          .where(and(eq(whatsappMessages.projectId, projectId as any), gte(whatsappMessages.createdAt, startDate)))
          .groupBy(waDayExpr);
          for (const r of waRows) dailyWaMsgMap.set(new Date(r.day).toISOString().split("T")[0], r.count);

          const leadDayExpr = sql`date_trunc('day', ${widgetLeads.createdAt})`;
          const leadRows = await tx.select({
            day: leadDayExpr,
            count: sql<number>`count(*)`.mapWith(Number),
          })
          .from(widgetLeads)
          .where(and(eq(widgetLeads.projectId, projectId as any), gte(widgetLeads.createdAt, startDate)))
          .groupBy(leadDayExpr);
          for (const r of leadRows) dailyLeadMap.set(new Date(r.day).toISOString().split("T")[0], r.count);
        } catch {
          // fallback cleanly
        }

        const nowDay = new Date();
        nowDay.setUTCHours(0, 0, 0, 0);

        for (let i = daysCount - 1; i >= 0; i--) {
          const d = new Date(nowDay);
          d.setUTCDate(d.getUTCDate() - i);
          const isoDate = d.toISOString().split("T")[0];
          const dateLabel = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
          const row = dailyMap.get(isoDate);

          const dayConversations = Math.max(row ? row.conversations : 0, dailyWebSessMap.get(isoDate) || 0);
          const dayMessages = Math.max(row ? row.messages : 0, dailyWebMsgMap.get(isoDate) || 0) + (dailyWaMsgMap.get(isoDate) || 0);
          const dayTokens = row && row.tokenUsage > 0 ? row.tokenUsage : dayMessages * 320;
          const dayCost = Number((dayTokens * 0.00000015).toFixed(4));
          const dayLatency = row?.responseTimeMs && row.responseTimeMs > 0 ? row.responseTimeMs : (dayMessages > 0 ? avgResponseTimeMs : 0);

          timeSeries.push({
            date: dateLabel,
            rawDate: isoDate,
            conversations: dayConversations,
            messages: dayMessages,
            uniqueVisitors: Math.max(row ? row.uniqueVisitors : 0, dayConversations),
            leads: dailyLeadMap.get(isoDate) || 0,
            tokenUsage: dayTokens,
            aiCost: dayCost,
            responseTimeMs: dayLatency,
          });
        }
      }

      // 13. Top Questions, Unanswered Questions, Leads List
      const topQuestions = await tx.query.frequentQuestions.findMany({
        where: eq(frequentQuestions.projectId, projectId as any),
        orderBy: (fq: any, { desc: d }: any) => [d(fq.count)],
        limit: 50,
      });

      const unansweredQuestions = await tx.query.knowledgeGaps.findMany({
        where: eq(knowledgeGaps.projectId, projectId as any),
        orderBy: (kg: any, { desc: d }: any) => [d(kg.askedCount)],
        limit: 50,
      });

      const leadsList = await tx.query.widgetLeads.findMany({
        where: eq(widgetLeads.projectId, projectId as any),
        orderBy: (wl: any, { desc: d }: any) => [d(wl.createdAt)],
        limit: 100,
      });

      // 14. Recent Activity Feed (Web + WhatsApp + Leads + Audits)
      const recentMessages = await tx.select({
        id: messages.id,
        content: messages.content,
        sender: messages.sender,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(chatSessions, eq(messages.sessionId, chatSessions.id))
      .where(eq(chatSessions.projectId, projectId as any))
      .orderBy(desc(messages.createdAt))
      .limit(20);

      let recentWaMessages: any[] = [];
      try {
        recentWaMessages = await tx.select({
          id: whatsappMessages.id,
          content: whatsappMessages.content,
          sender: whatsappMessages.sender,
          aiGenerated: whatsappMessages.aiGenerated,
          createdAt: whatsappMessages.createdAt,
        })
        .from(whatsappMessages)
        .where(eq(whatsappMessages.projectId, projectId as any))
        .orderBy(desc(whatsappMessages.createdAt))
        .limit(10);
      } catch {}

      const auditList = await tx.select()
        .from(enterpriseAuditLogs)
        .where(eq(enterpriseAuditLogs.projectId, projectId as any))
        .orderBy(desc(enterpriseAuditLogs.timestamp))
        .limit(10);

      const recentActivity: any[] = [];
      for (const lead of leadsList.slice(0, 20)) {
        recentActivity.push({
          id: `lead-${lead.id}`,
          type: "lead",
          title: `Lead Captured: ${lead.name || lead.email || "Visitor"}`,
          detail: [lead.email, lead.phone, lead.company].filter(Boolean).join(" • ") || "Contact information saved",
          timestamp: lead.createdAt ? new Date(lead.createdAt).toISOString() : new Date().toISOString(),
        });
      }

      for (const msg of recentMessages) {
        recentActivity.push({
          id: `msg-${msg.id}`,
          type: msg.sender === "user" ? "message" : "ai_response",
          title: msg.sender === "user" ? "Incoming Visitor Query" : "AI Assistant Response",
          detail: msg.content.length > 80 ? msg.content.substring(0, 80) + "..." : msg.content,
          timestamp: msg.createdAt ? new Date(msg.createdAt).toISOString() : new Date().toISOString(),
        });
      }

      for (const wa of recentWaMessages) {
        const isAi = wa.aiGenerated === true;
        recentActivity.push({
          id: `${isAi ? "wa-out" : "wa-in"}-${wa.id}`,
          type: isAi ? "ai_response" : "message",
          title: isAi ? "WhatsApp AI Reply" : `WhatsApp Query (${wa.sender || "Customer"})`,
          detail: (wa.content || "").length > 80 ? (wa.content || "").substring(0, 80) + "..." : (wa.content || ""),
          timestamp: wa.createdAt ? new Date(wa.createdAt).toISOString() : new Date().toISOString(),
        });
      }

      for (const audit of auditList) {
        const details = (audit.details as any) || {};
        const actionName = details.actionName || details.toolExecuted || audit.actionType;
        recentActivity.push({
          id: `audit-${audit.id}`,
          type: "tool_execution",
          title: `Tool Executed: ${actionName}`,
          detail: details.providerName ? `Provider: ${details.providerName} • Status: ${details.status || "COMPLETED"}` : `Status: ${details.status || "COMPLETED"}`,
          timestamp: audit.timestamp ? new Date(audit.timestamp).toISOString() : new Date().toISOString(),
        });
      }

      recentActivity.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      // 15. Fetch Feedback
      let feedbackList: any[] = [];
      try {
        feedbackList = await tx.query.projectFeedback.findMany({
          where: (pf: any, { eq: eqOp, and: andOp, or: orOp, like: likeOp }: any) =>
            andOp(eqOp(pf.projectId, projectId), orOp(likeOp(pf.category, "AI_RESPONSE_%"), eqOp(pf.category, "SUGGESTION"))),
          orderBy: (pf: any, { desc: descOp }: any) => [descOp(pf.createdAt)],
          limit: 50
        });
      } catch (err) {
        req.log.warn(err, "Failed to fetch project feedback for analytics");
      }

      const todayStart = new Date();
      todayStart.setUTCHours(0, 0, 0, 0);
      const activeCutoff = new Date(Date.now() - 15 * 60 * 1000);

      const [activeSessionsNowRes] = await tx.select({
        count: sql<number>`count(distinct ${chatSessions.id})`.mapWith(Number)
      })
      .from(chatSessions)
      .where(and(
        eq(chatSessions.projectId, projectId as any),
        sql`(${chatSessions.createdAt} >= ${activeCutoff} OR EXISTS (
          SELECT 1 FROM ${messages} 
          WHERE ${messages.sessionId} = ${chatSessions.id} 
          AND ${messages.createdAt} >= ${activeCutoff}
        ))`,
        sql`(${chatSessions.expiresAt} IS NULL OR ${chatSessions.expiresAt} > now())`
      ));

      const [activeTodayRes] = await tx.select({
        count: sql<number>`count(distinct ${chatSessions.id})`.mapWith(Number)
      })
      .from(chatSessions)
      .where(and(
        eq(chatSessions.projectId, projectId as any),
        gte(chatSessions.createdAt, todayStart)
      ));

      const activeTodayCount = Math.max(activeTodayRes?.count || 0, timeSeries[timeSeries.length - 1]?.conversations || 0);
      const activeUsersNow = activeSessionsNowRes?.count || 0;

      // 16. Real Engaged Conversations (sessions with >= 2 messages)
      let engagedConversations = 0;
      try {
        const [engagedRes] = await tx.select({
          count: sql<number>`count(*)`.mapWith(Number),
        }).from(
          sql`(
            SELECT ${messages.sessionId}
            FROM ${messages}
            INNER JOIN ${chatSessions} ON ${messages.sessionId} = ${chatSessions.id}
            WHERE ${chatSessions.projectId} = ${projectId}
            ${currentStart ? sql`AND ${chatSessions.createdAt} >= ${currentStart}` : sql``}
            GROUP BY ${messages.sessionId}
            HAVING count(*) >= 2
          ) as engaged_sessions`
        );
        engagedConversations = Math.min(baseTotalConversations, engagedRes?.count || 0);
      } catch {
        engagedConversations = baseTotalConversations;
      }

      // 17. Real Channel Breakdown (Website vs WhatsApp)
      const totalChannelMsgs = baseWebMessages + waMessagesCount;
      const webPct = totalChannelMsgs > 0 ? Math.round((baseWebMessages / totalChannelMsgs) * 100) : (baseWebConversations > 0 ? 100 : 0);
      const waPct = totalChannelMsgs > 0 ? Math.max(0, 100 - webPct) : (waConversationsCount > 0 ? 100 : 0);

      const channelBreakdown = {
        website: {
          messages: baseWebMessages,
          conversations: baseWebConversations,
          percentage: webPct,
        },
        whatsapp: {
          messages: waMessagesCount,
          conversations: waConversationsCount,
          percentage: waPct,
        },
      };

      // 18. Conversion Funnel (real counts, no fake multipliers)
      const conversionFunnel = [
        { stage: "Website Visitors", count: uniqueVisitors, dropoff: "100%" },
        { stage: "Started Chats", count: baseTotalConversations, dropoff: uniqueVisitors > 0 ? `${Math.round((baseTotalConversations / uniqueVisitors) * 100)}%` : "0%" },
        { stage: "Engaged Conversations", count: engagedConversations, dropoff: baseTotalConversations > 0 ? `${Math.round((engagedConversations / baseTotalConversations) * 100)}%` : "0%" },
        { stage: "Captured Leads", count: leadsInWindow, dropoff: engagedConversations > 0 ? `${Math.min(100, Math.round((leadsInWindow / engagedConversations) * 100))}%` : "0%" },
        { stage: "High-Intent Deals", count: highIntentLeadsCount, dropoff: leadsInWindow > 0 ? `${Math.round((highIntentLeadsCount / leadsInWindow) * 100)}%` : "0%" },
        { stage: "Converted Customers", count: pipeline.CONVERTED, dropoff: totalLeadsAll > 0 ? `${Math.round((pipeline.CONVERTED / Math.max(1, totalLeadsAll)) * 100)}%` : "0%" },
      ];

      return {
        totalConversations: baseTotalConversations,
        totalMessages,
        uniqueVisitors,
        tokenUsage,
        aiCost: aiCostFormatted,
        avgResponseTimeMs,
        p95ResponseTimeMs,
        activeUsersNow,
        summary: {
          totalConversations: baseTotalConversations,
          totalMessages,
          uniqueVisitors,
          tokenUsage,
          promptTokens: apiLogsPromptTokens,
          completionTokens: apiLogsCompletionTokens,
          aiCost: aiCostFormatted,
          avgResponseTimeMs,
          p95ResponseTimeMs,
          capturedLeads: totalLeadsAll,
          leadsInWindow,
          highIntentLeads: highIntentLeadsCount,
          conversionRate,
          avgMessagesPerConv,
          activeToday: activeTodayCount,
          activeNow: activeUsersNow,
          satisfactionRate,
          resolutionRate,
          pipeline,
          intents: intentDistribution
        },
        comparison,
        channelBreakdown,
        modelBreakdown,
        timeframe,
        timeSeries,
        topQuestions,
        unansweredQuestions,
        recentActivity: recentActivity.slice(0, 35),
        leads: leadsList,
        feedback: feedbackList,
        csat: { score: satisfactionRate, hasFeedback, totalLikes, totalDislikes, totalFeedback: totalFeedbackCount },
        resolutionRate,
        pipeline,
        intentDistribution,
        peakHours,
        conversionFunnel,
      };
    });

    res.json(payload);
  } catch (error) {
    req.log.error(error, "Analytics fetch error");
    res.status(500).json({ error: "Failed to fetch analytics" });
  }
});

// Leads List
router.get("/leads", async (req: any, res: Response) => {
  const { projectId } = req.params;
  try {
    const leads = await runWithProjectDb(req, projectId, async (tx: any) => {
      return await tx.query.widgetLeads.findMany({
        where: eq(widgetLeads.projectId, projectId as any),
        orderBy: (wl: any, { desc: d }: any) => [d(wl.createdAt)]
      });
    });
    res.json(leads);
  } catch (error) {
    req.log.error(error, "Leads fetch error");
    res.status(500).json({ error: "Failed to fetch leads" });
  }
});

// Create Lead (Manual entry)
router.post("/leads", async (req: any, res: Response) => {
  const { projectId } = req.params;
  const { name, email, phone, company, notes, status, score } = req.body;
  try {
    const [lead] = await db.insert(widgetLeads).values({
      projectId: projectId as any,
      name: name || "Anonymous Lead",
      email: email || null,
      phone: phone || null,
      company: company || null,
      notes: notes || null,
      status: status || "NEW",
      score: score || ((email || phone) ? "HIGH" : "MEDIUM"),
      scoreValue: score === "HIGH" ? 80 : score === "LOW" ? 30 : 50,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();

    try {
      emitActivityEvent({
        projectId,
        type: "lead",
        title: `New Lead Captured: ${lead.name || lead.email || "Visitor"}`,
        detail: [lead.email, lead.phone, lead.company].filter(Boolean).join(" • ") || "Manually captured lead",
        metadata: { leadId: lead.id, status: lead.status, score: lead.score }
      });
      activityBus.emitMetricsUpdate(projectId, "lead_created");
    } catch (err) {
      req.log.warn({ err }, "Failed to emit lead creation activity");
    }

    res.json(lead);
  } catch (error) {
    req.log.error(error, "Failed to create lead");
    res.status(500).json({ error: "Failed to create lead" });
  }
});

// Update Lead Status / Notes / Details
router.patch("/leads/:leadId", async (req: any, res: Response): Promise<any> => {
  const { projectId, leadId } = req.params;
  const { name, email, phone, company, notes, status, score, scoreValue } = req.body;

  try {
    const existing = await db.query.widgetLeads.findFirst({
      where: and(
        eq(widgetLeads.id, leadId as any),
        eq(widgetLeads.projectId, projectId as any)
      )
    });

    if (!existing) {
      res.status(404).json({ error: "Lead not found or access denied" });
      return;
    }

    const [updated] = await db.update(widgetLeads)
      .set({
        ...(name !== undefined ? { name } : {}),
        ...(email !== undefined ? { email } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(company !== undefined ? { company } : {}),
        ...(notes !== undefined ? { notes } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(score !== undefined ? { score } : {}),
        ...(scoreValue !== undefined ? { scoreValue } : {}),
        updatedAt: new Date(),
      })
      .where(and(
        eq(widgetLeads.id, leadId as any),
        eq(widgetLeads.projectId, projectId as any)
      ))
      .returning();

    try {
      emitActivityEvent({
        projectId,
        type: "lead",
        title: `Lead Updated: ${updated.name || updated.email || "Lead"}`,
        detail: `Status: ${updated.status} • Score: ${updated.score}`,
        metadata: { leadId: updated.id, status: updated.status, score: updated.score }
      });
      activityBus.emitMetricsUpdate(projectId, "lead_updated");
    } catch (err) {
      req.log.warn({ err }, "Failed to emit lead update activity");
    }

    return res.json(updated);
  } catch (error) {
    req.log.error(error, "Failed to update lead");
    return res.status(500).json({ error: "Failed to update lead" });
  }
});

// Delete Lead
router.delete("/leads/:leadId", async (req: any, res: Response) => {
  const { projectId, leadId } = req.params;
  try {
    await db.delete(widgetLeads).where(
      and(
        eq(widgetLeads.id, leadId as any),
        eq(widgetLeads.projectId, projectId as any)
      )
    );

    try {
      emitActivityEvent({
        projectId,
        type: "lead",
        title: "Lead Removed",
        detail: `Lead record removed from CRM`,
        metadata: { leadId }
      });
      activityBus.emitMetricsUpdate(projectId, "lead_deleted");
    } catch (err) {
      req.log.warn({ err }, "Failed to emit lead deletion activity");
    }

    res.json({ success: true, message: "Lead deleted successfully" });
  } catch (error) {
    req.log.error(error, "Failed to delete lead");
    res.status(500).json({ error: "Failed to delete lead" });
  }
});

// Top Frequent Questions Endpoint
router.get("/top-questions", async (req: any, res: Response) => {
  const { projectId } = req.params;
  try {
    const questions = await runWithProjectDb(req, projectId, async (tx: any) => {
      return await tx.query.frequentQuestions.findMany({
        where: eq(frequentQuestions.projectId, projectId as any),
        orderBy: (fq: any, { desc: d }: any) => [d(fq.count)],
        limit: 50,
      });
    });
    res.json(questions);
  } catch (error) {
    req.log.error(error, "Failed to fetch top questions");
    res.status(500).json({ error: "Failed to fetch top questions" });
  }
});

// Unanswered Questions (Knowledge Gaps) Endpoint
router.get("/unanswered-questions", async (req: any, res: Response) => {
  const { projectId } = req.params;
  try {
    const gaps = await runWithProjectDb(req, projectId, async (tx: any) => {
      return await tx.query.knowledgeGaps.findMany({
        where: eq(knowledgeGaps.projectId, projectId as any),
        orderBy: (kg: any, { desc: d }: any) => [d(kg.askedCount)],
        limit: 50,
      });
    });
    res.json(gaps);
  } catch (error) {
    req.log.error(error, "Failed to fetch unanswered questions");
    res.status(500).json({ error: "Failed to fetch unanswered questions" });
  }
});

// Resolve (or toggle) Knowledge Gap
router.patch("/unanswered-questions/:gapId/resolve", async (req: any, res: Response): Promise<any> => {
  const { projectId, gapId } = req.params;
  const desiredResolved = typeof req.body?.isResolved === "boolean" ? req.body.isResolved : true;
  try {
    const updated = await runWithProjectDb(req, projectId, async (tx: any) => {
      const [row] = await tx.update(knowledgeGaps)
        .set({
          isResolved: desiredResolved,
          updatedAt: new Date(),
        })
        .where(and(
          eq(knowledgeGaps.id, gapId as any),
          eq(knowledgeGaps.projectId, projectId as any)
        ))
        .returning();
      return row;
    });

    if (!updated) {
      return res.status(404).json({ error: "Knowledge gap not found" });
    }

    try {
      emitActivityEvent({
        projectId,
        type: "handoff",
        title: desiredResolved ? "Knowledge Gap Resolved" : "Knowledge Gap Reopened",
        detail: `${desiredResolved ? "Resolved" : "Reopened"} query: "${(updated.questionText || "").slice(0, 50)}"`,
        metadata: { gapId: updated.id, isResolved: desiredResolved }
      });
      activityBus.emitMetricsUpdate(projectId, "knowledge_gap_updated");
    } catch (err) {
      req.log.warn({ err }, "Failed to emit gap resolution activity");
    }

    return res.json(updated);
  } catch (error) {
    req.log.error(error, "Failed to resolve knowledge gap");
    res.status(500).json({ error: "Failed to resolve knowledge gap" });
  }
});

// AI CSS Generator (Optional)
router.post("/generate-css", entitlementGuard(), async (req: any, res: Response) => {
  const { projectId } = req.params;
  const userId = (req as any).auth?.userId ?? null;
  const { prompt } = req.body;

  if (!prompt || typeof prompt !== "string") {
    return res.status(400).json({ error: "Prompt is required" });
  }

  try {
    const systemPrompt = `You are an expert UI/UX designer and CSS assistant for a chat widget.
Your goal is to generate clean, valid, and beautiful CSS code that changes the look and feel of the widget based on the user's instructions.

The widget has the following DOM structure and class selectors:
- .widget-wrapper (the overall fixed position outer container)
- .chat-panel (the open/active chat card container)
- .header (chat panel header bar)
- .avatar (the circular badge with the bot initial)
- .title (the bot's name text)
- .subtitle (the online status text indicator)
- .close-btn (the header button to close the panel)
- .messages (the scrolling message history container)
- .message (a message bubble base class)
- .message.bot (bot message bubble specifically)
- .message.user (user message bubble specifically)
- .input-area (the bottom container for form and elements)
- .input-wrapper (the form container that wraps the input box and send button)
- .input-wrapper input (the text input field, NOT a textarea)
- .send-btn (the button inside the input area to submit messages)
- .floating-button (the FAB launcher button shown when the widget is closed)

CSS Custom properties (variables) defined on :host:
- --primary: theme primary color (used for header, user bubble, send btn, launcher button)
- --bg-dark: background of the messages container
- --bg-panel: background of the panel card and bot message bubbles
- --border: border colors between header, messages, and input
- --text-main: core text color
- --text-muted: secondary or muted text color

User request: "${prompt}"

Rules:
1. ONLY return the valid CSS code block.
2. DO NOT wrap the output in markdown block code markers like \`\`\`css ... \`\`\`.
3. DO NOT include explanations, introductions, or warnings. Return ONLY CSS.
4. Use "!important" on CSS properties to ensure they override the default widget styles.
5. If the request is impossible or malicious, return empty string or default styling overrides.`;

    const aiRes = await ai.models.generateContent(userId, {
      model: undefined,
      contents: systemPrompt,
      projectId,
    });

    let cssText = aiRes.text || "";
    // Clean up in case Gemini still outputs markdown code fences
    cssText = cssText.replace(/```css/g, "").replace(/```/g, "").trim();

    // Validate that AI output looks like actual CSS and not error logs/stack traces
    if (cssText && looksLikeNonCSS(cssText)) {
      req.log.warn("AI CSS generation returned non-CSS content, discarding.");
      return res.json({ css: "/* AI generation failed: invalid output. Please try again. */" });
    }

    return res.json({ css: cssText });
  } catch (error: any) {
    req.log.error(error, "AI CSS Generation failed");
    // Graceful error indicator for missing/unhealthy keys
    if (error?.code === "NO_HEALTHY_KEYS" || error?.status === 503 || error?.status === 403 || error?.status === 429) {
      return res.status(200).json({ 
        error: "AI service is unavailable. Please check your Gemini API key configuration.", 
        code: "AI_DISABLED" 
      });
    }
    // Never expose raw error.message to the client â€” it may contain stack traces, SQL, or internal paths
    return res.status(500).json({ error: "Failed to generate CSS. Please try again later." });
  }
});

/**
 * Detect if text is likely backend logs, stack traces, SQL, or JSON error payloads
 * rather than valid CSS. Used as a server-side guard before returning AI output.
 */
function looksLikeNonCSS(text: string): boolean {
  // JSON object/array
  if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
    try { JSON.parse(text); return true; } catch (_) {}
  }
  // Stack traces
  if (/\bat\s+[a-zA-Z0-9_$<>#.-]+\s+\(/.test(text)) return true;
  // SQL statements
  if (/\b(SELECT\s+[\s\S]*?\s+FROM|INSERT\s+INTO|UPDATE\s+[\s\S]*?\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(text)) return true;
  // Node/server file paths
  if (/(?:\s|^)\/(?:opt|usr|home|var|tmp|node_modules)\//.test(text)) return true;
  if (/[a-zA-Z]:\\[a-zA-Z0-9_.-]+(?:\\[a-zA-Z0-9_.-]+)+/.test(text)) return true;
  // Pino/Fastify/Express JSON log lines  
  if (/"level":\s*\d+/.test(text) && /"time":\s*\d+/.test(text)) return true;
  // Error: prefix followed by technical content
  if (/^Error:.*\n\s+at\s+/m.test(text)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Context Settings (Website Context Engine)
// ---------------------------------------------------------------------------

router.get("/context-settings", entitlementGuard(), async (req: any, res: Response): Promise<any> => {
  const projectId = (req.params.projectId || req.query.projectId || "") as string;
  try {
    req.log.info({ projectId }, "Project ID");

    const defaultSettings = {
      projectId,
      enabled: true,
      dashboardAnalysis: true,
      formAssistant: true,
      tableAnalysis: true,
      navigationAssistant: true,
      knowledgeComparison: true,
      mistakeDetection: true,
      contextMemory: true,
      developerDebugMode: false,
      maxContextSizeBytes: 6144
    };

    let settings;
    try {
      settings = await db.query.projectContextSettings.findFirst({
        where: eq(projectContextSettings.projectId, projectId)
      });
    } catch (dbError) {
      req.log.warn(dbError, "Database query failed (table might be missing)");
      return res.json(defaultSettings);
    }

    if (!settings) {
      try {
        await db.insert(projectContextSettings).values(defaultSettings as any);
        settings = await db.query.projectContextSettings.findFirst({
          where: eq(projectContextSettings.projectId, projectId)
        });
      } catch (insertError: any) {
        req.log.error(insertError, `Failed to insert default context settings for project ${projectId}`);
        return res.json(defaultSettings);
      }
    }

    const responseSettings = settings || defaultSettings;
    return res.json({
      ...responseSettings,
      contactSharingPolicy: (responseSettings as any)?.appearance?.contactSharingPolicy || {},
    });
  } catch (error: any) {
    req.log.error(error, "GET /context-settings error");
    return res.status(500).json({ 
      error: error.message,
      stack: process.env.NODE_ENV === "development" ? error.stack : undefined
    });
  }
});

router.put("/context-settings", entitlementGuard(), async (req: any, res: Response): Promise<any> => {
  const projectId = (req.params.projectId || req.query.projectId || "") as string;
  const updates = req.body;
  
  try {
    req.log.info({ projectId }, "Project ID");
    const safeUpdates: any = {};
    const allowedKeys = [
      "enabled", "dashboardAnalysis", "formAssistant", "tableAnalysis", 
      "navigationAssistant", "knowledgeComparison", "mistakeDetection", 
      "contextMemory", "developerDebugMode", "maxContextSizeBytes"
    ];
    
    for (const key of allowedKeys) {
      if (updates[key] !== undefined) {
        safeUpdates[key] = updates[key];
      }
    }
    
    safeUpdates.updatedAt = new Date();

    let result;
    try {
      result = await db.update(projectContextSettings)
        .set(safeUpdates)
        .where(eq(projectContextSettings.projectId, projectId))
        .returning();
    } catch (updateError) {
      req.log.warn(updateError, "Update failed (table might be missing)");
      return res.json({ projectId, ...safeUpdates });
    }

    if (!result || result.length === 0) {
      const newSettings = {
        projectId,
        ...safeUpdates
      };
      try {
        const insertResult = await db.insert(projectContextSettings)
          .values(newSettings as any)
          .returning();
        return res.json(insertResult[0]);
      } catch (insertError) {
        req.log.error(insertError, "Insert failed");
        return res.json(newSettings);
      }
    }

    return res.json(result[0]);
  } catch (error: any) {
    req.log.error(error, "PUT /context-settings error");
    return res.status(500).json({ 
      error: error.message,
      stack: process.env.NODE_ENV === "development" ? error.stack : undefined
    });
  }
});

export default router;
