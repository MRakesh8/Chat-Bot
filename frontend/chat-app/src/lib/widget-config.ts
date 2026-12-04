export type WidgetPosition = "bottom-right" | "bottom-left";
export type WidgetDisplayMode = "floating" | "panel" | "full-screen" | "custom";
export type WidgetThemeMode = "all" | "light" | "dark" | "custom";
export type WidgetShadowIntensity = "none" | "subtle" | "medium" | "strong";
export type WidgetFontFamily = "system" | "inter" | "roboto" | "poppins" | "georgia" | "mono";
export type WidgetBubbleStyle = "rounded" | "pill" | "sharp" | "bordered";
export type WidgetMessageSpacing = "compact" | "comfortable" | "spacious";
export type WidgetMessageAlignment = "standard" | "left";
export type WidgetInputRadius = "pill" | "rounded" | "square";
export type WidgetSendButtonStyle = "circle" | "rounded" | "square";
export type WidgetVoiceLanguage = "auto" | "en-IN" | "ta-IN";
export type WidgetAutoOpen = "never" | "immediately" | "delay";
export type WidgetAnimationStyle = "slide" | "fade" | "scale" | "none";
export type WidgetPanelSizePreset = "compact" | "standard" | "large" | "custom";
export type WidgetMobileBehavior = "fullscreen" | "compact";
export type WidgetLauncherSize = "sm" | "md" | "lg";

export interface WidgetAppearance {
  themeMode?: WidgetThemeMode;
  secondaryColor?: string;

  // 16 element color overrides
  widgetBg?: string;
  headerBg?: string;
  headerText?: string;
  aiMsgBg?: string;
  aiMsgText?: string;
  userMsgBg?: string;
  userMsgText?: string;
  inputBg?: string;
  inputText?: string;
  placeholderText?: string;
  sendBtnBg?: string;
  sendBtnIcon?: string;
  launcherBg?: string;
  launcherIcon?: string;
  borderColor?: string;
  statusColor?: string;

  // Gradients, borders, shadows, corners
  useGradients?: boolean;
  headerGradient?: boolean;
  userBubbleGradient?: boolean;
  launcherGradient?: boolean;
  borderWidth?: number;
  shadowIntensity?: WidgetShadowIntensity;
  panelRadius?: number;
  bubbleRadius?: number;
  launcherRadius?: number;

  // Typography & bubble style
  fontFamily?: WidgetFontFamily;
  fontSize?: number;
  bubbleStyle?: WidgetBubbleStyle;

  // Layout & dimensions
  panelWidth?: number;
  panelHeight?: number;
  panelSizePreset?: WidgetPanelSizePreset;
  mobileBehavior?: WidgetMobileBehavior;
  launcherSize?: WidgetLauncherSize;

  // Branding
  headerTitle?: string;
  headerSubtitle?: string;
  showHeader?: boolean;
  showAvatar?: boolean;
  showStatus?: boolean;
  showPoweredBy?: boolean;

  // Chat messages
  messageSpacing?: WidgetMessageSpacing;
  messageAlignment?: WidgetMessageAlignment;
  showTypingIndicator?: boolean;
  showTimestamps?: boolean;
  showFeedback?: boolean;

  // Composer
  inputRadius?: WidgetInputRadius;
  sendButtonStyle?: WidgetSendButtonStyle;
  showMicrophone?: boolean;
  microphoneEnabled?: boolean;
  voiceLanguage?: WidgetVoiceLanguage;
  allowVisitorVoiceLanguage?: boolean;

  // Behavior
  launcherTooltip?: string;
  autoOpen?: WidgetAutoOpen;
  autoOpenDelaySeconds?: number;
  animationStyle?: WidgetAnimationStyle;
  allowExpand?: boolean;
  respectReducedMotion?: boolean;

  // Preserved server-side contact policy
  contactSharingPolicy?: Record<string, string>;
  [key: string]: any;
}

export interface WidgetSettingsData {
  projectId?: string;
  botName: string;
  botAvatar?: string | null;
  welcomeMessage: string;
  themeColor: string;
  position: WidgetPosition;
  displayMode: WidgetDisplayMode;
  customContainerId?: string | null;
  allowedDomains?: string[];
  customCss?: string | null;
  inputPlaceholder: string;
  onlineStatus: string;
  isEnabled: boolean;
  leadsEnabled?: boolean;
  humanHandoffLinks?: Record<string, string>;
  contactSharingPolicy?: Record<string, string>;
  appearance: WidgetAppearance;
}

