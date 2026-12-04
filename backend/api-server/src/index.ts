import app from "./app";
import { logger } from "./lib/logger";
import { startCleanupTask } from "./lib/cleanup";
import { startApiKeyHealthCheckTask } from "./lib/apiKeyHealthCheck";
import { startSupabaseKeepAliveTask } from "./lib/supabaseKeepAlive";
import { validateDatabaseSchema } from "./middlewares/databaseHealth";
import { startQueueWorker } from "./lib/queue";

const rawPort = process.env["PORT"] || process.env["BACKEND_PORT"] || "5000";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

function logMemoryCheckpoint(stage: string) {
  const m = process.memoryUsage();
  const toMb = (bytes: number) => Number((bytes / (1024 * 1024)).toFixed(1));
  logger.info(
    {
      stage,
      rssMb: toMb(m.rss),
      heapUsedMb: toMb(m.heapUsed),
      heapTotalMb: toMb(m.heapTotal),
      externalMb: toMb(m.external),
      arrayBuffersMb: toMb(m.arrayBuffers),
    },
    `[MEMORY] ${stage}`
  );
}

async function start() {
  logMemoryCheckpoint("0_STARTUP_BEGIN");
  logger.info("[STARTUP] SERVER_START");

  let waRecoveryTimer: ReturnType<typeof setInterval> | null = null;

  const server = app.listen(port, "0.0.0.0", () => {
    logger.info({ port }, "[STARTUP] Server listening on port " + port);
    logger.info("[STARTUP] HEALTH_ENDPOINT_READY");
    logMemoryCheckpoint("1_SERVER_LISTENING");

    startCleanupTask();
    startApiKeyHealthCheckTask();
    startSupabaseKeepAliveTask();
    startQueueWorker();

    // Background recovery for WhatsApp
    waRecoveryTimer = setInterval(() => {
      import("./services/whatsapp/processor").then((m) => {
        m.WhatsAppProcessor.recoverPendingMessages().catch((err) => logger.error(err, "WA Recovery failed"));
      });
    }, 60000); // every 1 minute
    if (typeof waRecoveryTimer.unref === "function") {
      waRecoveryTimer.unref();
    }

    logMemoryCheckpoint("2_WORKERS_AND_TIMERS_STARTED");

    // Background validation
    validateDatabaseSchema().catch((err) => {
      logger.error({ err }, "[DB] Background validation failed");
    });
  });

  server.on("error", (err) => {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info(`[SHUTDOWN] Received ${signal}, starting graceful shutdown...`);
    if (waRecoveryTimer) {
      clearInterval(waRecoveryTimer);
      waRecoveryTimer = null;
    }

    server.close(async () => {
      logger.info("[SHUTDOWN] HTTP server closed.");
      try {
        const { BrowserSessionManager } = await import("./services/browser-agent/session");
        await BrowserSessionManager.closeAll();
        logger.info("[SHUTDOWN] Browser sessions closed.");

        const { pool } = await import("@workspace/db");
        await pool.end();
        logger.info("[SHUTDOWN] Database pool closed.");

        const { shutdownQueueWorker } = await import("./lib/queue");
        await shutdownQueueWorker();
        logger.info("[SHUTDOWN] Queue worker closed.");
      } catch (err) {
        logger.error({ err }, "[SHUTDOWN] Error during shutdown");
      }
      process.exit(0);
    });

    // Force shutdown after 10s
    setTimeout(() => {
      logger.error("[SHUTDOWN] Forced exit after timeout.");
      process.exit(1);
    }, 10000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start().catch((err) => {
  logger.error({ err }, "[STARTUP] Fatal startup error");
  process.exit(1);
});
