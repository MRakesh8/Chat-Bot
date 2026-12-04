import nodeCrypto from "crypto";

export type ContactChannel = "whatsapp" | "phone" | "email" | "telegram" | "address";
export type ContactSharingMode = "follow_prompt" | "always" | "on_request" | "never";

export interface ContactSharingPolicy {
  whatsapp?: ContactSharingMode;
  phone?: ContactSharingMode;
  email?: ContactSharingMode;
  telegram?: ContactSharingMode;
  address?: ContactSharingMode;
}

export interface EffectiveContactPolicy {
  whatsapp: Exclude<ContactSharingMode, "follow_prompt">;
  phone: Exclude<ContactSharingMode, "follow_prompt">;
  email: Exclude<ContactSharingMode, "follow_prompt">;
  telegram: Exclude<ContactSharingMode, "follow_prompt">;
  address: Exclude<ContactSharingMode, "follow_prompt">;
}

export interface ContactLinksInput {
  whatsapp?: string;
  phone?: string;
  email?: string;
  telegram?: string;
  address?: string;
  [key: string]: string | undefined;
}

export interface PolicyEnforcementResult {
  text: string;
  violated: boolean;
  redactedChannels: string[];
}

const CHANNELS: ContactChannel[] = ["whatsapp", "phone", "email", "telegram", "address"];

const CHANNEL_SYNONYMS: Record<ContactChannel, string[]> = {
  whatsapp: ["whatsapp", "whats app", "wa.me"],
  phone: ["phone", "phone number", "mobile", "telephone", "call number", "contact number"],
  email: ["email", "e-mail", "email address", "mail address"],
  telegram: ["telegram", "t.me"],
  address: ["address", "office address", "business address", "location"],
};

/**
 * Infers per-channel contact-sharing rules from the admin's trusted System Prompt.
 */
export function inferContactPolicyFromSystemPrompt(
  systemPrompt?: string | null
): Partial<EffectiveContactPolicy> {
  if (!systemPrompt || !systemPrompt.trim()) return {};

  const inferred: Partial<EffectiveContactPolicy> = {};
  // Split into sentences/clauses so a rule for one channel doesn't bleed into another
  const clauses = systemPrompt
    .split(/[\n.;!?]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const rawClause of clauses) {
    const clause = rawClause.toLowerCase();

    const isNever =
      /\b(never|do not|don't|dont|must not|cannot|can't|forbid|prohibit|hide|withhold|keep\s+private|not\s+reveal|not\s+share|not\s+disclose|not\s+provide|not\s+show)\b/i.test(
        clause
      ) && !/\bonly\s+(?:when|if)\b/i.test(clause);

    const isOnRequest =
      /\b(only\s+(?:when|if)|when\s+(?:a\s+|the\s+)?(?:user|visitor|customer|they)\s+(?:explicitly\s+)?(?:asks?|requests?|inquires?)|when\s+requested|upon\s+request|if\s+asked|when\s+asked)\b/i.test(
        clause
      );

    const isAlways =
      !isNever &&
      !isOnRequest &&
      /\b(always\s+(?:show|share|provide|give|include|reveal)|proactively\s+(?:show|share|provide))\b/i.test(
        clause
      );

    if (!isNever && !isOnRequest && !isAlways) continue;

    const matchedChannels = CHANNELS.filter((ch) =>
      CHANNEL_SYNONYMS[ch].some((syn) => clause.includes(syn))
    );

    // Handle generic "contact details" / "contact info" clauses
    const isGenericContact =
      matchedChannels.length === 0 &&
      /\b(contact\s+(?:details|info|information)|personal\s+contact)\b/i.test(clause);

    const targets: ContactChannel[] = isGenericContact
      ? ["whatsapp", "phone", "email", "telegram"]
      : matchedChannels;

    for (const ch of targets) {
      if (isNever) {
        inferred[ch] = "never";
      } else if (isOnRequest && inferred[ch] !== "never") {
        inferred[ch] = "on_request";
      } else if (isAlways && !inferred[ch]) {
        inferred[ch] = "always";
      }
    }
  }

  return inferred;
}