export const DARK_PALETTE = {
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
  statusColor: "#10b981",
};

export const LIGHT_PALETTE = {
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
  statusColor: "#10b981",
};

export const DEFAULT_WIDGET_APPEARANCE: Required<
  Pick<
    WidgetAppearance,
    | "themeMode"
    | "secondaryColor"
    | "widgetBg"
    | "headerBg"
    | "headerText"
    | "aiMsgBg"
    | "aiMsgText"
    | "userMsgBg"
    | "userMsgText"
    | "inputBg"
    | "inputText"
    | "placeholderText"
    | "sendBtnBg"
    | "sendBtnIcon"
    | "launcherBg"
    | "launcherIcon"
    | "borderColor"
    | "statusColor"
    | "useGradients"
    | "headerGradient"
    | "userBubbleGradient"
    | "launcherGradient"
    | "borderWidth"
    | "shadowIntensity"
    | "panelRadius"
    | "bubbleRadius"
    | "launcherRadius"
    | "fontFamily"
    | "fontSize"
    | "bubbleStyle"
    | "panelWidth"
    | "panelHeight"
    | "panelSizePreset"
    | "mobileBehavior"
    | "launcherSize"
    | "headerTitle"
    | "headerSubtitle"
    | "showHeader"
    | "showAvatar"
    | "showStatus"
    | "showPoweredBy"
    | "messageSpacing"
    | "messageAlignment"
    | "showTypingIndicator"
    | "showTimestamps"
    | "showFeedback"
    | "inputRadius"
    | "sendButtonStyle"
    | "showMicrophone"
    | "microphoneEnabled"
    | "voiceLanguage"
    | "allowVisitorVoiceLanguage"
    | "launcherTooltip"
    | "autoOpen"
    | "autoOpenDelaySeconds"
    | "animationStyle"
    | "allowExpand"
    | "respectReducedMotion"
  >
> = {
  themeMode: "all",
  secondaryColor: "#6366F1",
  ...DARK_PALETTE,
  headerBg: "#8B5CF6",
  userMsgBg: "#8B5CF6",
  sendBtnBg: "#8B5CF6",
  launcherBg: "#8B5CF6",
  useGradients: false,
  headerGradient: false,
  userBubbleGradient: false,
  launcherGradient: false,
  borderWidth: 1,
  shadowIntensity: "strong",
  panelRadius: 16,
  bubbleRadius: 16,
  launcherRadius: 50,
  fontFamily: "system",
  fontSize: 14,
  bubbleStyle: "rounded",
  panelWidth: 380,
  panelHeight: 600,
  panelSizePreset: "standard",
  mobileBehavior: "fullscreen",
  launcherSize: "md",
  headerTitle: "",
  headerSubtitle: "",
  showHeader: true,
  showAvatar: true,
  showStatus: true,
  showPoweredBy: true,
  messageSpacing: "comfortable",
  messageAlignment: "standard",
  showTypingIndicator: true,
  showTimestamps: false,
  showFeedback: true,
  inputRadius: "pill",
  sendButtonStyle: "circle",
  showMicrophone: false,
  microphoneEnabled: true,
  voiceLanguage: "auto",
  allowVisitorVoiceLanguage: true,
  launcherTooltip: "",
  autoOpen: "never",
  autoOpenDelaySeconds: 5,
  animationStyle: "slide",
  allowExpand: true,
  respectReducedMotion: true,
};

export const FONT_FAMILY_MAP: Record<WidgetFontFamily, string> = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  inter: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  roboto: '"Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  poppins: '"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  georgia: 'Georgia, "Times New Roman", Times, serif',
  mono: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace',
};

export const SHADOW_MAP: Record<WidgetShadowIntensity, string> = {
  none: "none",
  subtle: "0 4px 12px rgba(0, 0, 0, 0.14)",
  medium: "0 12px 28px rgba(0, 0, 0, 0.28)",
  strong: "0 20px 40px rgba(0, 0, 0, 0.42)",
};

