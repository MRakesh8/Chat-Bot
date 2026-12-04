/**
 * NOVA Business AI - Embeddable Widget v2.1
 * Uses Shadow DOM for style isolation
 * Feature: Draggable widget (drag FAB or header to reposition)
 */
(function() {
  // Find script element using deterministic fallbacks
  let scriptTag = document.currentScript;
  if (!scriptTag || !(scriptTag.getAttribute('data-widget-token') || scriptTag.getAttribute('data-project-id') || scriptTag.getAttribute('data-token'))) {
    const tokenScripts = Array.from(document.querySelectorAll('script[data-widget-token], script[data-project-id], script[data-token]'));
    const uninitializedScripts = tokenScripts.filter(s => {
      const t = s.getAttribute('data-widget-token') || s.getAttribute('data-project-id') || s.getAttribute('data-token');
      const rootId = `aria-ai-widget-root-${t}`;
      const existing = document.getElementById(rootId);
      return t && (!existing || !document.body || !document.body.contains(existing));
    });

    if (uninitializedScripts.length === 1) {
      scriptTag = uninitializedScripts[0];
    } else if (uninitializedScripts.length > 1) {
      console.error("NOVA AI Widget: Ambiguous multi-widget initialization detected without document.currentScript context. Aborting load.");
      return;
    } else {
      scriptTag = document.querySelector('script[src*="widget.js"]');
    }
  }

  // Extract widget token with fallbacks
  const widgetToken = (scriptTag && (scriptTag.getAttribute('data-widget-token') || scriptTag.getAttribute('data-project-id') || scriptTag.getAttribute('data-token'))) ||
                      window.NOVA_WIDGET_TOKEN ||
                      window.ARIA_WIDGET_TOKEN ||
                      null;

  if (!widgetToken) {
    console.error("NOVA AI Widget: Missing data-widget-token attribute or global token.");
    return;
  }

  const rootContainerId = `aria-ai-widget-root-${widgetToken}`;
  const existingDomContainer = document.getElementById(rootContainerId);

  // If container is already mounted and connected to the document, avoid duplicate initialization
  if (existingDomContainer && document.body && document.body.contains(existingDomContainer)) {
    return;
  }

  // Track initialized tokens to prevent duplicate instances while allowing remount if DOM container was detached
  window.AriaWidgetInitializedTokens = window.AriaWidgetInitializedTokens || new Set();
  window.AriaWidgetInitializedTokens.add(widgetToken);
  window.AriaWidgetInitialized = true;

  // Determine API base URL
  const passedApiUrl = (scriptTag && (scriptTag.getAttribute('data-api-url') || scriptTag.getAttribute('data-server-url'))) ||
                       window.NOVA_API_URL ||
                       window.ARIA_API_URL ||
                       null;

  let apiBaseUrl = passedApiUrl || "https://chat-bot-api-ns81.onrender.com"; 
  if (passedApiUrl) {
    try {
      apiBaseUrl = new URL(passedApiUrl, window.location.origin).href;
    } catch(e) {
      apiBaseUrl = passedApiUrl;
    }
  } else if (scriptTag && scriptTag.src) {
    try {
      const scriptUrl = new URL(scriptTag.src, window.location.href);
      if (scriptUrl.hostname === "localhost" || scriptUrl.hostname === "127.0.0.1") {
        // In local development, the NOVA backend API gateway default port is 5000
        if (scriptUrl.port === "5000") {
          apiBaseUrl = scriptUrl.origin;
        } else {
          apiBaseUrl = `${scriptUrl.protocol}//${scriptUrl.hostname}:5000`;
        }
      } else if (scriptUrl.hostname.includes("onrender.com") || scriptUrl.hostname.includes("railway.app")) {
        apiBaseUrl = scriptUrl.origin;
      }
    } catch(e) {}
  }
  apiBaseUrl = apiBaseUrl.replace(/\/+$/, "");

  const storageKeyOpen = `aria_widget_open_${widgetToken}`;
  const storageKeyHistory = `aria_widget_history_${widgetToken}`;
  const storageKeyVoiceLang = `aria_widget_voice_lang_${widgetToken}`;

  let config = null;
  let contextEngine = null;
  let isOpen = window.__NOVA_PREVIEW_MODE__ === true
    ? sessionStorage.getItem(storageKeyOpen) !== 'false'
    : sessionStorage.getItem(storageKeyOpen) === 'true';
  let isExpanded = false;
  let autoOpenTimer = null;
  let isMobile = window.innerWidth <= 768;

  function generateSessionUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  const sessionKey = `aria_ctx_session_${widgetToken}`;
  let contextSessionId = sessionStorage.getItem(sessionKey);
  if (!contextSessionId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(contextSessionId)) {
    contextSessionId = generateSessionUuid();
    sessionStorage.setItem(sessionKey, contextSessionId);
  }

  function getSubAssetUrl(filename) {
    try {
      if (scriptTag && scriptTag.src) {
        const u = new URL(scriptTag.src, window.location.href);
        const lastSlash = u.pathname.lastIndexOf('/');
        const basePath = lastSlash !== -1 ? u.pathname.substring(0, lastSlash + 1) : '/';
        u.pathname = `${basePath}${filename}`;
        u.search = '';
        return u.href;
      }
    } catch (e) {}
    return `${apiBaseUrl}/${filename}`;
  }

  let contextDebugInterval = null;

  function shouldRenderDebugPanel() {
    if (!config || !config.contextEngine || !config.contextEngine.developerDebugMode) {
      return false;
    }
    // Public URL query parameters (e.g. ?debug=true) MUST NOT authorize privileged debug UI
    // Only permit visual in-DOM debug panel in explicitly authorized developer environments:
    // 1. Local development hostnames
    try {
      const hostname = window.location.hostname || '';
      const isLocalhost = hostname === 'localhost' ||
                          hostname === '127.0.0.1' ||
                          hostname === '::1' ||
                          hostname.endsWith('.local') ||
                          hostname === '';
      if (isLocalhost) return true;
    } catch (e) {}

    // 2. Explicit developer debug embed attribute on the script tag (opt-in by site developer)
    if (scriptTag) {
      const devAttr = scriptTag.getAttribute('data-developer-debug') || scriptTag.getAttribute('data-debug');
      if (devAttr === 'true') return true;
    }

    // 3. Explicit programmatic test or developer harness flag set in window
    if (typeof window !== 'undefined' && (window.__NOVA_DEV_DEBUG__ === true || window.__ARIA_DEV_DEBUG__ === true)) {
      return true;
    }

    return false;
  }

  async function initContextEngine() {
    if (!config || !config.contextEngine || !config.contextEngine.enabled) return;

    if (contextDebugInterval) {
      clearInterval(contextDebugInterval);
      contextDebugInterval = null;
    }

    const startEngineInstance = () => {
      if (!window.AriaContextEngine) return;

      if (contextEngine && typeof contextEngine.destroy === 'function') {
        try {
          contextEngine.destroy();
        } catch (e) {}
      }

      contextEngine = new window.AriaContextEngine({
        maxPayloadBytes: config.contextEngine.maxContextSizeBytes || 6144
      });
      contextEngine.start(document.body);

      const updateDebugDisplay = async () => {
        try {
          const debugStatus = shadow.querySelector('#debug-status');
          const debugStats = shadow.querySelector('#debug-stats');
          if (!debugStatus || !debugStats) return;

          const freshCtx = await contextEngine.getContext();
          const ctx = freshCtx || (typeof contextEngine.getCachedContext === 'function' ? contextEngine.getCachedContext() : null);

          if (ctx) {
            let size = 0;
            try {
              size = new Blob([JSON.stringify(ctx)]).size;
            } catch (e) {
              size = (JSON.stringify(ctx) || '').length;
            }
            const isFresh = Boolean(freshCtx);
            const statusLabel = isFresh ? 'Active' : 'Active (Cached)';
            const duration = ctx.extractionDurationMs != null ? `${Math.round(ctx.extractionDurationMs)}ms` : 'cached';

            debugStatus.innerHTML = `<span style="color:#0f0;">Status: ${statusLabel}</span><br/>Time: ${duration} | Size: ${(size / 1024).toFixed(2)} KB`;

            const formsCount = Array.isArray(ctx.content?.forms) ? ctx.content.forms.length : 0;
            const tablesCount = Array.isArray(ctx.content?.tables) ? ctx.content.tables.length : 0;
            const cardsCount = Array.isArray(ctx.content?.cards) ? ctx.content.cards.length : 0;
            const errorsCount = Array.isArray(ctx.state?.visibleErrors) ? ctx.state.visibleErrors.length : 0;

            debugStats.innerHTML = `
              <div style="margin-top:4px;">Forms: ${formsCount}</div>
              <div>Tables: ${tablesCount}</div>
              <div>Cards: ${cardsCount}</div>
              <div>Errors: ${errorsCount}</div>
            `;
          } else {
            debugStatus.innerHTML = `<span style="color:#eab308;">Status: Ready (Awaiting scan)</span>`;
            debugStats.innerHTML = `
              <div style="margin-top:4px;">Forms: 0</div>
              <div>Tables: 0</div>
              <div>Cards: 0</div>
              <div>Errors: 0</div>
            `;
          }
        } catch (err) {
          const debugStatus = shadow.querySelector('#debug-status');
          if (debugStatus) {
            debugStatus.innerHTML = `<span style="color:#ef4444;">Status: Extraction error</span>`;
          }
        }
      };

      if (shouldRenderDebugPanel()) {
        updateDebugDisplay().catch(() => {});
        contextDebugInterval = setInterval(updateDebugDisplay, 2000);
      } else if (config.contextEngine.developerDebugMode) {
        // Safe console-only logging for developer inspection without polluting visitor DOM
        try {
          contextEngine.getContext().then(ctx => {
            const resolved = ctx || (contextEngine.getCachedContext && contextEngine.getCachedContext());
            if (resolved && typeof console !== 'undefined' && console.debug) {
              console.debug("[NOVA Context Engine] Initialized:", {
                url: resolved.page?.url,
                cards: resolved.content?.cards?.length || 0,
                forms: resolved.content?.forms?.length || 0,
                tables: resolved.content?.tables?.length || 0
              });
            }
          }).catch(() => {});
        } catch (e) {}
      }
    };

    if (window.AriaContextEngine) {
      startEngineInstance();
      return;
    }

    try {
      const engineUrl = getSubAssetUrl('widget-context-engine.js');
      const existingScript = document.querySelector(`script[src="${engineUrl}"], script[data-nova-engine="context"]`);

      if (existingScript) {
        existingScript.addEventListener('load', startEngineInstance, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = engineUrl;
        script.async = true;
        script.setAttribute('data-nova-engine', 'context');
        script.onload = startEngineInstance;
        script.onerror = () => {
          if (!engineUrl.startsWith(apiBaseUrl)) {
            const fallbackScript = document.createElement('script');
            fallbackScript.src = `${apiBaseUrl}/widget-context-engine.js`;
            fallbackScript.async = true;
            fallbackScript.setAttribute('data-nova-engine', 'context');
            fallbackScript.onload = startEngineInstance;
            document.head.appendChild(fallbackScript);
          }
        };
        document.head.appendChild(script);
      }

      // Also load action engine deduplicated
      if (!window.AriaActionEngine) {
        const actionEngineUrl = getSubAssetUrl('widget-action-engine.js');
        const existingActionScript = document.querySelector(`script[src="${actionEngineUrl}"], script[data-nova-engine="action"]`);
        if (!existingActionScript) {
          const actionScript = document.createElement('script');
          actionScript.src = actionEngineUrl;
          actionScript.async = true;
          actionScript.setAttribute('data-nova-engine', 'action');
          actionScript.onerror = () => {
            if (!actionEngineUrl.startsWith(apiBaseUrl)) {
              const fallbackActionScript = document.createElement('script');
              fallbackActionScript.src = `${apiBaseUrl}/widget-action-engine.js`;
              fallbackActionScript.async = true;
              fallbackActionScript.setAttribute('data-nova-engine', 'action');
              document.head.appendChild(fallbackActionScript);
            }
          };
          document.head.appendChild(actionScript);
        }
      }
    } catch (e) {
      console.warn("NOVA AI Widget: Failed to initialize context engine:", e);
    }
  }

  const container = existingDomContainer || document.createElement('div');
  container.id = rootContainerId;
  container.setAttribute('aria-ai-widget-root', 'true');
  container.setAttribute('data-widget-token', widgetToken);
  container.classList.add('aria-ai-widget-root');
  container.style.cssText = "position: fixed !important; bottom: 0 !important; left: 0 !important; right: 0 !important; top: 0 !important; width: 100% !important; height: 100% !important; z-index: 2147483647 !important; pointer-events: none !important; border: 0 !important; padding: 0 !important; margin: 0 !important; background: transparent !important; display: block !important;";
  
  // Shadow DOM initialization (reuse existing shadowRoot if element already created)
  const shadow = container.shadowRoot || container.attachShadow({ mode: 'open' });

  function mountContainer() {
    try {
      container.style.cssText = "position: fixed !important; bottom: 0 !important; left: 0 !important; right: 0 !important; top: 0 !important; width: 100% !important; height: 100% !important; z-index: 2147483647 !important; pointer-events: none !important; border: 0 !important; padding: 0 !important; margin: 0 !important; background: transparent !important; display: block !important;";

      const isCustomMode = config && config.displayMode === "custom" && config.customContainerId;
      const customEl = isCustomMode ? document.getElementById(config.customContainerId) : null;
      const mountTarget = customEl || document.body;

      if (!mountTarget) {
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', () => mountContainer(), { once: true });
        } else {
          setTimeout(mountContainer, 50);
        }
        return;
      }

      if (!mountTarget.contains(container)) {
        mountTarget.appendChild(container);
      }
    } catch (e) {
      console.warn("NOVA AI Widget: Failed to mount container:", e);
    }
  }

  function notifyRouteChange() {
    try {
      if (contextEngine && typeof contextEngine.getContext === 'function') {
        contextEngine.getContext().catch(() => {});
      }
    } catch(e) {}
  }

  function initBodyObserver() {
    if (typeof MutationObserver !== 'undefined' && document.body) {
      if (window._novaBodyObserver) {
        window._novaBodyObserver.disconnect();
      }
      window._novaBodyObserver = new MutationObserver(() => {
        const isCustomMode = config && config.displayMode === "custom" && config.customContainerId;
        const customEl = isCustomMode ? document.getElementById(config.customContainerId) : null;
        const mountTarget = customEl || document.body;
        if (mountTarget && !mountTarget.contains(container)) {
          mountTarget.appendChild(container);
        }
      });
      window._novaBodyObserver.observe(document.body, { childList: true, subtree: false });
    } else if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initBodyObserver, { once: true });
    }
  }

  function attachRouteObserver() {
    if (window._novaRouteObserverAttached) {
      initBodyObserver();
      return;
    }
    window._novaRouteObserverAttached = true;

    let routeChangeTimer = null;
    function handleRouteChange() {
      if (routeChangeTimer) clearTimeout(routeChangeTimer);
      routeChangeTimer = setTimeout(() => {
        mountContainer();
        notifyRouteChange();
      }, 50);
    }

    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);

    const originalPushState = window.history.pushState;
    if (typeof originalPushState === 'function') {
      window.history.pushState = function() {
        const result = originalPushState.apply(this, arguments);
        handleRouteChange();
        return result;
      };
    }

    const originalReplaceState = window.history.replaceState;
    if (typeof originalReplaceState === 'function') {
      window.history.replaceState = function() {
        const result = originalReplaceState.apply(this, arguments);
        handleRouteChange();
        return result;
      };
    }

    initBodyObserver();
  }

  window.__novaWidgetConfigs = window.__novaWidgetConfigs || {};

  function scheduleAutoOpen() {
    if (autoOpenTimer) {
      clearTimeout(autoOpenTimer);
      autoOpenTimer = null;
    }
    if (!config || isOpen) return;
    if (sessionStorage.getItem(storageKeyOpen) !== null) return;
    const resolved = resolveAppearance();
    if (resolved.autoOpen === 'immediately') {
      isOpen = true;
      render();
    } else if (resolved.autoOpen === 'delay') {
      const delayMs = Math.max(1, Math.min(60, Number(resolved.autoOpenDelaySeconds) || 5)) * 1000;
      autoOpenTimer = setTimeout(() => {
        if (!isOpen && sessionStorage.getItem(storageKeyOpen) === null) {
          isOpen = true;
          render();
        }
      }, delayMs);
    }
  }

  async function loadConfig() {
    if (window.__novaWidgetConfigs[widgetToken]) {
      config = window.__novaWidgetConfigs[widgetToken];
      render();
    }
    if (window.__NOVA_PREVIEW_MODE__ === true) {
      if (!window.__novaPreviewMsgListenerAttached) {
        window.__novaPreviewMsgListenerAttached = true;
        window.addEventListener('message', (event) => {
          if (event && event.data && event.data.type === 'NOVA_PREVIEW_UPDATE_CONFIG' && event.data.config) {
            config = event.data.config;
            window.__novaWidgetConfigs[widgetToken] = config;
            render();
          }
        });
      }
      return;
    }
    try {
      const res = await fetch(`${apiBaseUrl}/api/widget/${widgetToken}/config`);
      if (!res.ok) throw new Error("Failed to load config (HTTP " + res.status + ")");
      config = await res.json();
      window.__novaWidgetConfigs[widgetToken] = config;
      render();
      scheduleAutoOpen();
      initContextEngine();
    } catch (err) {
      console.error("NOVA AI Widget Initialization failed:", err);
      if (!config) {
        config = {
          botName: "AI Assistant",
          themeColor: "#8B5CF6",
          welcomeMessage: "Hi there! How can I help you today?",
          onlineStatus: "Online",
          displayMode: "floating",
          position: "bottom-right"
        };
        render();
      }
    }
  }

  function resolveAppearance() {
    const cfg = config || {};
    const themeColor = cfg.themeColor || "#8B5CF6";
    const app = cfg.appearance || {};
    const mode = app.themeMode || "all";
    const isCustom = mode === "custom";
    const isLight = mode === "light";

    const darkBase = {
      widgetBg: "#18181b",
      headerText: "#ffffff",
      aiMsgBg: "#27272a",
      aiMsgText: "#f4f4f5",
      userMsgText: "#ffffff",
      inputBg: "#09090b",
      inputText: "#f4f4f5",
      placeholderText: "#a1a1aa",
      sendBtnIcon: "#ffffff",
      launcherIcon: "#ffffff",
      borderColor: "#27272a",
      statusColor: "#10b981"
    };

    const lightBase = {
      widgetBg: "#ffffff",
      headerText: "#ffffff",
      aiMsgBg: "#f4f4f5",
      aiMsgText: "#18181b",
      userMsgText: "#ffffff",
      inputBg: "#f4f4f5",
      inputText: "#18181b",
      placeholderText: "#71717a",
      sendBtnIcon: "#ffffff",
      launcherIcon: "#ffffff",
      borderColor: "#e4e4e7",
      statusColor: "#10b981"
    };

    const base = isLight ? lightBase : darkBase;
    const secondaryColor = app.secondaryColor || "#6366F1";

    return {
      themeMode: mode,
      secondaryColor,
      widgetBg: (isCustom && app.widgetBg) ? app.widgetBg : base.widgetBg,
      headerBg: (isCustom && app.headerBg) ? app.headerBg : themeColor,
      headerText: (isCustom && app.headerText) ? app.headerText : base.headerText,
      aiMsgBg: (isCustom && app.aiMsgBg) ? app.aiMsgBg : base.aiMsgBg,
      aiMsgText: (isCustom && app.aiMsgText) ? app.aiMsgText : base.aiMsgText,
      userMsgBg: (isCustom && app.userMsgBg) ? app.userMsgBg : themeColor,
      userMsgText: (isCustom && app.userMsgText) ? app.userMsgText : base.userMsgText,
      inputBg: (isCustom && app.inputBg) ? app.inputBg : base.inputBg,
      inputText: (isCustom && app.inputText) ? app.inputText : base.inputText,
      placeholderText: (isCustom && app.placeholderText) ? app.placeholderText : base.placeholderText,
      sendBtnBg: (isCustom && app.sendBtnBg) ? app.sendBtnBg : themeColor,
      sendBtnIcon: (isCustom && app.sendBtnIcon) ? app.sendBtnIcon : base.sendBtnIcon,
      launcherBg: (isCustom && app.launcherBg) ? app.launcherBg : themeColor,
      launcherIcon: (isCustom && app.launcherIcon) ? app.launcherIcon : base.launcherIcon,
      borderColor: (isCustom && app.borderColor) ? app.borderColor : base.borderColor,
      statusColor: app.statusColor || base.statusColor,
      useGradients: Boolean(app.useGradients),
      headerGradient: Boolean(app.headerGradient),
      userBubbleGradient: Boolean(app.userBubbleGradient),
      launcherGradient: Boolean(app.launcherGradient),
      borderWidth: typeof app.borderWidth === "number" ? Math.max(0, Math.min(4, app.borderWidth)) : 1,
      shadowIntensity: app.shadowIntensity || "strong",
      panelRadius: typeof app.panelRadius === "number" ? Math.max(0, Math.min(32, app.panelRadius)) : 16,
      bubbleRadius: typeof app.bubbleRadius === "number" ? Math.max(0, Math.min(24, app.bubbleRadius)) : 16,
      launcherRadius: typeof app.launcherRadius === "number" ? Math.max(0, Math.min(50, app.launcherRadius)) : 50,
      fontFamily: app.fontFamily || "system",
      fontSize: typeof app.fontSize === "number" ? Math.max(12, Math.min(18, app.fontSize)) : 14,
      bubbleStyle: app.bubbleStyle || "rounded",
      panelWidth: typeof app.panelWidth === "number" ? Math.max(280, Math.min(560, app.panelWidth)) : 380,
      panelHeight: typeof app.panelHeight === "number" ? Math.max(400, Math.min(800, app.panelHeight)) : 600,
      mobileBehavior: app.mobileBehavior || "fullscreen",
      launcherSize: app.launcherSize || "md",
      headerTitle: app.headerTitle || "",
      headerSubtitle: app.headerSubtitle || "",
      showHeader: app.showHeader !== false,
      showAvatar: app.showAvatar !== false,
      showStatus: app.showStatus !== false,
      showPoweredBy: app.showPoweredBy !== false,
      messageSpacing: app.messageSpacing || "comfortable",
      messageAlignment: app.messageAlignment || "standard",
      showTypingIndicator: app.showTypingIndicator !== false,
      showTimestamps: Boolean(app.showTimestamps),
      showFeedback: app.showFeedback !== false,
      inputRadius: app.inputRadius || "pill",
      sendButtonStyle: app.sendButtonStyle || "circle",
      showMicrophone: Boolean(app.showMicrophone),
      microphoneEnabled: app.microphoneEnabled !== false,
      voiceLanguage: app.voiceLanguage || "auto",
      allowVisitorVoiceLanguage: app.allowVisitorVoiceLanguage !== false,
      launcherTooltip: app.launcherTooltip || "",
      autoOpen: app.autoOpen || "never",
      autoOpenDelaySeconds: typeof app.autoOpenDelaySeconds === "number" ? app.autoOpenDelaySeconds : 5,
      animationStyle: app.animationStyle || "slide",
      allowExpand: app.allowExpand !== false,
      respectReducedMotion: app.respectReducedMotion !== false
    };
  }

  function getBaseStyles() {
    const themeColor = config.themeColor || "#8B5CF6";
    const r = resolveAppearance();
    const isBottomLeft = config.position === "bottom-left";
    const isSidePanel = config.displayMode === "panel";
    const isFullScreen = config.displayMode === "full-screen";

    const fontMap = {
      system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      inter: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      roboto: '"Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      poppins: '"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      georgia: 'Georgia, "Times New Roman", Times, serif',
      mono: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace'
    };
    const fontStack = fontMap[r.fontFamily] || fontMap.system;

    const shadowMap = {
      none: "none",
      subtle: "0 4px 12px rgba(0,0,0,0.14)",
      medium: "0 12px 28px rgba(0,0,0,0.28)",
      strong: "0 20px 40px rgba(0,0,0,0.42)"
    };
    const shadowValue = shadowMap[r.shadowIntensity] || shadowMap.strong;

    const headerBgStyle = (r.useGradients && r.headerGradient)
      ? `linear-gradient(135deg, ${r.headerBg}, ${r.secondaryColor})`
      : r.headerBg;
    const userMsgBgStyle = (r.useGradients && r.userBubbleGradient)
      ? `linear-gradient(135deg, ${r.userMsgBg}, ${r.secondaryColor})`
      : r.userMsgBg;
    const launcherBgStyle = (r.useGradients && r.launcherGradient)
      ? `linear-gradient(135deg, ${r.launcherBg}, ${r.secondaryColor})`
      : r.launcherBg;

    const bubbleRadius = r.bubbleStyle === "pill" ? 22 : r.bubbleStyle === "sharp" ? 6 : r.bubbleRadius;
    const inputRadius = r.inputRadius === "square" ? "6px" : r.inputRadius === "rounded" ? "12px" : "9999px";
    const sendBtnRadius = r.sendButtonStyle === "square" ? "6px" : r.sendButtonStyle === "rounded" ? "10px" : "50%";
    const launcherPx = r.launcherSize === "sm" ? 48 : r.launcherSize === "lg" ? 64 : 56;
    const msgGap = r.messageSpacing === "compact" ? "8px" : r.messageSpacing === "spacious" ? "20px" : "14px";
    const msgPad = r.messageSpacing === "compact" ? "8px 12px" : r.messageSpacing === "spacious" ? "14px 18px" : "11px 15px";

    const closedTransform = r.animationStyle === "fade"
      ? "none"
      : r.animationStyle === "scale"
        ? "scale(0.9)"
        : r.animationStyle === "none"
          ? "none"
          : "translateY(20px) scale(0.95)";
    const panelTransition = r.animationStyle === "none"
      ? "none"
      : r.animationStyle === "fade"
        ? "opacity 0.25s ease"
        : "opacity 0.3s ease, transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.1)";

    return `
      :host {
        --primary: ${themeColor};
        --secondary: ${r.secondaryColor};
        --widget-bg: ${r.widgetBg};
        --header-bg: ${r.headerBg};
        --header-text: ${r.headerText};
        --ai-msg-bg: ${r.aiMsgBg};
        --ai-msg-text: ${r.aiMsgText};
        --user-msg-bg: ${r.userMsgBg};
        --user-msg-text: ${r.userMsgText};
        --input-bg: ${r.inputBg};
        --input-text: ${r.inputText};
        --placeholder-text: ${r.placeholderText};
        --send-btn-bg: ${r.sendBtnBg};
        --send-btn-icon: ${r.sendBtnIcon};
        --launcher-bg: ${r.launcherBg};
        --launcher-icon: ${r.launcherIcon};
        --border-color: ${r.borderColor};
        --status-color: ${r.statusColor};
        --bg-dark: #09090b;
        --bg-panel: #18181b;
        --border: #27272a;
        --text-main: #f4f4f5;
        --text-muted: #a1a1aa;
        all: initial;
        font-family: ${fontStack};
        position: fixed !important;
        bottom: 0 !important;
        left: 0 !important;
        right: 0 !important;
        top: 0 !important;
        width: 100% !important;
        height: 100% !important;
        z-index: 2147483647 !important;
        pointer-events: none !important;
        overflow: hidden !important;
      }
      
      * { box-sizing: border-box; }

      .widget-wrapper {
        position: fixed;
        z-index: 2147483647;
        pointer-events: none !important;
        width: ${launcherPx}px;
        height: ${launcherPx}px;
        bottom: 24px;
        ${isBottomLeft ? 'left: 24px; right: auto;' : 'right: 24px; left: auto;'}
      }

      .widget-wrapper.draggable-ready {
        bottom: auto !important;
        right: auto !important;
      }

      /* Floating Button Launcher */
      .floating-button {
        width: 100%;
        height: 100%;
        border-radius: ${r.launcherRadius}%;
        background: ${launcherBgStyle};
        color: var(--launcher-icon);
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 10px 25px rgba(0,0,0,0.25);
        cursor: pointer;
        border: none;
        outline: none;
        transition: transform 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
        pointer-events: auto !important;
        position: relative;
      }
      .floating-button:hover { transform: scale(1.08); }
      .floating-button svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; }

      .launcher-tooltip {
        position: absolute;
        top: 50%;
        transform: translateY(-50%);
        ${isBottomLeft ? 'left: calc(100% + 12px); right: auto;' : 'right: calc(100% + 12px); left: auto;'}
        background: var(--widget-bg);
        color: var(--ai-msg-text);
        border: 1px solid var(--border-color);
        padding: 6px 12px;
        border-radius: 9999px;
        font-size: 12px;
        font-weight: 500;
        white-space: nowrap;
        box-shadow: 0 6px 16px rgba(0,0,0,0.2);
        pointer-events: auto !important;
        cursor: pointer;
      }

      /* Chat Panel */
      .chat-panel {
        position: ${isFullScreen ? 'fixed' : isSidePanel ? 'fixed' : 'absolute'};
        ${isFullScreen
          ? 'top: 0; left: 0; right: 0; bottom: 0; width: 100vw; height: 100vh; max-height: 100vh; border-radius: 0;'
          : isSidePanel
            ? `top: 16px; bottom: 16px; ${isBottomLeft ? 'left: 16px; right: auto;' : 'right: 16px; left: auto;'} width: ${r.panelWidth}px; max-width: calc(100vw - 32px); height: calc(100vh - 32px); max-height: calc(100vh - 32px); border-radius: ${r.panelRadius}px;`
            : `bottom: calc(100% + 18px); ${isBottomLeft ? 'left: 0; right: auto; transform-origin: bottom left;' : 'right: 0; left: auto; transform-origin: bottom right;'} width: ${r.panelWidth}px; max-width: calc(100vw - 32px); height: ${r.panelHeight}px; max-height: calc(100vh - 100px); border-radius: ${r.panelRadius}px;`
        }
        background-color: var(--widget-bg);
        border: ${isFullScreen ? '0' : `${r.borderWidth}px solid var(--border-color)`};
        overflow: hidden;
        display: flex;
        flex-direction: column;
        box-shadow: ${shadowValue};
        opacity: 0;
        transform: ${closedTransform};
        pointer-events: none !important;
        transition: ${panelTransition};
      }

      .chat-panel.expanded:not(.is-fullscreen) {
        width: min(540px, calc(100vw - 48px)) !important;
        height: min(760px, calc(100vh - 96px)) !important;
      }

      .widget-wrapper.align-top .chat-panel {
        bottom: auto;
        top: calc(100% + 18px);
        transform-origin: top right;
      }
      .widget-wrapper.align-left .chat-panel {
        right: auto;
        left: 0;
        transform-origin: bottom left;
      }
      .widget-wrapper.align-top.align-left .chat-panel {
        bottom: auto;
        top: calc(100% + 18px);
        right: auto;
        left: 0;
        transform-origin: top left;
      }

      .chat-panel.open {
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto !important;
      }

      @media (max-width: 1024px) and (min-width: 769px) {
        .chat-panel:not(.is-fullscreen) {
          width: min(${r.panelWidth}px, calc(100vw - 48px));
          height: min(${r.panelHeight}px, calc(100vh - 96px));
        }
      }

      @media (max-width: 768px) {
        ${r.mobileBehavior === 'compact' && !isFullScreen ? `
        .chat-panel {
          position: fixed !important;
          bottom: 84px !important;
          ${isBottomLeft ? 'left: 16px !important; right: auto !important;' : 'right: 16px !important; left: auto !important;'}
          top: auto !important;
          width: calc(100vw - 32px) !important;
          max-width: ${r.panelWidth}px !important;
          height: min(72vh, ${r.panelHeight}px) !important;
          max-height: 75vh !important;
          border-radius: ${r.panelRadius}px !important;
        }
        ` : `
        .chat-panel {
          position: fixed !important;
          top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important;
          width: 100% !important; height: 100% !important; max-width: 100% !important; max-height: 100% !important;
          border-radius: 0 !important;
          transform: translateY(100%);
        }
        `}
        .chat-panel.open { transform: translateY(0) scale(1); }
      }

      ${r.respectReducedMotion ? `
      @media (prefers-reduced-motion: reduce) {
        .chat-panel, .floating-button, .typing-dot, .send-btn, .fb-btn, .mic-btn, .message, .status-dot, .voice-dot, .voice-wave-bar {
          transition: none !important;
          animation: none !important;
        }
      }
      ` : ''}

      .header {
        background: ${headerBgStyle};
        padding: 14px 16px;
        color: var(--header-text);
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: ${r.borderWidth}px solid var(--border-color);
      }

      .header-info { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .header-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .avatar { 
        width: 34px; height: 34px; border-radius: 50%; 
        background: rgba(255,255,255,0.2); 
        color: var(--header-text);
        display: flex; align-items: center; justify-content: center; font-weight: bold;
        overflow: hidden; flex-shrink: 0;
      }
      .avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .title { font-weight: 600; font-size: 15px; margin: 0; line-height: 1.2; color: var(--header-text); }
      .subtitle { font-size: 11px; opacity: 0.9; margin-top: 2px; color: var(--header-text); display: flex; align-items: center; gap: 5px; }
      .status-dot {
        width: 7px; height: 7px; border-radius: 50%; background-color: var(--status-color); display: inline-block; flex-shrink: 0;
        box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.25);
        animation: statusPulse 2.4s ease-in-out infinite;
      }
      @keyframes statusPulse {
        0%, 100% { box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.25); }
        50% { box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.1); }
      }
      
      .close-btn, .expand-btn { 
        background: none; border: none; color: var(--header-text); cursor: pointer; padding: 4px; opacity: 0.8; display: flex; align-items: center; justify-content: center; border-radius: 6px;
      }
      .close-btn:hover, .expand-btn:hover { opacity: 1; background: rgba(255,255,255,0.12); }
      .floating-close-fallback {
        position: absolute; top: 10px; right: 10px; z-index: 5;
        background: rgba(0,0,0,0.35); color: #fff; border: none; border-radius: 50%;
        width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; cursor: pointer;
      }
      
      .messages {
        flex: 1;
        padding: 16px;
        overflow-y: auto;
        background-color: var(--widget-bg);
        display: flex;
        flex-direction: column;
        gap: ${msgGap};
      }

      * {
        scrollbar-width: thin;
        scrollbar-color: #52525b transparent;
      }

      ::-webkit-scrollbar { width: 6px; height: 6px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: #52525b; border-radius: 9999px; }
      ::-webkit-scrollbar-thumb:hover { background: #71717a; }

      .message {
        max-width: 85%;
        font-size: ${r.fontSize}px;
        line-height: 1.5;
        padding: ${msgPad};
        border-radius: ${bubbleRadius}px;
        word-wrap: break-word;
        animation: ${r.animationStyle === 'none' ? 'none' : 'msgIn 0.2s ease-out'};
      }
      @keyframes msgIn {
        from { opacity: 0; transform: translateY(6px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .message.bot {
        align-self: flex-start;
        background-color: var(--ai-msg-bg);
        color: var(--ai-msg-text);
        border: ${r.bubbleStyle === 'bordered' ? Math.max(1, r.borderWidth) : r.borderWidth}px solid var(--border-color);
        border-bottom-left-radius: 4px;
      }

      .message.user {
        align-self: ${r.messageAlignment === 'left' ? 'flex-start' : 'flex-end'};
        background: ${userMsgBgStyle};
        color: var(--user-msg-text);
        border: ${r.bubbleStyle === 'bordered' ? `1px solid ${r.secondaryColor}` : 'none'};
        border-bottom-right-radius: ${r.messageAlignment === 'left' ? `${bubbleRadius}px` : '4px'};
      }

      .msg-timestamp {
        display: block;
        font-size: 10px;
        opacity: 0.6;
        margin-top: 4px;
      }

      .input-area {
        padding: 12px 16px;
        background-color: var(--widget-bg);
        border-top: ${r.borderWidth}px solid var(--border-color);
      }

      .input-wrapper {
        display: flex;
        flex-direction: column;
        background: var(--input-bg);
        border: ${r.borderWidth}px solid var(--border-color);
        border-radius: ${inputRadius === '9999px' ? '22px' : inputRadius};
        padding: 4px 6px 4px 14px;
        gap: 4px;
        transition: border-color 0.2s ease, box-shadow 0.2s ease;
      }

      .input-wrapper:focus-within,
      .input-wrapper[data-voice-state="listening"],
      .input-wrapper[data-voice-state="speech"],
      .input-wrapper[data-voice-state="processing"] {
        border-color: var(--primary);
        box-shadow: 0 0 0 2px rgba(139, 92, 246, 0.2);
      }

      .composer-main-row {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        min-width: 0;
      }

      .input-wrapper input {
        flex: 1;
        min-width: 0;
        background: none;
        border: none;
        color: var(--input-text);
        padding: 8px 0;
        font-family: ${fontStack};
        font-size: ${r.fontSize}px;
        outline: none;
      }
      .input-wrapper input::placeholder {
        color: var(--placeholder-text);
        opacity: 0.85;
      }

      .mic-btn {
        background: none;
        border: none;
        color: var(--placeholder-text);
        width: 32px; height: 32px;
        border-radius: 50%;
        display: flex; align-items: center; justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
      }
      .mic-btn:hover:not(:disabled) { color: var(--input-text); background: rgba(255,255,255,0.08); }
      .mic-btn.listening {
        color: #ef4444;
        background: rgba(239, 68, 68, 0.16);
        box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.35);
        animation: micPulse 1.6s ease-in-out infinite;
      }
      @keyframes micPulse {
        0%, 100% { box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.35); }
        50% { box-shadow: 0 0 0 5px rgba(239, 68, 68, 0.12); }
      }
      .mic-btn:disabled { opacity: 0.38; cursor: not-allowed; }
      .mic-btn svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; }

      .voice-status-bar {
        display: none;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 6px 6px 6px 2px;
        border-top: 1px solid var(--border-color);
        font-size: 11px;
        color: var(--input-text);
        width: 100%;
        min-width: 0;
      }
      .voice-status-bar.visible { display: flex; }
      .voice-status-bar.error { color: #f87171; border-top-color: rgba(239, 68, 68, 0.35); }
      .voice-status-left { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
      .voice-dot { width: 7px; height: 7px; border-radius: 50%; background: #ef4444; flex-shrink: 0; }
      .voice-state-label { font-size: 11px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .voice-waveform {
        display: flex;
        align-items: center;
        gap: 2.5px;
        height: 20px;
        flex: 1;
        min-width: 48px;
        max-width: 140px;
        overflow: hidden;
      }
      .voice-wave-bar {
        width: 2.5px;
        height: 4px;
        border-radius: 9999px;
        background: var(--primary);
        opacity: 0.85;
        transition: height 0.08s ease;
        flex-shrink: 0;
      }
      .voice-waveform[data-waveform-mode="fallback"] .voice-wave-bar {
        animation: voiceWaveFallback 0.9s ease-in-out infinite alternate;
      }
      .voice-waveform[data-waveform-mode="fallback"] .voice-wave-bar:nth-child(2n) { animation-delay: 0.15s; }
      .voice-waveform[data-waveform-mode="fallback"] .voice-wave-bar:nth-child(3n) { animation-delay: 0.3s; }
      .voice-waveform[data-waveform-mode="fallback"] .voice-wave-bar:nth-child(5n) { animation-delay: 0.45s; }
      @keyframes voiceWaveFallback {
        from { height: 4px; opacity: 0.55; }
        to { height: 16px; opacity: 0.95; }
      }
      .voice-status-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .voice-lang-select {
        background: rgba(255,255,255,0.08);
        color: inherit;
        border: 1px solid var(--border-color);
        border-radius: 6px;
        padding: 2px 5px;
        font-size: 10px;
        font-weight: 500;
        cursor: pointer;
        outline: none;
      }
      .voice-action-btn {
        background: rgba(255,255,255,0.09);
        color: inherit;
        border: 1px solid var(--border-color);
        border-radius: 6px;
        padding: 3px 8px;
        font-size: 10px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .voice-action-btn:hover { background: rgba(255,255,255,0.18); }
      .voice-action-btn.stop-primary {
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.35);
        color: #fca5a5;
      }

      .send-btn {
        background: var(--send-btn-bg);
        color: var(--send-btn-icon);
        border: none;
        width: 32px; height: 32px;
        border-radius: ${sendBtnRadius};
        display: flex; align-items: center; justify-content: center;
        cursor: pointer;
        transition: transform 0.15s ease, opacity 0.15s ease;
        flex-shrink: 0;
      }
      .send-btn:hover:not(:disabled) { transform: scale(1.05); }
      .send-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .send-btn svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.2; }

      .powered-by {
        text-align: center;
        font-size: 10px;
        color: var(--placeholder-text);
        opacity: 0.7;
        margin-top: 6px;
      }

      .typing-indicator {
        display: none;
        align-items: center;
        gap: 4px;
        padding: 12px 16px;
        background-color: var(--ai-msg-bg);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        border-bottom-left-radius: 4px;
        align-self: flex-start;
        width: fit-content;
      }
      .typing-indicator.visible { display: flex; }
      .typing-dot { width: 6px; height: 6px; background: var(--placeholder-text); border-radius: 50%; animation: typing 1.4s infinite ease-in-out both; }
      .typing-dot:nth-child(1) { animation-delay: -0.32s; }
      .typing-dot:nth-child(2) { animation-delay: -0.16s; }
      @keyframes typing { 0%, 80%, 100% { transform: scale(0); } 40% { transform: scale(1); } }

      .feedback-actions {
        display: flex;
        gap: 6px;
        margin-top: 8px;
        border-top: 1px solid var(--border-color);
        padding-top: 6px;
      }
      .fb-btn {
        background: none;
        border: none;
        cursor: pointer;
        opacity: 0.7;
        font-size: 14px;
        padding: 4px 6px;
        border-radius: 4px;
        transition: opacity 0.2s, transform 0.2s, background-color 0.2s;
      }
      .fb-btn:hover:not(:disabled), .fb-btn:focus-visible:not(:disabled) {
        opacity: 1;
        transform: scale(1.15);
        background-color: rgba(255, 255, 255, 0.05);
        outline: none;
      }
      .fb-btn.submitted { opacity: 1; cursor: pointer; background-color: rgba(255, 255, 255, 0.12); border-radius: 4px; }
      .fb-btn:disabled { cursor: default; opacity: 0.4; }
      .fb-submitted-check {
        font-size: 10px;
        color: var(--primary);
        margin-left: 2px;
      }

      .nova-rich-link {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: ${r.themeMode === 'light' ? 'var(--primary)' : 'color-mix(in srgb, var(--primary) 40%, #ffffff)'};
        background: ${r.themeMode === 'light' ? 'color-mix(in srgb, var(--primary) 10%, transparent)' : 'color-mix(in srgb, var(--primary) 18%, transparent)'};
        border: 1px solid ${r.themeMode === 'light' ? 'color-mix(in srgb, var(--primary) 28%, transparent)' : 'color-mix(in srgb, var(--primary) 38%, transparent)'};
        border-radius: 6px;
        padding: 2px 7px;
        margin: 1px 2px;
        text-decoration: none;
        font-weight: 500;
        font-size: 0.92em;
        line-height: 1.35;
        max-width: 100%;
        word-break: break-word;
        vertical-align: middle;
        transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }
      .nova-rich-link:hover {
        background: ${r.themeMode === 'light' ? 'color-mix(in srgb, var(--primary) 18%, transparent)' : 'color-mix(in srgb, var(--primary) 28%, transparent)'};
        border-color: var(--primary);
        text-decoration: underline;
      }
      .message.user .nova-rich-link {
        color: var(--user-msg-text);
        background: rgba(255, 255, 255, 0.16);
        border-color: rgba(255, 255, 255, 0.32);
      }
      .message.user .nova-rich-link:hover {
        background: rgba(255, 255, 255, 0.24);
        border-color: rgba(255, 255, 255, 0.55);
      }
      .nova-rich-link:focus-visible {
        outline: 2px solid var(--primary);
        outline-offset: 2px;
      }
      .nova-rich-link-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 14px;
        height: 14px;
      }
      .nova-rich-link-icon svg {
        width: 14px;
        height: 14px;
        display: block;
      }

      ${config.customCss || ''}
    `;
  }

  let chatHistory = [];
  try {
    const saved = sessionStorage.getItem(storageKeyHistory);
    if (saved) {
      chatHistory = JSON.parse(saved);
      if (!Array.isArray(chatHistory)) chatHistory = [];
    }
  } catch (e) {
    chatHistory = [];
  }

  function saveHistory(history) {
    const capped = history.slice(-50);
    try {
      sessionStorage.setItem(storageKeyHistory, JSON.stringify(capped));
    } catch (e) {
      console.warn("NOVA AI Widget: failed to save chat history to sessionStorage:", e);
    }
  }

  function formatTimestamp(ts) {
    try {
      return new Date(ts || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function appendTimestamp(msgDiv, ts) {
    const r = resolveAppearance();
    if (!r.showTimestamps) return;
    const timeEl = document.createElement('span');
    timeEl.className = 'msg-timestamp';
    timeEl.textContent = formatTimestamp(ts);
    msgDiv.appendChild(timeEl);
  }

  function renderMessages() {
    const messagesContainer = shadow.querySelector('#messages-container');
    if (!messagesContainer) return;
    const r = resolveAppearance();
    
    messagesContainer.innerHTML = '';
    
    if (config && config.welcomeMessage) {
      const welcomeDiv = document.createElement('div');
      welcomeDiv.className = 'message bot';
      welcomeDiv.innerHTML = formatMessageText(config.welcomeMessage);
      appendTimestamp(welcomeDiv, Date.now());
      messagesContainer.appendChild(welcomeDiv);
    }
    
    chatHistory.forEach(msg => {
      const msgDiv = document.createElement('div');
      msgDiv.className = `message ${msg.role === 'assistant' ? 'bot' : 'user'}`;
      msgDiv.innerHTML = formatMessageText(msg.content);
      appendTimestamp(msgDiv, msg.timestamp);
      messagesContainer.appendChild(msgDiv);
    });
    
    const typingIndicator = document.createElement('div');
    typingIndicator.className = 'typing-indicator';
    typingIndicator.id = 'typing-indicator';
    typingIndicator.innerHTML = r.showTypingIndicator
      ? '<div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>'
      : '';
    messagesContainer.appendChild(typingIndicator);
    
    scrollToBottom();
  }

  function escapeHtmlText(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function getPlatformIconSvg(platform) {
    switch (platform) {
      case "instagram":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>';
      case "facebook":
        return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>';
      case "youtube":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/><polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" fill="currentColor" stroke="none"/></svg>';
      case "linkedin":
        return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg>';
      case "github":
        return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/></svg>';
      case "twitter":
        return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
      case "whatsapp":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
      case "telegram":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';
      case "tiktok":
        return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/></svg>';
      case "email":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';
      case "phone":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
      default:
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
    }
  }

  function hostMatchesDomain(hostname, domain) {
    return hostname === domain || hostname.endsWith("." + domain);
  }

  function detectPlatformFromUrl(parsedUrl) {
    const host = (parsedUrl.hostname || "").toLowerCase();
    const path = (parsedUrl.pathname || "").toLowerCase();

    if (hostMatchesDomain(host, "instagram.com") || hostMatchesDomain(host, "instagr.am")) {
      return { platform: "instagram", defaultLabel: "Instagram Profile" };
    }
    if (hostMatchesDomain(host, "facebook.com") || hostMatchesDomain(host, "fb.com") || hostMatchesDomain(host, "fb.me")) {
      return { platform: "facebook", defaultLabel: "Facebook Page" };
    }
    if (hostMatchesDomain(host, "youtube.com") || hostMatchesDomain(host, "youtu.be")) {
      const isVideo = hostMatchesDomain(host, "youtu.be") || path.startsWith("/watch") || path.startsWith("/shorts");
      return { platform: "youtube", defaultLabel: isVideo ? "YouTube Video" : "YouTube Channel" };
    }
    if (hostMatchesDomain(host, "linkedin.com")) {
      return { platform: "linkedin", defaultLabel: "LinkedIn Profile" };
    }
    if (hostMatchesDomain(host, "github.com")) {
      const segments = path.split("/").filter(Boolean);
      return { platform: "github", defaultLabel: segments.length >= 2 ? "GitHub Repository" : "GitHub Profile" };
    }
    if (hostMatchesDomain(host, "x.com") || hostMatchesDomain(host, "twitter.com")) {
      return { platform: "twitter", defaultLabel: "X (Twitter) Profile" };
    }
    if (hostMatchesDomain(host, "wa.me") || hostMatchesDomain(host, "whatsapp.com")) {
      return { platform: "whatsapp", defaultLabel: "WhatsApp Chat" };
    }
    if (hostMatchesDomain(host, "t.me") || hostMatchesDomain(host, "telegram.me") || hostMatchesDomain(host, "telegram.org")) {
      return { platform: "telegram", defaultLabel: "Telegram" };
    }
    if (hostMatchesDomain(host, "tiktok.com")) {
      return { platform: "tiktok", defaultLabel: "TikTok Profile" };
    }
    return { platform: "website", defaultLabel: host.replace(/^www\./, "") || "Website" };
  }

  function validateAndBuildSafeAnchor(rawHref, customLabel) {
    if (!rawHref || typeof rawHref !== "string") return null;
    const trimmed = rawHref.trim();
    if (!trimmed) return null;

    // Reject dangerous schemes explicitly
    if (/^(javascript|data|file|vbscript|blob):/i.test(trimmed)) {
      return null;
    }

    if (/^mailto:/i.test(trimmed)) {
      const addr = trimmed.slice(7).split("?")[0].trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return null;
      const label = customLabel && customLabel.trim() ? customLabel.trim() : addr;
      return `<a class="nova-rich-link" href="${escapeHtmlText("mailto:" + addr)}"><span class="nova-rich-link-icon">${getPlatformIconSvg("email")}</span><span>${escapeHtmlText(label)}</span></a>`;
    }

    if (/^tel:/i.test(trimmed)) {
      const num = trimmed.slice(4).trim();
      const digits = num.replace(/[^\d]/g, "");
      if (digits.length < 7 || digits.length > 15) return null;
      const label = customLabel && customLabel.trim() ? customLabel.trim() : num;
      return `<a class="nova-rich-link" href="${escapeHtmlText("tel:" + num)}"><span class="nova-rich-link-icon">${getPlatformIconSvg("phone")}</span><span>${escapeHtmlText(label)}</span></a>`;
    }

    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_) {
      return null;
    }

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      // Allow localhost only if explicit http://localhost
      if (parsed.hostname !== "localhost") return null;
    }

    const info = detectPlatformFromUrl(parsed);
    const label = customLabel && customLabel.trim() ? customLabel.trim() : info.defaultLabel;
    const safeHref = escapeHtmlText(parsed.toString());
    return `<a class="nova-rich-link" href="${safeHref}" target="_blank" rel="noopener noreferrer"><span class="nova-rich-link-icon">${getPlatformIconSvg(info.platform)}</span><span>${escapeHtmlText(label)}</span></a>`;
  }

  function formatMessageText(text, isFinal) {
    if (!text) return "";
    const finalRender = isFinal !== false;
    let working = String(text);

    // During streaming, hold back a trailing incomplete URL or incomplete markdown link
    // so partial chunks are never turned into broken anchors.
    let trailingIncomplete = "";
    if (!finalRender) {
      const incompleteMd = working.match(/\[[^\]]*\]\([^)]*$/);
      const incompleteUrl = working.match(/https?:\/\/[^\s<>"']*$/i);
      if (incompleteMd) {
        trailingIncomplete = incompleteMd[0];
        working = working.slice(0, working.length - trailingIncomplete.length);
      } else if (incompleteUrl) {
        trailingIncomplete = incompleteUrl[0];
        working = working.slice(0, working.length - trailingIncomplete.length);
      }
    }

    const tokens = [];
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000NOVALINK_${idx}\u0000`;
    };

    // 0. Protect redacted privacy placeholders from ever being linkified
    working = working.replace(/\[(?:[^\]]*(?:withheld|redacted)[^\]]*)\]/gi, (m) => stash(escapeHtmlText(m)));

    // 1. Markdown links: [label](url)
    working = working.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, label, url) => {
      const anchor = validateAndBuildSafeAnchor(url, label);
      return anchor ? stash(anchor) : escapeHtmlText(full);
    });

    // 2. Bare HTTP/HTTPS URLs
    working = working.replace(/https?:\/\/[^\s<>"'\u0000]+/gi, (rawUrl) => {
      let cleanUrl = rawUrl;
      let trailing = "";
      while (/[.,;:!?)]$/.test(cleanUrl)) {
        if (cleanUrl.endsWith(")") && (cleanUrl.match(/\(/g) || []).length >= (cleanUrl.match(/\)/g) || []).length) {
          break;
        }
        trailing = cleanUrl.slice(-1) + trailing;
        cleanUrl = cleanUrl.slice(0, -1);
      }
      const anchor = validateAndBuildSafeAnchor(cleanUrl, null);
      return anchor ? stash(anchor) + trailing : rawUrl;
    });

    // 3. Bare email addresses
    working = working.replace(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, (email) => {
      const anchor = validateAndBuildSafeAnchor("mailto:" + email, email);
      return anchor ? stash(anchor) : email;
    });

    // 4. Bare phone numbers (international or formatted, >= 8 digits, not inside tokens)
    working = working.replace(/(?:^|[\s:(])(\+?\d[\d\s\-().]{6,16}\d)(?=$|[\s.,;:!?)])/g, (full, num) => {
      const digits = num.replace(/[^\d]/g, "");
      if (digits.length < 8 || digits.length > 15) return full;
      const prefix = full.slice(0, full.length - num.length);
      const cleanTel = num.replace(/[\s().-]+/g, (m) => (m === "-" ? "-" : "")).replace(/^00/, "+");
      const anchor = validateAndBuildSafeAnchor("tel:" + cleanTel, num.trim());
      return anchor ? prefix + stash(anchor) : full;
    });

    let escaped = escapeHtmlText(working + trailingIncomplete);
    escaped = escaped.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    escaped = escaped.replace(/^\*\s+(.*?)$/gm, "&bull; $1");
    escaped = escaped.replace(/\n/g, "<br>");

    // Restore safe link HTML tokens
    escaped = escaped.replace(/\u0000NOVALINK_(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || "");
    return escaped;
  }
  window.__novaFormatMessageText = formatMessageText;

  function renderAvatarHtml(r) {
    if (!r.showAvatar) return '';
    const botName = config.botName || "AI Assistant";
    const initial = escapeHtmlText(botName.charAt(0).toUpperCase() || "A");
    const avatarUrl = config.botAvatar && typeof config.botAvatar === "string" ? config.botAvatar.trim() : "";
    if (avatarUrl && (/^https?:\/\//i.test(avatarUrl) || avatarUrl.startsWith("/") || /^data:image\//i.test(avatarUrl))) {
      return `<div class="avatar"><img src="${escapeHtmlText(avatarUrl)}" alt="${escapeHtmlText(botName)}" onerror="this.style.display='none';this.parentNode.textContent='${initial}';" /></div>`;
    }
    return `<div class="avatar">${initial}</div>`;
  }

  function renderComposerHtml(r) {
    if (config.isLocked) {
      return `
        <div style="text-align: center; color: var(--text-muted); font-size: 13px; font-weight: 500; padding: 4px 8px;">
          🔒 Chat disabled: ${escapeHtmlText(config.lockedReason || "Subscription or Trial expired.")}
        </div>
      `;
    }
    const micHtml = r.showMicrophone ? `
      <button type="button" class="mic-btn" id="mic-btn" ${r.microphoneEnabled ? '' : 'disabled aria-disabled="true"'} title="${r.microphoneEnabled ? 'Voice input' : 'Microphone disabled'}" aria-label="Voice input">
        <svg viewBox="0 0 24 24"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
      </button>
    ` : '';
    const savedLang = sessionStorage.getItem(storageKeyVoiceLang);
    const activeVoiceLang = savedLang || r.voiceLanguage || 'auto';
    const langSelectorHtml = (r.showMicrophone && r.allowVisitorVoiceLanguage) ? `
      <select class="voice-lang-select" id="voice-lang-select" aria-label="Voice input language" title="Voice input language">
        <option value="auto" ${activeVoiceLang === 'auto' ? 'selected' : ''}>Auto</option>
        <option value="en-IN" ${activeVoiceLang === 'en-IN' ? 'selected' : ''}>EN (IN)</option>
        <option value="ta-IN" ${activeVoiceLang === 'ta-IN' ? 'selected' : ''}>தமிழ் (TA)</option>
      </select>
    ` : '';
    const waveformBarsHtml = Array.from({ length: 16 }, () => '<span class="voice-wave-bar"></span>').join('');
    return `
      <form id="chat-form" class="input-wrapper" data-voice-state="idle">
        <div class="composer-main-row">
          <input type="text" id="chat-input" placeholder="${escapeHtmlText(config.inputPlaceholder || "Ask a question...")}" autocomplete="off" aria-label="${escapeHtmlText(config.inputPlaceholder || "Type a message")}">
          ${micHtml}
          <button type="submit" class="send-btn" aria-label="Send message">
             <svg viewBox="0 0 24 24"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
          </button>
        </div>
        <div class="voice-status-bar" id="voice-status-bar" role="status" aria-live="polite">
          <div class="voice-status-left">
            <span class="voice-dot" id="voice-dot"></span>
            <span class="voice-state-label" id="voice-status-text">Listening…</span>
            <div class="voice-waveform" id="voice-waveform" data-waveform-mode="fallback" aria-hidden="true">${waveformBarsHtml}</div>
          </div>
          <div class="voice-status-actions">
            ${langSelectorHtml}
            <button type="button" class="voice-action-btn stop-primary" id="voice-stop-btn" aria-label="Stop voice recording">Stop</button>
            <button type="button" class="voice-action-btn" id="voice-cancel-btn" aria-label="Cancel voice recording">Cancel</button>
          </div>
        </div>
      </form>
      ${r.showPoweredBy ? `<div class="powered-by">Powered by NOVA AI</div>` : ''}
    `;
  }

  function render() {
    mountContainer();
    attachRouteObserver();

    const r = resolveAppearance();
    const hasCustomEl = !!(config.displayMode === 'custom' && config.customContainerId && document.getElementById(config.customContainerId));
    const isCustom = config.displayMode === 'custom' && hasCustomEl;
    const isFullScreen = config.displayMode === 'full-screen';
    const titleText = escapeHtmlText(r.headerTitle || config.botName || "AI Assistant");
    const subtitleText = escapeHtmlText(r.headerSubtitle || config.onlineStatus || "Online");

    const headerHtml = r.showHeader ? `
      <div class="header">
        <div class="header-info">
          ${renderAvatarHtml(r)}
          <div>
            <div class="title">${titleText}</div>
            ${r.showStatus ? `<div class="subtitle"><span class="status-dot"></span>${subtitleText}</div>` : (r.headerSubtitle ? `<div class="subtitle">${subtitleText}</div>` : '')}
          </div>
        </div>
        ${!isCustom ? `
        <div class="header-actions">
          ${r.allowExpand && !isFullScreen ? `
          <button type="button" class="expand-btn" aria-label="${isExpanded ? 'Minimize chat' : 'Expand chat'}" title="${isExpanded ? 'Minimize' : 'Expand'}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${isExpanded ? '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>' : '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'}</svg>
          </button>
          ` : ''}
          <button type="button" class="close-btn" aria-label="Close chat">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        ` : ''}
      </div>
    ` : (!isCustom ? `
      <button type="button" class="close-btn floating-close-fallback" aria-label="Close chat">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    ` : '');

    shadow.innerHTML = `
      <style>${getBaseStyles()}</style>
      <div class="widget-wrapper" id="widget-wrapper">
        ${!isCustom ? `
        <div class="chat-panel ${isOpen ? 'open' : ''} ${isExpanded ? 'expanded' : ''} ${isFullScreen ? 'is-fullscreen' : ''}">
          ${headerHtml}
          <div class="messages" id="messages-container"></div>
          ${shouldRenderDebugPanel() ? `
          <div class="debug-panel" id="debug-panel" style="font-size: 11px; background: #000; color: #0f0; padding: 8px; border-top: 1px solid #27272a; max-height: 120px; overflow-y: auto; font-family: monospace;">
            <div style="font-weight:bold; margin-bottom: 4px;">🛠️ Context Engine Debug</div>
            <div id="debug-status">Status: Waiting for engine...</div>
            <div id="debug-stats"></div>
          </div>
          ` : ''}
          <div class="input-area">
            ${renderComposerHtml(r)}
          </div>
        </div>
        ${r.launcherTooltip && !isOpen ? `<div class="launcher-tooltip" id="launcher-tooltip">${escapeHtmlText(r.launcherTooltip)}</div>` : ''}
        <button class="floating-button" aria-label="Open chat" style="${isOpen ? 'display:none;' : ''}">
          <svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        </button>
        ` : `
          <!-- Custom Container Mode is just the panel always open -->
          <div class="chat-panel open" style="position:relative; bottom:0; right:0; width:100%; height:100%; transform:none;">
            ${headerHtml}
            <div class="messages" id="messages-container"></div>
            ${shouldRenderDebugPanel() ? `
            <div class="debug-panel" id="debug-panel" style="font-size: 11px; background: #000; color: #0f0; padding: 8px; border-top: 1px solid #27272a; max-height: 120px; overflow-y: auto; font-family: monospace;">
              <div style="font-weight:bold; margin-bottom: 4px;">🛠️ Context Engine Debug</div>
              <div id="debug-status">Status: Waiting for engine...</div>
              <div id="debug-stats"></div>
            </div>
            ` : ''}
             <div class="input-area">
               ${renderComposerHtml(r)}
             </div>
          </div>
        `}
      </div>
    `;

    renderMessages();
    bindEvents();
  }

  function bindEvents() {
    const r = resolveAppearance();
    const fab = shadow.querySelector('.floating-button');
    const tooltip = shadow.querySelector('#launcher-tooltip');
    const closeBtn = shadow.querySelector('.close-btn');
    const expandBtn = shadow.querySelector('.expand-btn');
    const micBtn = shadow.querySelector('#mic-btn');
    const panel = shadow.querySelector('.chat-panel');
    const form = shadow.querySelector('#chat-form');
    const input = shadow.querySelector('#chat-input');
    const sendBtn = shadow.querySelector('.send-btn');
    const messagesContainer = shadow.querySelector('#messages-container');
    const typingIndicator = shadow.querySelector('#typing-indicator');
    const defaultSendBtnHtml = sendBtn ? sendBtn.innerHTML : '';

    let activeAbortController = null;
    let isSending = false;
    let activeRequestSeq = 0;

    if (sendBtn) {
      sendBtn.addEventListener('click', (e) => {
        if (isSending && activeAbortController) {
          e.preventDefault();
          e.stopPropagation();
          activeAbortController.abort();
        }
      });
    }

    window.addEventListener('beforeunload', () => {
      if (activeAbortController) {
        activeAbortController.abort();
      }
    });

    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let wrapperStartLeft = 0;
    let wrapperStartTop = 0;
    
    const wrapper = shadow.querySelector('.widget-wrapper');
    const header = shadow.querySelector('.header');

    // Initialize top/left positioning from current rendered position
    function initDraggablePosition() {
      const hostRect = container.getBoundingClientRect();
      const rect = wrapper.getBoundingClientRect();
      wrapper.style.left = (rect.left - hostRect.left) + 'px';
      wrapper.style.top = (rect.top - hostRect.top) + 'px';
      wrapper.style.right = 'auto';
      wrapper.style.bottom = 'auto';
      wrapper.classList.add('draggable-ready');
      updateAlignment();
    }

    function updateAlignment() {
      if (!wrapper.classList.contains('draggable-ready')) return;
      const rect = wrapper.getBoundingClientRect();
      const isTopHalf = rect.top < window.innerHeight / 2;
      const isLeftHalf = rect.left < window.innerWidth / 2;
      
      if (isTopHalf) wrapper.classList.add('align-top');
      else wrapper.classList.remove('align-top');
      
      if (isLeftHalf) wrapper.classList.add('align-left');
      else wrapper.classList.remove('align-left');
    }

    function clampToViewport(left, top) {
      let w = 56, h = 56;
      let minLeft = 0;
      let minTop = 0;
      let maxLeft = window.innerWidth - w;
      let maxTop = window.innerHeight - h;

      if (isOpen) {
        // Constrain so the chat panel itself stays within the screen
        const panelW = 380;
        const panelH = Math.min(600, window.innerHeight - 100);
        const isAlignTop = wrapper.classList.contains('align-top');
        const isAlignLeft = wrapper.classList.contains('align-left');

        if (isAlignLeft) {
          minLeft = 0;
          maxLeft = window.innerWidth - panelW;
        } else {
          minLeft = panelW - w;
          maxLeft = window.innerWidth - w;
        }

        if (isAlignTop) {
          minTop = 0;
          maxTop = window.innerHeight - h - 24 - panelH;
        } else {
          maxTop = window.innerHeight - h;
          minTop = panelH + 24;
        }
        
        // Failsafe for small screens to just clamp to viewport
        if (maxLeft < minLeft) maxLeft = minLeft;
        if (maxTop < minTop) maxTop = minTop;
      }

      return {
        left: Math.max(minLeft, Math.min(left, maxLeft)),
        top: Math.max(minTop, Math.min(top, maxTop)),
      };
    }

    const onMove = (e) => {
      e.preventDefault();
      const clientX = e.clientX ?? e.touches?.[0]?.clientX;
      const clientY = e.clientY ?? e.touches?.[0]?.clientY;
      if (clientX == null || clientY == null) return;

      const dx = clientX - dragStartX;
      const dy = clientY - dragStartY;
      if (!isDragging && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        isDragging = true;
      }
      if (!isDragging) return;

      const hostRect = container.getBoundingClientRect();
      const viewportLeft = wrapperStartLeft + hostRect.left + dx;
      const viewportTop = wrapperStartTop + hostRect.top + dy;
      
      const clamped = clampToViewport(viewportLeft, viewportTop);
      wrapper.style.left = (clamped.left - hostRect.left) + 'px';
      wrapper.style.top = (clamped.top - hostRect.top) + 'px';
      
      // Update alignment quadrant only when closed so it doesn't jump while open
      if (!isOpen) {
        updateAlignment();
      }
    };

    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchend', onUp);
      if (header) header.style.cursor = 'grab';
      
      // Final alignment check if we were dragging the closed FAB
      if (!isOpen) {
        updateAlignment();
      }
      
      setTimeout(() => { isDragging = false; }, 50);
    };

    const onDown = (e) => {
      // Allow drag if it's the floating button itself
      const isFab = e.target && e.target.closest && e.target.closest('.floating-button');
      
      if (!isFab && e.target && e.target.closest) {
        // Exclude close button, form inputs, links, and message content from initiating drag
        if (e.target.closest('.close-btn') || 
            e.target.closest('#chat-form') || 
            e.target.closest('button') || 
            e.target.closest('a') ||
            e.target.closest('.message')) {
          return;
        }
      }
      
      const clientX = e.clientX ?? e.touches?.[0]?.clientX;
      const clientY = e.clientY ?? e.touches?.[0]?.clientY;
      if (clientX == null || clientY == null) return;

      // Switch to top/left positioning on first drag attempt
      if (!wrapper.classList.contains('draggable-ready')) {
        initDraggablePosition();
      }

      const hostRect = container.getBoundingClientRect();
      const rect = wrapper.getBoundingClientRect();
      dragStartX = clientX;
      dragStartY = clientY;
      wrapperStartLeft = rect.left - hostRect.left;
      wrapperStartTop = rect.top - hostRect.top;
      if (header) header.style.cursor = 'grabbing';

      document.addEventListener('mousemove', onMove, { passive: false });
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('mouseup', onUp);
      document.addEventListener('touchend', onUp);
    };

    if (fab) {
      fab.addEventListener('mousedown', onDown);
      fab.addEventListener('touchstart', onDown, { passive: false });

      fab.addEventListener('click', (e) => {
        if (isDragging) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        isOpen = true;
        if (autoOpenTimer) { clearTimeout(autoOpenTimer); autoOpenTimer = null; }
        
        // Ensure it has absolute coordinates before clamping
        if (!wrapper.classList.contains('draggable-ready')) {
          initDraggablePosition();
        }
        
        // Snap the wrapper to a valid position so the panel opens fully on-screen
        const hostRect = container.getBoundingClientRect();
        const rect = wrapper.getBoundingClientRect();
        const clamped = clampToViewport(rect.left, rect.top);
        wrapper.style.left = (clamped.left - hostRect.left) + 'px';
        wrapper.style.top = (clamped.top - hostRect.top) + 'px';

        sessionStorage.setItem(storageKeyOpen, 'true');
        panel.classList.add('open');
        fab.style.display = 'none';
        if (tooltip) tooltip.style.display = 'none';
        setTimeout(() => input && input.focus(), 300);
      });
    }

    if (tooltip && fab) {
      tooltip.addEventListener('click', () => fab.click());
    }

    if (expandBtn && panel) {
      expandBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        isExpanded = !isExpanded;
        panel.classList.toggle('expanded', isExpanded);
        expandBtn.setAttribute('aria-label', isExpanded ? 'Minimize chat' : 'Expand chat');
        expandBtn.title = isExpanded ? 'Minimize' : 'Expand';
        expandBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${isExpanded ? '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>' : '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'}</svg>`;
      });
    }

    if (micBtn && input && r.microphoneEnabled) {
      const voiceStatusBar = shadow.querySelector('#voice-status-bar');
      const voiceStatusText = shadow.querySelector('#voice-status-text');
      const voiceDot = shadow.querySelector('#voice-dot');
      const voiceWaveform = shadow.querySelector('#voice-waveform');
      const voiceWaveBars = voiceWaveform ? Array.from(voiceWaveform.querySelectorAll('.voice-wave-bar')) : [];
      const voiceStopBtn = shadow.querySelector('#voice-stop-btn');
      const voiceCancelBtn = shadow.querySelector('#voice-cancel-btn');
      const voiceLangSelect = shadow.querySelector('#voice-lang-select');

      const INITIAL_SPEECH_TIMEOUT_MS = 9000;
      const SILENCE_TIMEOUT_MS = 4000;
      const MAX_RESTARTS = 3;

      let activeRecognition = null;
      let isListening = false;
      let isCancelling = false;
      let isStopping = false;
      let hasSpoken = false;
      let listenStartedAt = 0;
      let restartCount = 0;
      let preRecordingValue = '';
      let finalizedTranscript = '';
      let errorHideTimer = null;
      let initialSpeechTimer = null;
      let silenceTimer = null;
      let restartTimer = null;

      // Live audio-level waveform state (AnalyserNode with graceful CSS fallback)
      let audioCtx = null;
      let mediaStream = null;
      let waveformRafId = null;

      const prefersReducedMotion = () => {
        try {
          return Boolean(r.respectReducedMotion && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        } catch (_) {
          return false;
        }
      };

      const stopAudioWaveform = () => {
        if (waveformRafId) {
          cancelAnimationFrame(waveformRafId);
          waveformRafId = null;
        }
        if (mediaStream) {
          try {
            mediaStream.getTracks().forEach((t) => t.stop());
          } catch (_) {}
          mediaStream = null;
        }
        if (audioCtx) {
          try {
            if (typeof audioCtx.close === 'function' && audioCtx.state !== 'closed') {
              audioCtx.close().catch(() => {});
            }
          } catch (_) {}
          audioCtx = null;
        }
        voiceWaveBars.forEach((bar) => {
          bar.style.height = '4px';
        });
        if (voiceWaveform) {
          voiceWaveform.setAttribute('data-waveform-mode', 'fallback');
        }
      };

      const startAudioWaveform = async () => {
        if (!voiceWaveform) return;
        if (prefersReducedMotion()) {
          voiceWaveform.setAttribute('data-waveform-mode', 'reduced-motion');
          return;
        }
        voiceWaveform.setAttribute('data-waveform-mode', 'fallback');
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
          return;
        }
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (!isListening) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          mediaStream = stream;
          audioCtx = new AudioCtx();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          voiceWaveform.setAttribute('data-waveform-mode', 'live');

          const tick = () => {
            if (!isListening || !mediaStream) return;
            analyser.getByteFrequencyData(dataArray);
            const len = voiceWaveBars.length || 1;
            for (let i = 0; i < len; i++) {
              const binIdx = Math.min(dataArray.length - 1, Math.floor((i / len) * (dataArray.length * 0.75)));
              const norm = (dataArray[binIdx] || 0) / 255;
              const px = Math.max(4, Math.round(4 + norm * 16));
              voiceWaveBars[i].style.height = `${px}px`;
            }
            waveformRafId = requestAnimationFrame(tick);
          };
          waveformRafId = requestAnimationFrame(tick);
        } catch (_) {
          // Graceful visual fallback when getUserMedia/AudioContext is unavailable or blocked
          if (voiceWaveform) voiceWaveform.setAttribute('data-waveform-mode', 'fallback');
        }
      };

      const setComposerVoiceState = (state) => {
        if (form) form.setAttribute('data-voice-state', state);
      };

      const getSelectedVoiceLang = () => {
        const stored = sessionStorage.getItem(storageKeyVoiceLang);
        const raw = (voiceLangSelect && voiceLangSelect.value) || stored || r.voiceLanguage || 'auto';
        if (raw === 'ta-IN' || raw === 'en-IN') return raw;
        return document.documentElement.lang || navigator.language || 'en-US';
      };

      const getRawVoiceChoice = () => {
        const stored = sessionStorage.getItem(storageKeyVoiceLang);
        return (voiceLangSelect && voiceLangSelect.value) || stored || r.voiceLanguage || 'auto';
      };

      if (voiceLangSelect) {
        voiceLangSelect.addEventListener('change', () => {
          sessionStorage.setItem(storageKeyVoiceLang, voiceLangSelect.value);
          if (isListening) {
            // Restart cleanly with newly selected language while keeping any captured text
            preRecordingValue = input.value || '';
            finalizedTranscript = '';
            restartCount = 0;
            try { if (activeRecognition) activeRecognition.stop(); } catch (_) {}
          }
        });
      }

      const clearAllVoiceTimers = () => {
        if (errorHideTimer) { clearTimeout(errorHideTimer); errorHideTimer = null; }
        if (initialSpeechTimer) { clearTimeout(initialSpeechTimer); initialSpeechTimer = null; }
        if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
        if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
      };

      const showVoiceStatus = (message, isError, stateName) => {
        if (!voiceStatusBar || !voiceStatusText) return;
        if (errorHideTimer) { clearTimeout(errorHideTimer); errorHideTimer = null; }
        voiceStatusText.textContent = message;
        voiceStatusBar.classList.add('visible');
        voiceStatusBar.classList.toggle('error', Boolean(isError));
        setComposerVoiceState(isError ? 'error' : (stateName || 'listening'));
        if (voiceDot) voiceDot.style.display = isError ? 'none' : 'inline-block';
        if (voiceWaveform) voiceWaveform.style.display = isError ? 'none' : 'flex';
        if (voiceStopBtn) voiceStopBtn.style.display = isError ? 'none' : 'inline-block';
        if (voiceCancelBtn) voiceCancelBtn.textContent = isError ? 'Dismiss' : 'Cancel';
        if (isError) {
          errorHideTimer = setTimeout(() => {
            voiceStatusBar.classList.remove('visible', 'error');
            setComposerVoiceState('idle');
          }, 5000);
        }
      };

      const hideVoiceStatus = () => {
        if (errorHideTimer) { clearTimeout(errorHideTimer); errorHideTimer = null; }
        if (voiceStatusBar) {
          voiceStatusBar.classList.remove('visible', 'error');
        }
        setComposerVoiceState('idle');
      };

      const finalizeListeningUi = () => {
        clearAllVoiceTimers();
        stopAudioWaveform();
        isListening = false;
        activeRecognition = null;
        micBtn.classList.remove('listening');
        micBtn.setAttribute('aria-pressed', 'false');
        setComposerVoiceState('stopped');
      };

      const stopRecognition = (cancel) => {
        if (!activeRecognition && !isListening) {
          hideVoiceStatus();
          return;
        }
        isCancelling = Boolean(cancel);
        isStopping = !isCancelling;
        clearAllVoiceTimers();
        if (isCancelling) {
          input.value = preRecordingValue;
        }
        try {
          if (activeRecognition) {
            if (isCancelling && typeof activeRecognition.abort === 'function') {
              activeRecognition.abort();
            } else if (typeof activeRecognition.stop === 'function') {
              activeRecognition.stop();
            }
          }
        } catch (_) {}
        finalizeListeningUi();
        hideVoiceStatus();
        input.focus();
      };

      if (voiceStopBtn) {
        voiceStopBtn.addEventListener('click', () => stopRecognition(false));
      }
      if (voiceCancelBtn) {
        voiceCancelBtn.addEventListener('click', () => stopRecognition(true));
      }

      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          if (isListening) stopRecognition(true);
        });
      }

      const startRecognitionInstance = (SpeechRecognition) => {
        const recognition = new SpeechRecognition();
        activeRecognition = recognition;
        const resolvedLang = getSelectedVoiceLang();
        const rawChoice = getRawVoiceChoice();

        recognition.lang = resolvedLang;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        const armInitialSpeechTimer = () => {
          if (initialSpeechTimer) clearTimeout(initialSpeechTimer);
          const elapsed = Date.now() - listenStartedAt;
          const remaining = Math.max(500, INITIAL_SPEECH_TIMEOUT_MS - elapsed);
          initialSpeechTimer = setTimeout(() => {
            if (isListening && !hasSpoken && !isCancelling && !isStopping) {
              isStopping = true;
              try { recognition.stop(); } catch (_) {}
              finalizeListeningUi();
              showVoiceStatus("No speech detected. Click the microphone to try again.", true);
            }
          }, remaining);
        };

        const armSilenceTimer = () => {
          if (silenceTimer) clearTimeout(silenceTimer);
          silenceTimer = setTimeout(() => {
            if (isListening && hasSpoken && !isCancelling && !isStopping) {
              stopRecognition(false);
            }
          }, SILENCE_TIMEOUT_MS);
        };

        if (!hasSpoken) {
          armInitialSpeechTimer();
        } else {
          armSilenceTimer();
        }

        recognition.onresult = (event) => {
          if (isCancelling) return;
          hasSpoken = true;
          if (initialSpeechTimer) { clearTimeout(initialSpeechTimer); initialSpeechTimer = null; }
          armSilenceTimer();

          let interim = '';
          let finalPart = '';
          for (let i = event.resultIndex || 0; i < (event.results?.length || 0); i++) {
            const resItem = event.results[i];
            const text = resItem?.[0]?.transcript || '';
            if (resItem?.isFinal) {
              finalPart += (finalPart ? ' ' : '') + text.trim();
            } else {
              interim += (interim ? ' ' : '') + text.trim();
            }
          }
          if (finalPart) {
            finalizedTranscript = (finalizedTranscript ? finalizedTranscript + ' ' : '') + finalPart;
          }
          const combined = [preRecordingValue.trim(), finalizedTranscript, interim].filter(Boolean).join(' ');
          input.value = combined;
          if (interim) {
            showVoiceStatus("Transcribing…", false, "processing");
          } else {
            showVoiceStatus(rawChoice === 'ta-IN' ? "Speech detected (தமிழ்)" : "Speech detected", false, "speech");
          }
        };

        recognition.onerror = (event) => {
          const errCode = event?.error || 'unknown';
          if (isCancelling || errCode === 'aborted') {
            finalizeListeningUi();
            hideVoiceStatus();
            return;
          }
          // If no-speech fired early within the 9s initial window, allow bounded restart
          if (errCode === 'no-speech' && !hasSpoken && (Date.now() - listenStartedAt) < INITIAL_SPEECH_TIMEOUT_MS && restartCount < MAX_RESTARTS) {
            return;
          }
          finalizeListeningUi();

          if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
            showVoiceStatus("Microphone permission denied. Please allow access in browser settings.", true);
          } else if (errCode === 'language-not-supported') {
            if (rawChoice === 'ta-IN') {
              showVoiceStatus("Tamil (ta-IN) speech recognition is not supported on this browser/device.", true);
            } else {
              showVoiceStatus(`Selected voice language (${resolvedLang}) is not supported on this browser.`, true);
            }
          } else if (errCode === 'no-speech') {
            showVoiceStatus("No speech detected. Click the microphone to try again.", true);
          } else if (errCode === 'audio-capture') {
            showVoiceStatus("No microphone found on this device.", true);
          } else if (errCode === 'network') {
            showVoiceStatus("Network error during speech recognition. Check your connection.", true);
          } else {
            showVoiceStatus("Could not recognize speech. Please try again or type your message.", true);
          }
        };

        recognition.onend = () => {
          if (isCancelling || isStopping) {
            finalizeListeningUi();
            if (!voiceStatusBar?.classList.contains('error')) {
              hideVoiceStatus();
            }
            input.focus();
            return;
          }

          // Bounded restart if browser ended unexpectedly before timeout
          const withinInitialWindow = !hasSpoken && (Date.now() - listenStartedAt) < INITIAL_SPEECH_TIMEOUT_MS;
          const withinActiveSession = hasSpoken && isListening;
          if ((withinInitialWindow || withinActiveSession) && restartCount < MAX_RESTARTS) {
            restartCount += 1;
            restartTimer = setTimeout(() => {
              if (!isListening || isCancelling || isStopping) return;
              try {
                startRecognitionInstance(SpeechRecognition);
              } catch (_) {
                finalizeListeningUi();
                hideVoiceStatus();
              }
            }, 150);
            return;
          }

          finalizeListeningUi();
          if (!voiceStatusBar?.classList.contains('error')) {
            hideVoiceStatus();
          }
          input.focus();
        };

        recognition.start();
      };

      micBtn.addEventListener('click', async () => {
        if (isListening) {
          stopRecognition(false);
          return;
        }

        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
          micBtn.title = "Voice input is not supported in this browser";
          showVoiceStatus("Voice input is not supported in this browser.", true);
          return;
        }

        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
          try {
            const perm = await Promise.race([
              navigator.permissions.query({ name: 'microphone' }),
              new Promise((resolve) => setTimeout(() => resolve(null), 150))
            ]);
            if (perm && perm.state === 'denied') {
              showVoiceStatus("Microphone permission denied. Please enable it in browser settings.", true, "error");
              return;
            }
          } catch (_) {}
        }

        try {
          isListening = true;
          isCancelling = false;
          isStopping = false;
          hasSpoken = false;
          listenStartedAt = Date.now();
          restartCount = 0;
          preRecordingValue = input.value || '';
          finalizedTranscript = '';

          const rawChoice = getRawVoiceChoice();
          micBtn.classList.add('listening');
          micBtn.setAttribute('aria-pressed', 'true');
          showVoiceStatus(rawChoice === 'ta-IN' ? "Listening (தமிழ்)…" : "Listening… Speak now", false, "listening");
          startAudioWaveform();

          startRecognitionInstance(SpeechRecognition);
        } catch (_) {
          finalizeListeningUi();
          showVoiceStatus("Unable to start voice recognition.", true);
        }
      });
    }

    // Allow dragging from any empty space in the chat panel
    if (panel) {
      panel.addEventListener('mousedown', onDown);
      panel.addEventListener('touchstart', onDown, { passive: false });
    }
    
    if (header) {
      header.style.cursor = 'grab';
    }

    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        isOpen = false;
        sessionStorage.setItem(storageKeyOpen, 'false');
        panel.classList.remove('open');
        if (fab) fab.style.display = 'flex';
        if (tooltip) tooltip.style.display = 'block';
      });
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isSending) return;
        const text = input.value.trim();
        if (!text) return;

        const mySeq = ++activeRequestSeq;
        isSending = true;
        activeAbortController = new AbortController();
        const clientReqStart = performance.now();
        let clientTtftMs = null;
        let chunkCount = 0;

        if (sendBtn) {
          sendBtn.title = "Stop response";
          sendBtn.setAttribute("aria-label", "Stop response");
          sendBtn.innerHTML = '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
        }

        input.value = '';
        addMessage('user', text);
        
        chatHistory.push({ role: 'user', content: text, timestamp: Date.now() });
        saveHistory(chatHistory);
        if (r.showTypingIndicator) {
          typingIndicator.classList.add('visible');
        }
        messagesContainer.appendChild(typingIndicator); // Move to bottom
        scrollToBottom();

        let botMsgDiv = null;
        let botResponse = "";
        let hasActionPayload = false;
        let streamErrorMsg = null;

        const ensureBotMsgDiv = () => {
          if (!botMsgDiv) {
            typingIndicator.classList.remove('visible');
            botMsgDiv = document.createElement('div');
            botMsgDiv.className = 'message bot';
            messagesContainer.insertBefore(botMsgDiv, typingIndicator);
          }
          return botMsgDiv;
        };

        try {
          if (window.__NOVA_PREVIEW_MODE__ === true) {
            await new Promise((resolve) => setTimeout(resolve, 420));
            typingIndicator.classList.remove('visible');
            const previewReply = `[Simulated Preview] Thanks for testing ${r.headerTitle || config.botName || "AI Assistant"}! Your live layout, theme, and composer settings are active.`;
            const targetDiv = ensureBotMsgDiv();
            targetDiv.innerHTML = `<div style="font-size:10px;opacity:0.65;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;font-weight:600;">Simulated Preview Response</div>` + formatMessageText(previewReply, true);
            appendTimestamp(targetDiv, Date.now());
            chatHistory.push({ role: 'assistant', content: previewReply, timestamp: Date.now() });
            saveHistory(chatHistory);
            scrollToBottom();
            return;
          }

          let websiteContext = null;
          if (contextEngine) {
            try {
              // Retrieve new context if changed, otherwise fallback to the cached context from the previous turn
              websiteContext = await contextEngine.getContext() || contextEngine.getCachedContext();
            } catch (e) {
              console.error("Failed to get website context", e);
            }
          }

          if (!websiteContext) {
            websiteContext = {
              version: "2.0",
              timestamp: Date.now(),
              extractionDurationMs: 0,
              url: window.location.href,
              title: document.title || "",
              segments: {}
            };
          } else {
            // Always synchronize live URL and title so SPA transitions never report stale route
            websiteContext.url = window.location.href;
            if (!websiteContext.title) {
              websiteContext.title = document.title || "";
            }
          }

          // Merge manually injected context if present
          if (window.AriaHiddenContext) {
            if (!websiteContext.segments) websiteContext.segments = {};
            websiteContext.segments.injectedContext = window.AriaHiddenContext;
            
            // Clear after consumption
            window.AriaHiddenContext = null;
          }

          const requestBody = { 
            messages: chatHistory,
            websiteContext,
            sessionId: contextSessionId
          };

          const res = await fetch(`${apiBaseUrl}/api/widget/${widgetToken}/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
            signal: activeAbortController.signal
          });
          
          if (!res.ok) {
            let errDetail = "API Error";
            try {
              const errJson = await res.json();
              if (errJson && errJson.error) errDetail = errJson.error;
            } catch (_) {}
            throw new Error(errDetail);
          }
          
          if (!res.body || typeof res.body.getReader !== 'function') {
            throw new Error("Streaming not supported by response");
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let buffer = "";
          let currentEvent = "message";

          const processSseLine = (rawLine) => {
            const trimmed = rawLine.trim();
            if (!trimmed) {
              currentEvent = "message";
              return;
            }
            if (trimmed.startsWith("event:")) {
              currentEvent = trimmed.substring(6).trim() || "message";
              return;
            }
            if (!trimmed.startsWith("data:")) return;

            const payloadStr = trimmed.substring(5).trim();
            if (!payloadStr) return;

            try {
              const data = JSON.parse(payloadStr);
              if (currentEvent === "error" || data.error) {
                streamErrorMsg = data.error || "Sorry, I encountered an issue connecting to the AI assistant.";
              }
              if (data.content) {
                if (clientTtftMs === null) {
                  clientTtftMs = Math.round(performance.now() - clientReqStart);
                }
                chunkCount++;
                botResponse += data.content;
                const targetDiv = ensureBotMsgDiv();
                targetDiv.innerHTML = formatMessageText(botResponse, false);
                scrollToBottom();
              }
              if (data.action) {
                hasActionPayload = true;
                typingIndicator.classList.remove('visible');
                if (clientTtftMs === null) {
                  clientTtftMs = Math.round(performance.now() - clientReqStart);
                }
                if (!window.AriaActionEngineInstance && window.AriaActionEngine) {
                   window.AriaActionEngineInstance = new window.AriaActionEngine();
                }
                if (window.AriaActionEngineInstance) {
                    const progressDiv = document.createElement('div');
                    progressDiv.className = 'message bot';
                    progressDiv.style.fontSize = '12px';
                    progressDiv.style.opacity = '0.8';
                    const actionLabel = data.action.actionType || data.action.type;
                    progressDiv.innerHTML = `<em>⚙️ Executing: ${actionLabel}...</em>`;
                    messagesContainer.insertBefore(progressDiv, typingIndicator);
                    scrollToBottom();
                    
                    if (data.security && data.security.requiresConfirmation) {
                       progressDiv.innerHTML = `⚠️ <b>Action Requires Approval</b><br>${data.security.reason}<br>
                       <button id="approve-btn-${data.action.id}" style="margin-top:4px; padding: 4px 8px; background: var(--primary); color: white; border: none; border-radius: 4px; cursor: pointer;">Approve</button>
                       <button id="reject-btn-${data.action.id}" style="margin-top:4px; margin-left: 4px; padding: 4px 8px; background: #ef4444; color: white; border: none; border-radius: 4px; cursor: pointer;">Reject</button>`;
                       
                       const approveBtn = progressDiv.querySelector(`#approve-btn-${data.action.id}`);
                       const rejectBtn = progressDiv.querySelector(`#reject-btn-${data.action.id}`);
                       
                       approveBtn.addEventListener('click', function() {
                          progressDiv.innerHTML = `<em>⚙️ Executing: ${actionLabel}...</em>`;
                          window.AriaActionEngineInstance.executeAction(data.action, widgetToken, data.executionId, apiBaseUrl, data.security.confirmationToken)
                           .then(res => {
                              if (res.status === 'failed') {
                                progressDiv.innerHTML = `❌ <em>Failed: ${res.error || 'Action could not be completed'}</em>`;
                              } else if (res.status === 'unverified' || res.verificationStatus === 'UNVERIFIED') {
                                progressDiv.innerHTML = `⚠️ <em>Submitted, but could not verify completion: ${actionLabel}</em>`;
                              } else {
                                progressDiv.innerHTML = `✅ <em>Completed & Verified: ${actionLabel}</em>`;
                              }
                           })
                           .catch(err => { progressDiv.innerHTML = `❌ <em>Failed: ${err.message}</em>`; });
                       });
                       
                       rejectBtn.addEventListener('click', function() {
                          progressDiv.innerHTML = `❌ <em>Rejected by user</em>`;
                          // Post rejection result
                          fetch(apiBaseUrl + '/api/widget/' + widgetToken + '/action-result', {
                             method: 'POST',
                             headers: { 'Content-Type': 'application/json' },
                             body: JSON.stringify({
                                executionId: data.executionId,
                                actionId: data.action.id,
                                status: 'failed',
                                tool: actionLabel,
                                error: 'User rejected the action'
                             })
                          });
                       });
                    } else {
                       window.AriaActionEngineInstance.executeAction(data.action, widgetToken, data.executionId, apiBaseUrl)
                         .then(res => {
                            if (res.status === 'failed') {
                              progressDiv.innerHTML = `❌ <em>Failed: ${res.error || 'Action could not be completed'}</em>`;
                            } else if (res.status === 'unverified' || res.verificationStatus === 'UNVERIFIED') {
                              progressDiv.innerHTML = `⚠️ <em>Submitted, but could not verify completion: ${actionLabel}</em>`;
                            } else {
                              progressDiv.innerHTML = `✅ <em>Completed & Verified: ${actionLabel}</em>`;
                            }
                         })
                         .catch(err => {
                            progressDiv.innerHTML = `❌ <em>Failed: ${err.message}</em>`;
                         });
                    }
                }
              }
            } catch (e) {
              // Ignore partial or non-JSON SSE keepalive frame
            }
          };
          
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || "";
            
            for (const line of lines) {
              processSseLine(line);
            }
          }
          
          // Flush any trailing decoder bytes and buffered SSE line
          buffer += decoder.decode();
          if (buffer.trim()) {
            for (const line of buffer.split(/\r?\n/)) {
              processSseLine(line);
            }
          }

          window.__novaWidgetLastTiming = {
            ttftMs: clientTtftMs,
            totalMs: Math.round(performance.now() - clientReqStart),
            chunkCount
          };

          typingIndicator.classList.remove('visible');
          
          if (!botResponse && !hasActionPayload) {
            const fallbackDiv = ensureBotMsgDiv();
            fallbackDiv.textContent = streamErrorMsg || "Sorry, I received an empty response.";
          } else if (botResponse && mySeq === activeRequestSeq) {
            if (botMsgDiv) {
              botMsgDiv.innerHTML = formatMessageText(botResponse, true);
              appendTimestamp(botMsgDiv, Date.now());
            }
            chatHistory.push({ role: 'assistant', content: botResponse, timestamp: Date.now() });
            saveHistory(chatHistory);
            
            // Append feedback buttons if enabled
            if (r.showFeedback) {
            const fbDiv = document.createElement('div');
            fbDiv.className = 'feedback-actions';
            fbDiv.style.flexDirection = 'column';
            fbDiv.innerHTML = `
              <div style="display: flex; gap: 6px; align-items: center;">
                <button class="fb-btn like-btn" title="Like" aria-label="Like">👍</button>
                <button class="fb-btn dislike-btn" title="Dislike" aria-label="Dislike">👎</button>
                <button class="fb-btn suggestion-btn" title="Suggestion" aria-label="Suggestion">💡</button>
              </div>
              <div class="feedback-input-area" style="display: none; margin-top: 8px;">
                <input type="text" class="feedback-input" placeholder="Type your suggestion..." style="width: 100%; font-size: 12px; padding: 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-dark); color: var(--text-main); margin-bottom: 4px; outline: none;">
                <button class="feedback-submit" style="font-size: 11px; padding: 4px 8px; background: var(--primary); color: white; border: none; border-radius: 4px; cursor: pointer;">Send</button>
              </div>
            `;
            botMsgDiv.appendChild(fbDiv);
            
            const likeBtn = fbDiv.querySelector('.like-btn');
            const dislikeBtn = fbDiv.querySelector('.dislike-btn');
            const suggestionBtn = fbDiv.querySelector('.suggestion-btn');
            const inputArea = fbDiv.querySelector('.feedback-input-area');
            const fbInput = fbDiv.querySelector('.feedback-input');
            const fbSubmit = fbDiv.querySelector('.feedback-submit');
            
            let currentFeedback = null; // 'LIKE' | 'DISLIKE' | null

            const submitFeedback = (type, comment) => {
              const commentStr = comment
                ? `User Note: ${comment} | AI Context: ${botResponse.substring(0, 200)}...`
                : `AI Context: ${botResponse.substring(0, 200)}...`;
              fetch(apiBaseUrl + '/api/widget/' + widgetToken + '/feedback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: type, text: commentStr })
              }).catch(e => console.error('Feedback error:', e));
            };

            const renderFeedbackUI = () => {
              if (currentFeedback === 'LIKE') {
                likeBtn.classList.add('submitted');
                likeBtn.innerHTML = '👍 Liked ✓';
                dislikeBtn.classList.remove('submitted');
                dislikeBtn.innerHTML = '👎';
              } else if (currentFeedback === 'DISLIKE') {
                dislikeBtn.classList.add('submitted');
                dislikeBtn.innerHTML = '👎 Disliked ✓';
                likeBtn.classList.remove('submitted');
                likeBtn.innerHTML = '👍';
              } else {
                likeBtn.classList.remove('submitted');
                likeBtn.innerHTML = '👍';
                dislikeBtn.classList.remove('submitted');
                dislikeBtn.innerHTML = '👎';
              }
            };

            likeBtn.addEventListener('click', () => {
              if (currentFeedback === 'LIKE') {
                currentFeedback = null;
                submitFeedback('NONE');
              } else {
                currentFeedback = 'LIKE';
                submitFeedback('LIKE');
              }
              renderFeedbackUI();
              inputArea.style.display = 'none';
            });

            dislikeBtn.addEventListener('click', () => {
              if (currentFeedback === 'DISLIKE') {
                currentFeedback = null;
                submitFeedback('NONE');
              } else {
                currentFeedback = 'DISLIKE';
                submitFeedback('DISLIKE');
              }
              renderFeedbackUI();
              inputArea.style.display = 'none';
            });

            suggestionBtn.addEventListener('click', () => {
              const isVisible = inputArea.style.display !== 'none';
              inputArea.style.display = isVisible ? 'none' : 'block';
              if (!isVisible) {
                fbInput.focus();
              }
              scrollToBottom();
            });

            fbSubmit.addEventListener('click', () => {
              const text = fbInput.value.trim();
              if (!text) return;
              submitFeedback('SUGGESTION', text);
              fbSubmit.textContent = 'Sent!';
              setTimeout(() => {
                fbSubmit.textContent = 'Send';
                fbInput.value = '';
                inputArea.style.display = 'none';
              }, 1200);
            });
            }
          }
        } catch (err) {
          typingIndicator.classList.remove('visible');
          if (err && err.name === 'AbortError') {
            if (botResponse && mySeq === activeRequestSeq) {
              chatHistory.push({ role: 'assistant', content: botResponse });
              saveHistory(chatHistory);
            } else if (!botMsgDiv) {
              addMessage('bot', 'Response generation stopped.');
            }
          } else {
            console.error("NOVA AI Widget Chat Error:", err);
            const userMsg = (err && err.message && err.message !== "Failed to fetch" && err.message !== "API Error")
              ? err.message
              : (streamErrorMsg || "Sorry, I am having trouble connecting right now.");
            addMessage('bot', userMsg);
          }
        } finally {
          if (mySeq === activeRequestSeq) {
            isSending = false;
            activeAbortController = null;
            typingIndicator.classList.remove('visible');
            if (sendBtn) {
              sendBtn.innerHTML = defaultSendBtnHtml;
              sendBtn.title = "Send message";
              sendBtn.setAttribute("aria-label", "Send message");
            }
          }
        }
      });
    }
  }

  function addMessage(role, text) {
    const messagesContainer = shadow.querySelector('#messages-container');
    const typingIndicator = shadow.querySelector('#typing-indicator');
    
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${role}`;
    msgDiv.innerHTML = formatMessageText(text);
    appendTimestamp(msgDiv, Date.now());
    
    messagesContainer.insertBefore(msgDiv, typingIndicator);
    scrollToBottom();
  }

  let scrollFrameId = null;
  function scrollToBottom() {
    if (scrollFrameId) cancelAnimationFrame(scrollFrameId);
    scrollFrameId = requestAnimationFrame(() => {
      const messagesContainer = shadow.querySelector('#messages-container');
      if (messagesContainer) {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
      }
      scrollFrameId = null;
    });
  }

  // Handle resizing for mobile
  window.addEventListener('resize', () => {
    isMobile = window.innerWidth <= 768;
  });

  // Expose NOVA_AI globally (with RAGHUB and AriaAI preserved for backwards compatibility)
  window.NOVA_AI = window.RAGHUB = window.AriaAI = {
    sendHiddenContext: function(text) {
      window.AriaHiddenContext = text;
    }
  };

  // Early container mount and observer attachment
  mountContainer();
  attachRouteObserver();

  // Init
  loadConfig();
})();
