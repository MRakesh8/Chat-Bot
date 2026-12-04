import { db, withBypassRLS } from "@workspace/db";
import { widgetAnalytics } from "@workspace/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { activityBus } from "./activity";
import { logger } from "../lib/logger";

export interface RecordAnalyticsParams {
  projectId: string;
  isNewConversation?: boolean;
  isNewVisitor?: boolean;
  messageIncrement?: number;
  inputChars?: number;
  outputChars?: number;
  tokenUsage?: number;
  responseTimeMs?: number;
  emitUpdate?: boolean;
}

/**
 * Atomically records daily chatbot analytics for a project and notifies
 * live analytics streams via activityBus.
 */
export async function recordProjectAnalyticsEvent(params: RecordAnalyticsParams): Promise<void> {
  const {
    projectId,
    isNewConversation = false,
    isNewVisitor = false,
    messageIncrement = 1,
    inputChars = 0,
    outputChars = 0,
    tokenUsage,
    responseTimeMs = 0,
    emitUpdate = true,
  } = params;

  if (!projectId) return;

  try {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const estimatedTokens =
      typeof tokenUsage === "number" && tokenUsage >= 0
        ? Math.round(tokenUsage)
        : Math.max(0, Math.floor((inputChars + outputChars) / 4));

    const msgInc = Math.max(0, Math.round(messageIncrement));
    const convInc = isNewConversation ? 1 : 0;
    const visitorInc = isNewVisitor ? 1 : 0;
    const validLatency = responseTimeMs > 0 ? Math.min(60000, Math.round(responseTimeMs)) : 0;

    await withBypassRLS(async (tx: any) => {
      const existing = await tx.query.widgetAnalytics.findFirst({
        where: and(
          eq(widgetAnalytics.projectId, projectId),
          eq(widgetAnalytics.date, today)
        ),
      });

      if (existing) {
        const prevMsgs = Math.max(0, existing.messages || 0);
        const prevLatency = Math.max(0, existing.responseTimeMs || 0);
        const nextAvgLatency =
          validLatency > 0
            ? prevLatency > 0
              ? Math.round((prevLatency * prevMsgs + validLatency) / Math.max(1, prevMsgs + msgInc))
              : validLatency
            : prevLatency;

        const prevCost = Number.parseFloat(existing.aiCosts || "0") || 0;
        const addedCost = estimatedTokens * 0.00000015;
        const nextCost = (prevCost + addedCost).toFixed(6);

        await tx
          .update(widgetAnalytics)
          .set({
            messages: sql`${widgetAnalytics.messages} + ${msgInc}`,
            conversations: sql`${widgetAnalytics.conversations} + ${convInc}`,
            uniqueVisitors: sql`${widgetAnalytics.uniqueVisitors} + ${visitorInc}`,
            tokenUsage: sql`${widgetAnalytics.tokenUsage} + ${estimatedTokens}`,
            aiCosts: nextCost,
            responseTimeMs: nextAvgLatency,
          })
          .where(eq(widgetAnalytics.id, existing.id));
      } else {
        const initialCost = (estimatedTokens * 0.00000015).toFixed(6);
        await tx.insert(widgetAnalytics).values({
          projectId,
          date: today,
          messages: Math.max(1, msgInc),
          conversations: Math.max(convInc, 1),
          uniqueVisitors: Math.max(visitorInc, 1),
          tokenUsage: estimatedTokens,
          aiCosts: initialCost,
          responseTimeMs: validLatency,
        } as any);
      }
    });

    if (emitUpdate) {
      activityBus.emitMetricsUpdate(projectId, "analytics_recorded");
    }
  } catch (err) {
    logger.warn({ err, projectId }, "[ANALYTICS_RECORDER] Failed to record analytics event");
  }
}