export const PANEL_SIZE_PRESETS: Record<
  Exclude<WidgetPanelSizePreset, "custom">,
  { width: number; height: number; label: string }
> = {
  compact: { width: 340, height: 480, label: "Compact (340×480)" },
  standard: { width: 380, height: 600, label: "Standard (380×600)" },
  large: { width: 440, height: 680, label: "Large (440×680)" },
};

export interface WidgetVisualPreset {
  id: string;
  name: string;
  description: string;
  themeColor: string;
  secondaryColor: string;
  appearance: Partial<WidgetAppearance>;
}

export const WIDGET_VISUAL_PRESETS: WidgetVisualPreset[] = [
  {
    id: "nova-dark",
    name: "Nova Midnight",
    description: "Signature dark glassmorphic feel with violet accents.",
    themeColor: "#8B5CF6",
    secondaryColor: "#6366F1",
    appearance: {
      themeMode: "dark",
      secondaryColor: "#6366F1",
      useGradients: true,
      headerGradient: true,
      userBubbleGradient: true,
      launcherGradient: true,
      panelRadius: 18,
      bubbleRadius: 16,
      shadowIntensity: "strong",
      borderWidth: 1,
    },
  },
  {
    id: "clean-light",
    name: "Clean Light",
    description: "Crisp white surface with slate borders and blue accents.",
    themeColor: "#2563EB",
    secondaryColor: "#0EA5E9",
    appearance: {
      themeMode: "light",
      secondaryColor: "#0EA5E9",
      useGradients: false,
      headerGradient: false,
      userBubbleGradient: false,
      launcherGradient: false,
      panelRadius: 16,
      bubbleRadius: 16,
      shadowIntensity: "medium",
      borderWidth: 1,
    },
  },
  {
    id: "emerald-pro",
    name: "Emerald Pro",
    description: "High-contrast dark theme with emerald green highlights.",
    themeColor: "#10B981",
    secondaryColor: "#059669",
    appearance: {
      themeMode: "dark",
      secondaryColor: "#059669",
      useGradients: true,
      headerGradient: true,
      userBubbleGradient: false,
      launcherGradient: true,
      panelRadius: 14,
      bubbleRadius: 14,
      shadowIntensity: "strong",
      borderWidth: 1,
    },
  },
  {
    id: "sunset-coral",
    name: "Sunset Coral",
    description: "Warm orange-to-rose gradient for consumer brands.",
    themeColor: "#F97316",
    secondaryColor: "#EC4899",
    appearance: {
      themeMode: "light",
      secondaryColor: "#EC4899",
      useGradients: true,
      headerGradient: true,
      userBubbleGradient: true,
      launcherGradient: true,
      panelRadius: 22,
      bubbleRadius: 18,
      shadowIntensity: "medium",
      borderWidth: 1,
    },
  },
  {
    id: "minimal-slate",
    name: "Minimal Slate",
    description: "Sharp, distraction-free enterprise aesthetic.",
    themeColor: "#0F172A",
    secondaryColor: "#334155",
    appearance: {
      themeMode: "light",
      secondaryColor: "#334155",
      useGradients: false,
      headerGradient: false,
      userBubbleGradient: false,
      launcherGradient: false,
      panelRadius: 8,
      bubbleRadius: 8,
      bubbleStyle: "sharp",
      inputRadius: "rounded",
      sendButtonStyle: "rounded",
      shadowIntensity: "subtle",
      borderWidth: 1,
    },
  },
];