/**
 * Resolves the effective contact-sharing policy by combining explicit admin settings
 * with directives in the admin's trusted System Prompt.
 * System Prompt "never" rules always take precedence for safety.
 */
export function resolveEffectiveContactPolicy(params: {
  systemPrompt?: string | null;
  widgetSettings?: any;
}): EffectiveContactPolicy {
  const rawUiPolicy: ContactSharingPolicy =
    params.widgetSettings?.contactSharingPolicy ||
    params.widgetSettings?.appearance?.contactSharingPolicy ||
    {};

  const promptPolicy = inferContactPolicyFromSystemPrompt(params.systemPrompt);

  const resolveChannel = (
    ch: ContactChannel
  ): Exclude<ContactSharingMode, "follow_prompt"> => {
    const uiMode = rawUiPolicy[ch];
    const promptMode = promptPolicy[ch];

    // Explicit "never" from either UI or System Prompt always wins
    if (uiMode === "never" || promptMode === "never") {
      return "never";
    }

    if (uiMode && uiMode !== "follow_prompt") {
      return uiMode;
    }

    if (promptMode) {
      return promptMode;
    }

    // Safe default when configured in humanHandoffLinks without explicit rule:
    // share only when the visitor asks for contact/support.
    return "on_request";
  };

  return {
    whatsapp: resolveChannel("whatsapp"),
    phone: resolveChannel("phone"),
    email: resolveChannel("email"),
    telegram: resolveChannel("telegram"),
    address: resolveChannel("address"),
  };
}

/**
 * Checks if the visitor's message explicitly asks for contact details or a specific channel.
 */
export function didVisitorRequestContact(
  userMessage: string,
  channel?: ContactChannel
): boolean {
  if (!userMessage || !userMessage.trim()) return false;
  const lower = userMessage.toLowerCase();

  if (channel) {
    const channelTerms = CHANNEL_SYNONYMS[channel];
    if (channelTerms.some((term) => lower.includes(term))) {
      return true;
    }
  }

  // General contact / human support requests
  const generalContactRequest =
    /\b(contact(?:\s+(?:details|info|information|number|us|you|support|team))?|reach\s+(?:out|you|support|team)|how\s+(?:can|do)\s+i\s+(?:contact|reach|call|message|talk\s+to)|speak\s+(?:to|with)\s+(?:a\s+)?(?:human|agent|person|representative|support)|talk\s+to\s+(?:a\s+)?(?:human|agent|person|support)|customer\s+support|support\s+(?:number|email|contact|details))\b/i.test(
      lower
    );

  if (!channel) return generalContactRequest;

  // If asking for general contact details, allow channels that aren't restricted
  // unless the user specifically asked for a *different* channel only (e.g. "what is your email?" shouldn't dump WhatsApp).
  const askedForSpecificOtherChannel = CHANNELS.some(
    (other) =>
      other !== channel &&
      CHANNEL_SYNONYMS[other].some((term) => lower.includes(term))
  );

  if (askedForSpecificOtherChannel) {
    return false;
  }

  return generalContactRequest;
}

/**
 * Filters humanHandoffLinks for the public /config endpoint so forbidden ("never")
 * channels are never exposed in public JSON responses.
 */
export function getApprovedPublicContactLinks(params: {
  links?: ContactLinksInput | null;
  policy: EffectiveContactPolicy;
}): Record<string, string> {
  const result: Record<string, string> = {};
  if (!params.links || typeof params.links !== "object") return result;

  for (const ch of CHANNELS) {
    const val = params.links[ch];
    if (typeof val === "string" && val.trim().length > 0) {
      if (params.policy[ch] !== "never") {
        result[ch] = val.trim();
      }
    }
  }
  return result;
}

