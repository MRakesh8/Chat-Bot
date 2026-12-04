import type { Browser, BrowserContext, Page } from "puppeteer";
import { logger } from "../../lib/logger";
import fs from "fs";

export interface BrowserSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  close: () => Promise<void>;
}

const IDLE_CLOSE_MS = 60_000;

export class BrowserSessionManager {
  private static sharedBrowser: Browser | null = null;
  private static launchPromise: Promise<Browser> | null = null;
  private static activeContexts = 0;
  private static idleTimer: ReturnType<typeof setTimeout> | null = null;

  private static clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private static scheduleIdleClose() {
    this.clearIdleTimer();
    if (this.activeContexts > 0 || !this.sharedBrowser) return;
    this.idleTimer = setTimeout(() => {
      if (this.activeContexts === 0 && this.sharedBrowser) {
        logger.info("[BROWSER_SESSION] Closing idle Chrome instance to free memory");
        this.closeAll().catch(() => {});
      }
    }, IDLE_CLOSE_MS);
    if (typeof this.idleTimer.unref === "function") {
      this.idleTimer.unref();
    }
  }

  private static async getOrLaunchBrowser(): Promise<Browser> {
    this.clearIdleTimer();

    if (this.sharedBrowser && this.sharedBrowser.connected) {
      return this.sharedBrowser;
    }

    if (this.launchPromise) {
      return this.launchPromise;
    }

    this.launchPromise = (async () => {
      const puppeteerMod = await import("puppeteer");
      const puppeteer = puppeteerMod.default || puppeteerMod;

      let executablePath: string | undefined;
      try {
        executablePath = await puppeteer.executablePath();
        if (!executablePath || !fs.existsSync(executablePath)) {
          executablePath = undefined;
        }
      } catch {
        executablePath = undefined;
      }

      const browser = await puppeteer.launch({
        headless: true,
        executablePath,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-accelerated-2d-canvas",
          "--disable-gpu",
          "--no-first-run",
          ...(process.platform === "linux" ? ["--no-zygote"] : []),
        ],
      });

      browser.on("disconnected", () => {
        if (this.sharedBrowser === browser) {
          this.sharedBrowser = null;
        }
      });

      this.sharedBrowser = browser;
      return browser;
    })();

    try {
      return await this.launchPromise;
    } finally {
      this.launchPromise = null;
    }
  }

  /**
   * Spawns an isolated, ephemeral browser context for a specific project/task.
   * Reuses a lazily launched managed Browser instance and closes it when idle.
   */
  public static async createIsolatedSession(projectId: string, sessionId: string): Promise<BrowserSession> {
    const browser = await this.getOrLaunchBrowser();
    const context = await browser.createBrowserContext();
    this.activeContexts++;

    let page: Page;
    try {
      page = await context.newPage();
      await page.setViewport({ width: 1280, height: 800 });
      await page.setUserAgent("RAGHUB-BrowserAgent/1.0 (Secure Business Assistant)");
    } catch (err) {
      this.activeContexts = Math.max(0, this.activeContexts - 1);
      await context.close().catch(() => {});
      this.scheduleIdleClose();
      throw err;
    }

    let closed = false;
    const closeSession = async () => {
      if (closed) return;
      closed = true;
      try {
        if (!page.isClosed()) {
          await page.close();
        }
        await context.close();
      } catch (err: any) {
        logger.error({ err: err.message, projectId, sessionId }, "[BROWSER_SESSION] Error closing session");
      } finally {
        this.activeContexts = Math.max(0, this.activeContexts - 1);
        this.scheduleIdleClose();
      }
    };

    return {
      browser,
      context,
      page,
      close: closeSession,
    };
  }

  /**
   * Closes the managed Browser instance and clears any idle timer (used on graceful shutdown).
   */
  public static async closeAll(): Promise<void> {
    this.clearIdleTimer();
    const browser = this.sharedBrowser;
    this.sharedBrowser = null;
    this.activeContexts = 0;
    if (browser) {
      try {
        await browser.close();
      } catch (err: any) {
        logger.warn({ err: err?.message }, "[BROWSER_SESSION] Error closing shared browser");
      }
    }
  }
}