export function resolveWidgetAppearance(data: Partial<WidgetSettingsData> | any): Required<typeof DEFAULT_WIDGET_APPEARANCE> {
  const themeColor = data?.themeColor || "#8B5CF6";
  const app: WidgetAppearance = data?.appearance || {};
  const mode: WidgetThemeMode = app.themeMode || "all";
  const isCustom = mode === "custom";
  const isLight = mode === "light";

  const basePalette = isLight ? LIGHT_PALETTE : DARK_PALETTE;

  const secondaryColor = app.secondaryColor || DEFAULT_WIDGET_APPEARANCE.secondaryColor;
  const widgetBg = isCustom && app.widgetBg ? app.widgetBg : basePalette.widgetBg;
  const headerBg = isCustom && app.headerBg ? app.headerBg : themeColor;
  const headerText = isCustom && app.headerText ? app.headerText : basePalette.headerText;
  const aiMsgBg = isCustom && app.aiMsgBg ? app.aiMsgBg : basePalette.aiMsgBg;
  const aiMsgText = isCustom && app.aiMsgText ? app.aiMsgText : basePalette.aiMsgText;
  const userMsgBg = isCustom && app.userMsgBg ? app.userMsgBg : themeColor;
  const userMsgText = isCustom && app.userMsgText ? app.userMsgText : basePalette.userMsgText;
  const inputBg = isCustom && app.inputBg ? app.inputBg : basePalette.inputBg;
  const inputText = isCustom && app.inputText ? app.inputText : basePalette.inputText;
  const placeholderText = isCustom && app.placeholderText ? app.placeholderText : basePalette.placeholderText;
  const sendBtnBg = isCustom && app.sendBtnBg ? app.sendBtnBg : themeColor;
  const sendBtnIcon = isCustom && app.sendBtnIcon ? app.sendBtnIcon : basePalette.sendBtnIcon;
  const launcherBg = isCustom && app.launcherBg ? app.launcherBg : themeColor;
  const launcherIcon = isCustom && app.launcherIcon ? app.launcherIcon : basePalette.launcherIcon;
  const borderColor = isCustom && app.borderColor ? app.borderColor : basePalette.borderColor;
  const statusColor = app.statusColor || basePalette.statusColor;

  return {
    ...DEFAULT_WIDGET_APPEARANCE,
    ...app,
    themeMode: mode,
    secondaryColor,
    widgetBg,
    headerBg,
    headerText,
    aiMsgBg,
    aiMsgText,
    userMsgBg,
    userMsgText,
    inputBg,
    inputText,
    placeholderText,
    sendBtnBg,
    sendBtnIcon,
    launcherBg,
    launcherIcon,
    borderColor,
    statusColor,
  };
}