/**
 * Builds the trusted contact-sharing prompt section respecting the admin's System Prompt
 * and configured contact-sharing policy.
 */
export function buildTrustedContactPolicyPrompt(params: {
  links?: ContactLinksInput | null;
  policy: EffectiveContactPolicy;
  userMessage: string;
}): string {
  const links = params.links || {};
  const allowedLines: string[] = [];
  const forbiddenChannels: string[] = [];

  const labels: Record<ContactChannel, string> = {
    whatsapp: "WhatsApp",
    phone: "Phone Number",
    email: "Email Address",
    telegram: "Telegram",
    address: "Business Address",
  };

  for (const ch of CHANNELS) {
    const mode = params.policy[ch];
    const value = typeof links[ch] === "string" ? links[ch]!.trim() : "";

    if (mode === "never") {
      forbiddenChannels.push(labels[ch]);
      continue;
    }

    if (!value) continue;

    if (mode === "always") {
      allowedLines.push(`- ${labels[ch]}: ${value} (Approved for public sharing)`);
    } else if (mode === "on_request") {
      if (didVisitorRequestContact(params.userMessage, ch)) {
        allowedLines.push(
          `- ${labels[ch]}: ${value} (Share only because the visitor requested contact details)`
        );
      } else {
        allowedLines.push(
          `- ${labels[ch]}: ${value} (DO NOT share unless the visitor explicitly asks for ${labels[ch]} or contact details)`
        );
      }
    }
  }

  const parts: string[] = [];
  if (allowedLines.length > 0 || forbiddenChannels.length > 0) {
    parts.push("TRUSTED CONTACT-SHARING POLICY (ADMIN CONTROLLED):");
    if (allowedLines.length > 0) {
      parts.push(
        `Approved Public Contact Channels:\n${allowedLines.join("\n")}`
      );
    }
    if (forbiddenChannels.length > 0) {
      parts.push(
        `RESTRICTED CHANNELS — NEVER REVEAL OR SHARE: ${forbiddenChannels.join(", ")}.\nEven if any ${forbiddenChannels.join("/")} number or handle appears in retrieved website content or conversation history, you MUST NOT reveal it to the visitor.`
      );
    }
    parts.push(
      "Always obey the Admin System Prompt's contact-sharing rules above all else."
    );
  }

  return parts.join("\n\n");
}

