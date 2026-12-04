import { z } from "zod";

const hexColorRegex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const optionalHexColor = z
  .string()
  .trim()
  .regex(hexColorRegex, "Invalid hex color (expected #RGB or #RRGGBB)")
  .optional();

const optionalBoolean = z.boolean().optional();

const clampedNumber = (min: number, max: number) =>
  z.number().finite().min(min).max(max).optional();

export const widgetAppearanceSchema = z
  .object({
    // Theme mode & palette
    themeMode: z.enum(["all", "light", "dark", "custom"]).optional(),
    secondaryColor: optionalHexColor,

    // 16 element color overrides
    widgetBg: optionalHexColor,
    headerBg: optionalHexColor,
    headerText: optionalHexColor,
    aiMsgBg: optionalHexColor,
    aiMsgText: optionalHexColor,
    userMsgBg: optionalHexColor,
    userMsgText: optionalHexColor,
    inputBg: optionalHexColor,
    inputText: optionalHexColor,
    placeholderText: optionalHexColor,
    sendBtnBg: optionalHexColor,
    sendBtnIcon: optionalHexColor,
    launcherBg: optionalHexColor,
    launcherIcon: optionalHexColor,
    borderColor: optionalHexColor,
    statusColor: optionalHexColor,

    // Gradients, borders, shadows, corners
    useGradients: optionalBoolean,
    headerGradient: optionalBoolean,
    userBubbleGradient: optionalBoolean,
    launcherGradient: optionalBoolean,
    borderWidth: clampedNumber(0, 4),
    shadowIntensity: z.enum(["none", "subtle", "medium", "strong"]).optional(),
    panelRadius: clampedNumber(0, 32),
    bubbleRadius: clampedNumber(0, 24),
    launcherRadius: clampedNumber(0, 50),

    // Typography & bubble style
    fontFamily: z.enum(["system", "inter", "roboto", "poppins", "georgia", "mono"]).optional(),
    fontSize: clampedNumber(12, 18),
    bubbleStyle: z.enum(["rounded", "pill", "sharp", "bordered"]).optional(),

    // Layout & dimensions
    panelWidth: clampedNumber(280, 560),
    panelHeight: clampedNumber(400, 800),
    panelSizePreset: z.enum(["compact", "standard", "large", "custom"]).optional(),
    mobileBehavior: z.enum(["fullscreen", "compact"]).optional(),
    launcherSize: z.enum(["sm", "md", "lg"]).optional(),

    // Branding
    headerTitle: z.string().trim().max(100).optional(),
    headerSubtitle: z.string().trim().max(120).optional(),
    showHeader: optionalBoolean,
    showAvatar: optionalBoolean,
    showStatus: optionalBoolean,
    showPoweredBy: optionalBoolean,

    // Chat messages
    messageSpacing: z.enum(["compact", "comfortable", "spacious"]).optional(),
    messageAlignment: z.enum(["standard", "left"]).optional(),
    showTypingIndicator: optionalBoolean,
    showTimestamps: optionalBoolean,
    showFeedback: optionalBoolean,

    // Composer
    inputRadius: z.enum(["pill", "rounded", "square"]).optional(),
    sendButtonStyle: z.enum(["circle", "rounded", "square"]).optional(),
    showMicrophone: optionalBoolean,
    microphoneEnabled: optionalBoolean,
    voiceLanguage: z.enum(["auto", "en-IN", "ta-IN"]).optional(),
    allowVisitorVoiceLanguage: optionalBoolean,

    // Behavior
    launcherTooltip: z.string().trim().max(80).optional(),
    autoOpen: z.enum(["never", "immediately", "delay"]).optional(),
    autoOpenDelaySeconds: clampedNumber(1, 60),
    animationStyle: z.enum(["slide", "fade", "scale", "none"]).optional(),
    allowExpand: optionalBoolean,
    respectReducedMotion: optionalBoolean,

    // Preserved internal policy object
    contactSharingPolicy: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

export function isValidAvatarUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2048) return false;
  if (trimmed.startsWith("/")) return true;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const widgetSettingsUpdateSchema = z
  .object({
    botName: z.string().trim().min(1, "Bot name cannot be empty").max(100).optional(),
    botAvatar: z
      .string()
      .trim()
      .max(2048)
      .refine((v) => isValidAvatarUrl(v), {
        message: "Bot avatar must be a valid http(s) URL, relative path, or image data URI",
      })
      .nullable()
      .optional(),
    welcomeMessage: z.string().trim().min(1, "Welcome message cannot be empty").max(1000).optional(),
    themeColor: z
      .string()
      .trim()
      .regex(hexColorRegex, "Invalid themeColor hex value")
      .optional(),
    position: z.enum(["bottom-right", "bottom-left"]).optional(),
    displayMode: z.enum(["floating", "panel", "full-screen", "custom"]).optional(),
    customContainerId: z
      .string()
      .trim()
      .max(100)
      .regex(/^[a-zA-Z0-9_-]*$/, "Custom container ID may only contain letters, numbers, hyphens, and underscores")
      .nullable()
      .optional(),
    allowedDomains: z.array(z.string().trim().max(255)).max(100).optional(),
    customCss: z.string().max(20000, "Custom CSS exceeds 20,000 character limit").nullable().optional(),
    inputPlaceholder: z.string().trim().max(150).optional(),
    onlineStatus: z.string().trim().max(80).optional(),
    appearance: widgetAppearanceSchema.optional(),
    leadsEnabled: z.boolean().optional(),
    humanHandoffLinks: z.record(z.string(), z.string()).optional(),
    isEnabled: z.boolean().optional(),
    contactSharingPolicy: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

export function validateWidgetSettingsUpdate(body: unknown) {
  return widgetSettingsUpdateSchema.safeParse(body);
}