export function generateWidgetCss(data: Partial<WidgetSettingsData> | any): string {
  const themeColor = data?.themeColor || "#8B5CF6";
  const resolved = resolveWidgetAppearance(data);

  const fontStack = FONT_FAMILY_MAP[resolved.fontFamily] || FONT_FAMILY_MAP.system;
  const shadowValue = SHADOW_MAP[resolved.shadowIntensity] || SHADOW_MAP.strong;
  const borderWidth = Number.isFinite(resolved.borderWidth) ? resolved.borderWidth : 1;
  const panelRadius = Number.isFinite(resolved.panelRadius) ? resolved.panelRadius : 16;
  const fontSize = Number.isFinite(resolved.fontSize) ? resolved.fontSize : 14;

  const headerBackground =
    resolved.useGradients && resolved.headerGradient
      ? `linear-gradient(135deg, ${resolved.headerBg}, ${resolved.secondaryColor})`
      : resolved.headerBg;

  const userBubbleBackground =
    resolved.useGradients && resolved.userBubbleGradient
      ? `linear-gradient(135deg, ${resolved.userMsgBg}, ${resolved.secondaryColor})`
      : resolved.userMsgBg;

  const launcherBackground =
    resolved.useGradients && resolved.launcherGradient
      ? `linear-gradient(135deg, ${resolved.launcherBg}, ${resolved.secondaryColor})`
      : resolved.launcherBg;

  const bubbleRadius =
    resolved.bubbleStyle === "pill"
      ? 22
      : resolved.bubbleStyle === "sharp"
        ? 6
        : Number.isFinite(resolved.bubbleRadius)
          ? resolved.bubbleRadius
          : 16;

  const inputRadius =
    resolved.inputRadius === "square" ? "6px" : resolved.inputRadius === "rounded" ? "12px" : "9999px";

  const sendBtnRadius =
    resolved.sendButtonStyle === "square" ? "6px" : resolved.sendButtonStyle === "rounded" ? "10px" : "50%";

  const launcherPx =
    resolved.launcherSize === "sm" ? 48 : resolved.launcherSize === "lg" ? 64 : 56;

  const msgGap =
    resolved.messageSpacing === "compact" ? "8px" : resolved.messageSpacing === "spacious" ? "20px" : "14px";
  const msgPadding =
    resolved.messageSpacing === "compact" ? "8px 12px" : resolved.messageSpacing === "spacious" ? "14px 18px" : "11px 15px";

  const userCustomCss = data?.customCss || "";

  return `
    :host, .preview-container {
      --primary: ${themeColor};
      --secondary: ${resolved.secondaryColor};
      --widget-bg: ${resolved.widgetBg};
      --header-bg: ${resolved.headerBg};
      --header-text: ${resolved.headerText};
      --ai-msg-bg: ${resolved.aiMsgBg};
      --ai-msg-text: ${resolved.aiMsgText};
      --user-msg-bg: ${resolved.userMsgBg};
      --user-msg-text: ${resolved.userMsgText};
      --input-bg: ${resolved.inputBg};
      --input-text: ${resolved.inputText};
      --placeholder-text: ${resolved.placeholderText};
      --send-btn-bg: ${resolved.sendBtnBg};
      --send-btn-icon: ${resolved.sendBtnIcon};
      --launcher-bg: ${resolved.launcherBg};
      --launcher-icon: ${resolved.launcherIcon};
      --border-color: ${resolved.borderColor};
      --status-color: ${resolved.statusColor};
      font-family: ${fontStack};
    }
    .chat-panel {
      background-color: ${resolved.widgetBg} !important;
      border: ${borderWidth}px solid ${resolved.borderColor} !important;
      border-radius: ${panelRadius}px !important;
      box-shadow: ${shadowValue} !important;
      font-family: ${fontStack} !important;
    }
    .header {
      background: ${headerBackground} !important;
      color: ${resolved.headerText} !important;
      border-bottom: ${borderWidth}px solid ${resolved.borderColor};
    }
    .avatar {
      color: ${resolved.headerText} !important;
    }
    .title, .subtitle {
      color: ${resolved.headerText} !important;
    }
    .status-dot {
      background-color: ${resolved.statusColor} !important;
    }
    .close-btn, .expand-btn {
      color: ${resolved.headerText} !important;
    }
    .messages {
      background-color: ${resolved.widgetBg} !important;
      gap: ${msgGap} !important;
    }
    .message {
      font-size: ${fontSize}px !important;
      padding: ${msgPadding} !important;
      border-radius: ${bubbleRadius}px !important;
    }
    .message.bot {
      background-color: ${resolved.aiMsgBg} !important;
      color: ${resolved.aiMsgText} !important;
      border: ${resolved.bubbleStyle === "bordered" ? Math.max(1, borderWidth) : borderWidth}px solid ${resolved.borderColor} !important;
      align-self: flex-start !important;
    }
    .message.user {
      background: ${userBubbleBackground} !important;
      color: ${resolved.userMsgText} !important;
      border: ${resolved.bubbleStyle === "bordered" ? `1px solid ${resolved.secondaryColor}` : "none"};
      align-self: ${resolved.messageAlignment === "left" ? "flex-start" : "flex-end"} !important;
    }
    .input-area {
      background-color: ${resolved.widgetBg} !important;
      border-top: ${borderWidth}px solid ${resolved.borderColor} !important;
    }
    .input-wrapper {
      background-color: ${resolved.inputBg} !important;
      border: ${borderWidth}px solid ${resolved.borderColor} !important;
      border-radius: ${inputRadius} !important;
    }
    .input-wrapper input {
      color: ${resolved.inputText} !important;
      font-family: ${fontStack} !important;
      font-size: ${fontSize}px !important;
    }
    .input-wrapper input::placeholder {
      color: ${resolved.placeholderText} !important;
    }
    .send-btn {
      background-color: ${resolved.sendBtnBg} !important;
      color: ${resolved.sendBtnIcon} !important;
      border-radius: ${sendBtnRadius} !important;
    }
    .mic-btn {
      color: ${resolved.placeholderText} !important;
    }
    .floating-button {
      width: ${launcherPx}px !important;
      height: ${launcherPx}px !important;
      background: ${launcherBackground} !important;
      color: ${resolved.launcherIcon} !important;
      border-radius: ${resolved.launcherRadius}% !important;
    }

    ${userCustomCss}
  `;
}