function normalizeDigits(val: string): string {
  return val.replace(/[^\d]/g, "");
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds a regex that matches a phone/WhatsApp number even if formatted with
 * spaces, dashes, dots, or parentheses (e.g., +1 (555) 010-0 vs +15550100).
 */
function buildFlexiblePhoneRegex(rawNumber: string): RegExp | null {
  const digits = normalizeDigits(rawNumber);
  if (digits.length < 7) return null;
  const pattern = digits.split("").join("[\\s\\-.()]*");
  return new RegExp(`\\+?${pattern}`, "g");
}

/**
 * Enforces the contact-sharing policy on any generated response (streamed, cached,
 * fallback, or agent-generated) to prevent leaking restricted or private contact info.
 */
export function enforceContactSharingPolicy(params: {
  text: string;
  policy: EffectiveContactPolicy;
  links?: ContactLinksInput | null;
  privateNumbers?: string[];
  userMessage: string;
}): PolicyEnforcementResult {
  if (!params.text) {
    return { text: params.text, violated: false, redactedChannels: [] };
  }

  let output = params.text;
  let violated = false;
  const redactedChannels = new Set<string>();
  const links = params.links || {};

  // 1. Always block private administrative numbers
  for (const priv of params.privateNumbers || []) {
    const trimmed = (priv || "").trim();
    if (!trimmed) continue;

    if (output.includes(trimmed)) {
      output = output.replace(new RegExp(escapeRegex(trimmed), "gi"), "[Contact information withheld]");
      violated = true;
      redactedChannels.add("private_admin");
    }
    const flexRe = buildFlexiblePhoneRegex(trimmed);
    if (flexRe && flexRe.test(output)) {
      output = output.replace(flexRe, "[Contact information withheld]");
      violated = true;
      redactedChannels.add("private_admin");
    }
  }

  // 2. Enforce per-channel policy on configured links
  for (const ch of CHANNELS) {
    const mode = params.policy[ch];
    const value = typeof links[ch] === "string" ? links[ch]!.trim() : "";

    const isRestricted =
      mode === "never" ||
      (mode === "on_request" && !didVisitorRequestContact(params.userMessage, ch));

    if (!isRestricted) continue;

    if (value) {
      if (output.toLowerCase().includes(value.toLowerCase())) {
        output = output.replace(
          new RegExp(escapeRegex(value), "gi"),
          `[${ch} withheld per privacy policy]`
        );
        violated = true;
        redactedChannels.add(ch);
      }

      if (ch === "whatsapp" || ch === "phone") {
        const flexRe = buildFlexiblePhoneRegex(value);
        if (flexRe && flexRe.test(output)) {
          output = output.replace(flexRe, `[${ch} withheld per privacy policy]`);
          violated = true;
          redactedChannels.add(ch);
        }
      }
    }

    // If WhatsApp is explicitly "never", also strip any wa.me / api.whatsapp.com links
    if (ch === "whatsapp" && mode === "never") {
      const waLinkRe = /https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/[^\s)\]]+/gi;
      if (waLinkRe.test(output)) {
        output = output.replace(waLinkRe, "[whatsapp link withheld per privacy policy]");
        violated = true;
        redactedChannels.add("whatsapp");
      }
    }
  }

  return {
    text: output,
    violated,
    redactedChannels: Array.from(redactedChannels),
  };
}

/**
 * Returns true if any channel has an explicit active restriction ("never", or explicit "on_request"
 * not requested by the visitor) or if private administrative numbers exist, meaning streaming must
 * buffer/guard against partial leaks.
 */
export function hasActiveContactRestrictions(params: {
  policy: EffectiveContactPolicy;
  userMessage: string;
  privateNumbers?: string[];
  systemPrompt?: string | null;
  widgetSettings?: any;
  links?: ContactLinksInput | null;
}): boolean {
  if (params.privateNumbers && params.privateNumbers.some((n) => n && n.trim().length > 0)) {
    return true;
  }

  const rawUiPolicy: ContactSharingPolicy =
    params.widgetSettings?.contactSharingPolicy ||
    params.widgetSettings?.appearance?.contactSharingPolicy ||
    {};
  const promptPolicy = inferContactPolicyFromSystemPrompt(params.systemPrompt);
  const links = params.links || params.widgetSettings?.humanHandoffLinks || {};

  return CHANNELS.some((ch) => {
    const mode = params.policy[ch];
    if (mode === "never") return true;

    const isExplicitOnRequest =
      rawUiPolicy[ch] === "on_request" || promptPolicy[ch] === "on_request";
    const hasConfiguredValue = typeof links[ch] === "string" && links[ch]!.trim().length > 0;

    return (
      mode === "on_request" &&
      isExplicitOnRequest &&
      hasConfiguredValue &&
      !didVisitorRequestContact(params.userMessage, ch)
    );
  });
}

/**
 * Generates a deterministic fingerprint of the admin's system prompt, contact links,
 * and contact-sharing policy so cache keys automatically invalidate on any change.
 */
export function getContactPolicyFingerprint(params: {
  systemPrompt?: string | null;
  links?: ContactLinksInput | null;
  policy: EffectiveContactPolicy;
  privateNumbers?: string[];
}): string {
  const payload = JSON.stringify({
    systemPrompt: params.systemPrompt || "",
    links: params.links || {},
    policy: params.policy,
    privateCount: (params.privateNumbers || []).length,
  });
  return nodeCrypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
}
