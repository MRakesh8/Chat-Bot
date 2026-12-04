import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../contexts/AuthContext";
import { apiUrl } from "@/lib/api-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Loader2, Save, Info, Copy, Check, Sparkles, Download, Upload, Search,
  Monitor, Tablet, Smartphone, X, Play, AlertCircle, RotateCcw, Palette,
  Sliders, Code, Eye, Layout, UserCheck, MessageSquare, Zap, Maximize2, Minimize2, Mic
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";

import { validateCSS, scopeCSS } from "@/lib/css-validator";
import {
  DEFAULT_WIDGET_APPEARANCE,
  PANEL_SIZE_PRESETS,
  WIDGET_VISUAL_PRESETS,
  generateWidgetCss,
  resolveWidgetAppearance,
  type WidgetAppearance,
  type WidgetPanelSizePreset,
  type WidgetSettingsData,
  type WidgetVisualPreset,
} from "@/lib/widget-config";

export { generateWidgetCss };

// Selector metadata mapping for helper sheet
function getSelectorMetadata(name: string) {
  const metadata: Record<string, { description: string; properties: string[]; example: string; result: string }> = {
    ".widget-wrapper": {
      description: "Controls the main fixed container wrapping both the launcher button and the chat panel card.",
      properties: ["position", "bottom", "right", "left", "z-index"],
      example: ".widget-wrapper {\n  bottom: 40px !important;\n  right: 40px !important;\n}",
      result: "Repositions the widget further from the screen edges."
    },
    ".chat-panel": {
      description: "Controls the main container card of the active chat window.",
      properties: ["background-color", "border", "border-radius", "width", "height", "box-shadow"],
      example: ".chat-panel {\n  border-radius: 24px !important;\n  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5) !important;\n}",
      result: "Applies rounded corners and deep shadow to chat panel."
    },
    ".header": {
      description: "Controls the top header bar section containing the bot info and close button.",
      properties: ["background-color", "padding", "color", "border-bottom"],
      example: ".header {\n  background-color: #4f46e5 !important;\n}",
      result: "Changes header background color."
    },
    ".avatar": {
      description: "Controls the circular avatar display containing the bot logo or initial.",
      properties: ["width", "height", "background", "border-radius", "font-weight"],
      example: ".avatar {\n  background: #ffffff !important;\n  color: #4f46e5 !important;\n}",
      result: "Styles bot avatar badge."
    },
    ".title": {
      description: "Controls the bot name title text in the header.",
      properties: ["font-size", "font-weight", "color"],
      example: ".title {\n  font-size: 18px !important;\n  font-weight: 700 !important;\n}",
      result: "Enlarges bot name title."
    },
    ".subtitle": {
      description: "Controls the online status subtext under the bot name.",
      properties: ["font-size", "opacity", "color"],
      example: ".subtitle {\n  color: #34d399 !important;\n}",
      result: "Colors online status text green."
    },
    ".messages": {
      description: "Controls the scrollable middle messages viewport container.",
      properties: ["background-color", "padding", "gap"],
      example: ".messages {\n  background-color: #0f172a !important;\n}",
      result: "Changes chat viewport background."
    },
    ".message.bot": {
      description: "Controls the appearance of bot response messages specifically.",
      properties: ["background-color", "color", "border", "border-radius"],
      example: ".message.bot {\n  background-color: #1e293b !important;\n  color: #e2e8f0 !important;\n}",
      result: "Colors assistant response bubbles."
    },
    ".message.user": {
      description: "Controls the appearance of messages sent by the user specifically.",
      properties: ["background-color", "color", "border-radius"],
      example: ".message.user {\n  background: linear-gradient(135deg, #a855f7, #6366f1) !important;\n}",
      result: "Applies gradient fill to user messages."
    },
    ".input-area": {
      description: "Controls the bottom wrapper panel which contains the message input field.",
      properties: ["background-color", "padding", "border-top"],
      example: ".input-area {\n  background-color: #0f172a !important;\n}",
      result: "Darkens bottom input panel."
    },
    ".input-wrapper": {
      description: "Controls the form input bar wrapper.",
      properties: ["background", "border", "border-radius", "padding"],
      example: ".input-wrapper {\n  border: 2px solid #3b82f6 !important;\n  border-radius: 9999px !important;\n}",
      result: "Styles pill-shaped chat input bar."
    },
    ".send-btn": {
      description: "Controls the send arrow button inside the input field.",
      properties: ["background", "color", "border-radius", "width", "height"],
      example: ".send-btn {\n  background: #3b82f6 !important;\n}",
      result: "Colors send button."
    },
    ".floating-button": {
      description: "Controls the floating bubble launcher button used to open the chat widget.",
      properties: ["width", "height", "background-color", "border-radius", "box-shadow"],
      example: ".floating-button {\n  background: linear-gradient(135deg, #3b82f6, #8b5cf6) !important;\n}",
      result: "Styles launcher button with gradient."
    }
  };

  return metadata[name] || {
    description: `Styles the ${name} widget elements.`,
    properties: ["color", "background", "border", "padding"],
    example: `${name} {\n  background: #8b5cf6 !important;\n}`,
    result: "Applies custom background color."
  };
}

// Built-in CSS Themes (preserved for Custom CSS Assistant)
const CSS_THEMES = [
  {
    name: "Modern Indigo",
    description: "Sleek modern styling with rich violet-indigo tones and smooth shadows.",
    themeColor: "#6366f1",
    css: `:host {
  --primary: #6366f1 !important;
}
.chat-panel {
  border-radius: 20px !important;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5) !important;
}
.floating-button {
  border-radius: 50% !important;
  box-shadow: 0 10px 20px rgba(99, 102, 241, 0.35) !important;
}`
  },
  {
    name: "Glassmorphism",
    description: "Futuristic frosted-glass style with blurred backgrounds and neon highlights.",
    themeColor: "#8b5cf6",
    css: `.chat-panel {
  background: rgba(24, 24, 27, 0.75) !important;
  backdrop-filter: blur(12px) !important;
  -webkit-backdrop-filter: blur(12px) !important;
  border: 1px solid rgba(255, 255, 255, 0.12) !important;
  border-radius: 24px !important;
}
.message.bot {
  background: rgba(255, 255, 255, 0.06) !important;
  border: 1px solid rgba(255, 255, 255, 0.08) !important;
}
.message.user {
  background: linear-gradient(135deg, #8b5cf6, #ec4899) !important;
}`
  },
  {
    name: "Dark Neon",
    description: "Pure black card layout with glowing neon-green accents.",
    themeColor: "#10b981",
    css: `.chat-panel {
  border-radius: 12px !important;
  border: 1px solid #10b981 !important;
  box-shadow: 0 0 15px rgba(16, 185, 129, 0.25) !important;
}
.message.bot {
  background: #171717 !important;
  border: 1px solid #262626 !important;
}
.input-wrapper {
  background: #171717 !important;
  border: 1px solid #10b981 !important;
}`
  },
  {
    name: "Corporate Sky",
    description: "Clean, professional, and trustworthy blue theme for commercial sites.",
    themeColor: "#0284c7",
    css: `.chat-panel {
  border-radius: 14px !important;
  border: 1px solid #0284c7 !important;
}
.message.bot {
  background: #1e293b !important;
  border: 1px solid #334155 !important;
}`
  },
  {
    name: "Sunset Warmth",
    description: "Vibrant header and user bubbles featuring warm orange and amber tones.",
    themeColor: "#f97316",
    css: `.header {
  background: linear-gradient(135deg, #f97316, #ef4444) !important;
}
.message.user {
  background: linear-gradient(135deg, #f97316, #ef4444) !important;
}
.floating-button {
  background: linear-gradient(135deg, #f97316, #ef4444) !important;
}`
  }
];

// 16 Custom Color Fields for Individual Overrides
const CUSTOM_COLOR_FIELDS = [
  { key: "widgetBg", label: "Widget Background", default: "#18181b" },
  { key: "headerBg", label: "Header Background", default: "#8B5CF6" },
  { key: "headerText", label: "Header Text", default: "#ffffff" },
  { key: "aiMsgBg", label: "AI Message Background", default: "#27272a" },
  { key: "aiMsgText", label: "AI Message Text", default: "#f4f4f5" },
  { key: "userMsgBg", label: "User Message Background", default: "#8B5CF6" },
  { key: "userMsgText", label: "User Message Text", default: "#ffffff" },
  { key: "inputBg", label: "Input Background", default: "#09090b" },
  { key: "inputText", label: "Input Text", default: "#f4f4f5" },
  { key: "placeholderText", label: "Placeholder Text", default: "#a1a1aa" },
  { key: "sendBtnBg", label: "Send Button Background", default: "#8B5CF6" },
  { key: "sendBtnIcon", label: "Send Icon", default: "#ffffff" },
  { key: "launcherBg", label: "Launcher Background", default: "#8B5CF6" },
  { key: "launcherIcon", label: "Launcher Icon", default: "#ffffff" },
  { key: "borderColor", label: "Border Color", default: "#27272a" },
  { key: "statusColor", label: "Online/Status Indicator", default: "#10b981" }
];

export function WidgetStudio({ projectId }: { projectId: string }) {
  const { session } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const authFetch = async (url: string, options: RequestInit = {}) => {
    const token = session?.access_token;
    return fetch(url, {
      ...options,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
    });
  };

  const { data: settings, isLoading } = useQuery({
    queryKey: ["widget-settings", projectId],
    queryFn: async () => {
      const res = await authFetch(apiUrl(`/api/projects/${projectId}/widget/settings`));
      if (!res.ok) throw new Error("Failed to load widget settings");
      return res.json();
    },
    enabled: !!projectId,
  });

  const [formData, setFormData] = useState<WidgetSettingsData>({
    botName: "AI Assistant",
    botAvatar: null,
    welcomeMessage: "Hello 👋 How can I help you today?",
    inputPlaceholder: "Ask a question...",
    onlineStatus: "Online",
    themeColor: "#8B5CF6",
    displayMode: "floating",
    position: "bottom-right",
    isEnabled: true,
    allowedDomains: [],
    humanHandoffLinks: {},
    appearance: { ...DEFAULT_WIDGET_APPEARANCE },
  });

  // Preview interactive chat messages & state
  const [previewMessages, setPreviewMessages] = useState<Array<{ role: "bot" | "user"; text: string; time: string }>>([]);
  const [previewInput, setPreviewInput] = useState("");
  const [previewTyping, setPreviewTyping] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewExpanded, setPreviewExpanded] = useState(false);

  // Custom CSS states
  const [editorCss, setEditorCss] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  // Custom CSS Assistant states
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [parsedSelectors, setParsedSelectors] = useState<any[]>([]);
  const [selectorSearch, setSelectorSearch] = useState("");
  const [selectedSelector, setSelectedSelector] = useState<any>(null);

  // AI Generator states
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCssResult, setAiCssResult] = useState<string | null>(null);
  const [aiDisabled, setAiDisabled] = useState(false);

  // Copy state trackers
  const [copiedTemplate, setCopiedTemplate] = useState<string | null>(null);
  const [, setCopiedExample] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      const initialCss = settings.customCss || "";
      const val = validateCSS(initialCss);

      const app = settings.appearance || {};
      const mergedFormData: WidgetSettingsData = {
        ...settings,
        botName: settings.botName || "AI Assistant",
        botAvatar: settings.botAvatar || null,
        welcomeMessage: settings.welcomeMessage || "Hello 👋 How can I help you today?",
        inputPlaceholder: settings.inputPlaceholder || "Ask a question...",
        onlineStatus: settings.onlineStatus || "Online",
        themeColor: settings.themeColor || "#8B5CF6",
        displayMode: settings.displayMode || "floating",
        position: settings.position || "bottom-right",
        isEnabled: settings.isEnabled ?? true,
        appearance: {
          ...DEFAULT_WIDGET_APPEARANCE,
          ...app,
          themeMode: app.themeMode || "all",
          headerBg: app.headerBg || settings.themeColor || "#8B5CF6",
          userMsgBg: app.userMsgBg || settings.themeColor || "#8B5CF6",
          sendBtnBg: app.sendBtnBg || settings.themeColor || "#8B5CF6",
          launcherBg: app.launcherBg || settings.themeColor || "#8B5CF6",
        },
      };

      if (initialCss && val.error === "This does not appear to be CSS") {
        setFormData({ ...mergedFormData, customCss: "" });
        setEditorCss("");
        setValidationError(null);
      } else {
        setFormData(mergedFormData);
        setEditorCss(initialCss);
        setValidationError(val.valid ? null : val.error || "Invalid CSS syntax");
      }
    }
  }, [settings]);

  useEffect(() => {
    const fallbackClasses = [
      ".widget-wrapper", ".chat-panel", ".header", ".avatar", ".title", ".subtitle",
      ".close-btn", ".messages", ".message", ".message.bot", ".message.user",
      ".input-area", ".input-wrapper", ".send-btn", ".floating-button"
    ];
    setParsedSelectors(fallbackClasses.map((name) => ({
      name,
      ...getSelectorMetadata(name)
    })));
  }, []);

  const updateMutation = useMutation({
    mutationFn: async (data: WidgetSettingsData) => {
      const res = await authFetch(apiUrl(`/api/projects/${projectId}/widget/settings`), {
        method: "PUT",
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || "Failed to update widget settings");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["widget-settings", projectId] });
      toast({ title: "Widget settings saved successfully!" });
    },
    onError: (err: any) => toast({
      title: "Failed to save settings",
      description: err?.message,
      variant: "destructive"
    }),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validationError) {
      toast({
        title: "Warning: CSS has syntax errors",
        description: "Your changes will be saved, but invalid CSS may not render cleanly.",
        variant: "destructive"
      });
    }
    updateMutation.mutate(formData);
  };

  const updateAppearance = (patch: Partial<WidgetAppearance>) => {
    setFormData((prev) => ({
      ...prev,
      appearance: {
        ...(prev.appearance || {}),
        ...patch,
      },
    }));
  };

  const handleCssChange = (value: string) => {
    setEditorCss(value);
    const val = validateCSS(value);
    setValidationError(val.valid ? null : val.error || "Syntax Error");
    setFormData((prev) => ({ ...prev, customCss: value }));
  };

  const handleResetAppearance = () => {
    if (window.confirm("Are you sure you want to reset appearance settings? Your knowledge base and API keys will not be affected.")) {
      setFormData((prev) => ({
        ...prev,
        botName: "AI Assistant",
        botAvatar: null,
        welcomeMessage: "Hello 👋 How can I help you today?",
        inputPlaceholder: "Ask a question...",
        onlineStatus: "Online",
        themeColor: "#8B5CF6",
        displayMode: "floating",
        position: "bottom-right",
        customCss: "",
        appearance: {
          ...DEFAULT_WIDGET_APPEARANCE,
          contactSharingPolicy: prev.appearance?.contactSharingPolicy,
        },
      }));
      setEditorCss("");
      setValidationError(null);
      toast({ title: "Appearance reset to defaults" });
    }
  };

  const updateAppearanceColor = (colorKey: string, hexValue: string) => {
    updateAppearance({
      themeMode: "custom",
      [colorKey]: hexValue,
    });
  };

  const handleSendPreviewMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewInput.trim()) return;
    const userText = previewInput.trim();
    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setPreviewMessages((prev) => [...prev, { role: "user", text: userText, time: nowTime }]);
    setPreviewInput("");
    setPreviewTyping(true);

    setTimeout(() => {
      setPreviewTyping(false);
      const replyTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setPreviewMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: `Simulated preview response from ${resolved.headerTitle || formData.botName || "AI Assistant"}: Your layout, colors, and message styles are applied live!`,
          time: replyTime,
        },
      ]);
    }, 550);
  };

  const applyVisualPreset = (preset: WidgetVisualPreset) => {
    setFormData((prev) => ({
      ...prev,
      themeColor: preset.themeColor,
      appearance: {
        ...(prev.appearance || {}),
        ...preset.appearance,
        secondaryColor: preset.secondaryColor,
        headerBg: preset.themeColor,
        userMsgBg: preset.themeColor,
        sendBtnBg: preset.themeColor,
        launcherBg: preset.themeColor,
      },
    }));
    toast({ title: `Applied "${preset.name}" preset` });
  };

  const applyCssThemePreset = (preset: typeof CSS_THEMES[0]) => {
    setFormData((prev) => ({
      ...prev,
      themeColor: preset.themeColor,
      appearance: {
        ...(prev.appearance || {}),
        headerBg: preset.themeColor,
        userMsgBg: preset.themeColor,
        sendBtnBg: preset.themeColor,
        launcherBg: preset.themeColor,
      },
    }));
    handleCssChange(preset.css);
    toast({ title: `Applied ${preset.name} CSS template` });
  };

  const handleCopyText = (text: string, name: string, type: "template" | "example") => {
    navigator.clipboard.writeText(text);
    if (type === "template") {
      setCopiedTemplate(name);
      setTimeout(() => setCopiedTemplate(null), 1500);
    } else {
      setCopiedExample(name);
      setTimeout(() => setCopiedExample(null), 1500);
    }
    toast({ title: "CSS copied to clipboard!" });
  };

  const handleExportCSS = () => {
    const blob = new Blob([editorCss], { type: "text/css" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${formData.botName || "chatbot"}-custom.css`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast({ title: "CSS file exported successfully!" });
  };

  const handleImportCSS = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === "string") {
        handleCssChange(text);
        toast({ title: "CSS file imported successfully!" });
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleGenerateCSS = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiError(null);
    setAiCssResult(null);

    try {
      const token = session?.access_token;
      const res = await fetch(apiUrl(`/api/projects/${projectId}/widget/generate-css`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ prompt: aiPrompt }),
      });

      if (!res.ok) throw new Error("AI service error");
      const data = await res.json();

      if (data.code === "AI_DISABLED") {
        setAiDisabled(true);
        setAiError(data.error || "AI Generator is unavailable");
      } else if (data.css) {
        const aiValidation = validateCSS(data.css);
        if (aiValidation.error === "This does not appear to be CSS") {
          setAiError("AI returned invalid output (not CSS). Please rephrase your prompt.");
        } else {
          setAiCssResult(data.css);
        }
      } else {
        throw new Error("Invalid response format");
      }
    } catch (err: any) {
      setAiError(err.message || "Failed to contact AI generator");
    } finally {
      setAiLoading(false);
    }
  };

  const filteredSelectors = parsedSelectors.filter((s) =>
    s.name.toLowerCase().includes(selectorSearch.toLowerCase()) ||
    s.description.toLowerCase().includes(selectorSearch.toLowerCase())
  );

  const resolved = resolveWidgetAppearance(formData);
  const calculatedPreviewCss = generateWidgetCss(formData);
  const isBottomLeft = formData.position === "bottom-left";
  const isFullScreenMode = formData.displayMode === "full-screen";
  const isPanelMode = formData.displayMode === "panel";
  const isMobileFull = previewMode === "mobile" && resolved.mobileBehavior === "fullscreen";

  if (isLoading) return <div className="flex justify-center p-8"><Loader2 className="animate-spin w-6 h-6 text-primary" /></div>;

  const previewTitle = resolved.headerTitle || formData.botName || "AI Assistant";
  const previewSubtitle = resolved.headerSubtitle || formData.onlineStatus || "Online";

  const renderPreviewAvatar = () => {
    if (!resolved.showAvatar) return null;
    const initial = (formData.botName || "A").charAt(0).toUpperCase();
    const avatarUrl = formData.botAvatar?.trim();
    return (
      <div className="avatar w-8 h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs overflow-hidden shrink-0">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={formData.botName || "Bot"}
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        ) : (
          initial
        )}
      </div>
    );
  };

  return (
    <TooltipProvider>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-6">
        {/* Left Column: Customization Controls */}
        <Card className="bg-card border-border flex flex-col justify-between shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-primary" />
                  Widget Studio
                </CardTitle>
                <CardDescription className="text-xs">
                  Customize layout, theme, branding, messages, composer, and behavior for your embedded widget.
                </CardDescription>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs gap-1.5 h-8 border-border hover:bg-muted"
                onClick={handleResetAppearance}
              >
                <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
                Reset
              </Button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between pt-0">
            <Tabs defaultValue="layout" className="w-full flex-1 flex flex-col justify-between">
              <TabsList className="mb-5 w-full grid grid-cols-3 sm:grid-cols-6 bg-muted/60 p-1 h-auto gap-1">
                <TabsTrigger value="layout" className="text-[11px] gap-1 py-1.5 px-2">
                  <Layout className="w-3.5 h-3.5" />
                  Layout
                </TabsTrigger>
                <TabsTrigger value="appearance" className="text-[11px] gap-1 py-1.5 px-2">
                  <Palette className="w-3.5 h-3.5" />
                  Theme
                </TabsTrigger>
                <TabsTrigger value="branding" className="text-[11px] gap-1 py-1.5 px-2">
                  <UserCheck className="w-3.5 h-3.5" />
                  Branding
                </TabsTrigger>
                <TabsTrigger value="messages" className="text-[11px] gap-1 py-1.5 px-2">
                  <MessageSquare className="w-3.5 h-3.5" />
                  Messages
                </TabsTrigger>
                <TabsTrigger value="behavior" className="text-[11px] gap-1 py-1.5 px-2">
                  <Zap className="w-3.5 h-3.5" />
                  Behavior
                </TabsTrigger>
                <TabsTrigger value="advanced" className="text-[11px] gap-1 py-1.5 px-2">
                  <Code className="w-3.5 h-3.5" />
                  Advanced
                </TabsTrigger>
              </TabsList>

              <form onSubmit={handleSubmit} className="space-y-6 flex-1 flex flex-col justify-between">
                <div className="space-y-6 flex-1">
                  {/* TAB 1: LAYOUT */}
                  <TabsContent value="layout" className="space-y-5 m-0">
                    <div className="flex items-center justify-between p-3.5 bg-muted/40 border border-border rounded-lg">
                      <div>
                        <h3 className="text-sm font-medium text-foreground">Enable Widget</h3>
                        <p className="text-xs text-muted-foreground">Allow customer chatbot embed script to render on external websites</p>
                      </div>
                      <Switch
                        checked={formData.isEnabled ?? true}
                        onCheckedChange={(c) => setFormData({ ...formData, isEnabled: c })}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Display Mode</label>
                        <Select
                          value={formData.displayMode || "floating"}
                          onValueChange={(val: any) => setFormData({ ...formData, displayMode: val })}
                        >
                          <SelectTrigger><SelectValue placeholder="Select mode" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="floating">Floating Bubble (Default)</SelectItem>
                            <SelectItem value="panel">Side Chat Panel</SelectItem>
                            <SelectItem value="full-screen">Full-Screen Overlay</SelectItem>
                            <SelectItem value="custom">Custom Container Element</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Screen Position</label>
                        <Select
                          value={formData.position || "bottom-right"}
                          onValueChange={(val: any) => setFormData({ ...formData, position: val })}
                        >
                          <SelectTrigger><SelectValue placeholder="Select position" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="bottom-right">Bottom Right</SelectItem>
                            <SelectItem value="bottom-left">Bottom Left</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-3 p-3.5 bg-muted/20 border border-border rounded-lg">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold">Chat Panel Dimensions</label>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {resolved.panelWidth} × {resolved.panelHeight}px
                        </span>
                      </div>
                      <Select
                        value={resolved.panelSizePreset}
                        onValueChange={(val: WidgetPanelSizePreset) => {
                          if (val !== "custom") {
                            const preset = PANEL_SIZE_PRESETS[val];
                            updateAppearance({
                              panelSizePreset: val,
                              panelWidth: preset.width,
                              panelHeight: preset.height,
                            });
                          } else {
                            updateAppearance({ panelSizePreset: "custom" });
                          }
                        }}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="compact">Compact (340×480)</SelectItem>
                          <SelectItem value="standard">Standard (380×600)</SelectItem>
                          <SelectItem value="large">Large (440×680)</SelectItem>
                          <SelectItem value="custom">Custom Dimensions</SelectItem>
                        </SelectContent>
                      </Select>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Width (280–560px)</label>
                          <Input
                            type="number"
                            min={280}
                            max={560}
                            value={resolved.panelWidth}
                            onChange={(e) => updateAppearance({
                              panelSizePreset: "custom",
                              panelWidth: Math.max(280, Math.min(560, Number(e.target.value) || 380)),
                            })}
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Height (400–800px)</label>
                          <Input
                            type="number"
                            min={400}
                            max={800}
                            value={resolved.panelHeight}
                            onChange={(e) => updateAppearance({
                              panelSizePreset: "custom",
                              panelHeight: Math.max(400, Math.min(800, Number(e.target.value) || 600)),
                            })}
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Launcher Size</label>
                        <Select
                          value={resolved.launcherSize}
                          onValueChange={(val: any) => updateAppearance({ launcherSize: val })}
                        >
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="sm">Small (48px)</SelectItem>
                            <SelectItem value="md">Medium (56px)</SelectItem>
                            <SelectItem value="lg">Large (64px)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Mobile Behavior</label>
                        <Select
                          value={resolved.mobileBehavior}
                          onValueChange={(val: any) => updateAppearance({ mobileBehavior: val })}
                        >
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="fullscreen">Full-Screen Drawer</SelectItem>
                            <SelectItem value="compact">Compact Floating Card</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold">Allowed Domains</label>
                      <p className="text-[11px] text-muted-foreground">Comma-separated authorized domains (e.g. example.com, mystore.shop)</p>
                      <Input
                        value={(formData.allowedDomains || []).join(", ")}
                        onChange={(e) => setFormData({
                          ...formData,
                          allowedDomains: e.target.value.split(",").map((d) => d.trim()).filter(Boolean),
                        })}
                        placeholder="example.com, localhost"
                      />
                    </div>
                  </TabsContent>

                  {/* TAB 2: APPEARANCE */}
                  <TabsContent value="appearance" className="space-y-5 m-0">
                    {/* Theme Mode */}
                    <div className="space-y-3 p-3.5 bg-muted/30 border border-border rounded-lg">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <label className="text-xs font-semibold text-foreground">Theme Mode</label>
                          <p className="text-[11px] text-muted-foreground">Light, dark, or custom element colors</p>
                        </div>
                        <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 p-1 rounded-md">
                          {[
                            { id: "dark", label: "Dark" },
                            { id: "light", label: "Light" },
                            { id: "custom", label: "Custom" },
                          ].map((m) => {
                            const active =
                              m.id === "dark"
                                ? resolved.themeMode === "dark" || resolved.themeMode === "all"
                                : resolved.themeMode === m.id;
                            return (
                              <Button
                                key={m.id}
                                type="button"
                                size="sm"
                                variant={active ? "secondary" : "ghost"}
                                className="h-7 text-xs px-2.5"
                                onClick={() => updateAppearance({ themeMode: m.id as any })}
                              >
                                {m.label}
                              </Button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Primary & Secondary Colors */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold">Primary Color</label>
                          <div className="flex items-center gap-2">
                            <Input
                              type="color"
                              className="w-10 h-8 p-0.5 bg-card border border-border rounded cursor-pointer shrink-0"
                              value={formData.themeColor || "#8B5CF6"}
                              onChange={(e) => {
                                const newHex = e.target.value;
                                setFormData((prev) => ({
                                  ...prev,
                                  themeColor: newHex,
                                  appearance: {
                                    ...(prev.appearance || {}),
                                    headerBg: newHex,
                                    userMsgBg: newHex,
                                    sendBtnBg: newHex,
                                    launcherBg: newHex,
                                  },
                                }));
                              }}
                            />
                            <Input
                              value={formData.themeColor || "#8B5CF6"}
                              onChange={(e) => {
                                const newHex = e.target.value;
                                setFormData((prev) => ({
                                  ...prev,
                                  themeColor: newHex,
                                  appearance: {
                                    ...(prev.appearance || {}),
                                    headerBg: newHex,
                                    userMsgBg: newHex,
                                    sendBtnBg: newHex,
                                    launcherBg: newHex,
                                  },
                                }));
                              }}
                              className="font-mono text-xs h-8"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold">Secondary / Gradient Color</label>
                          <div className="flex items-center gap-2">
                            <Input
                              type="color"
                              className="w-10 h-8 p-0.5 bg-card border border-border rounded cursor-pointer shrink-0"
                              value={resolved.secondaryColor}
                              onChange={(e) => updateAppearance({ secondaryColor: e.target.value })}
                            />
                            <Input
                              value={resolved.secondaryColor}
                              onChange={(e) => updateAppearance({ secondaryColor: e.target.value })}
                              className="font-mono text-xs h-8"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Visual Theme Presets */}
                    <div className="space-y-2">
                      <label className="text-xs font-semibold">Theme Presets</label>
                      <div className="flex flex-wrap gap-2">
                        {WIDGET_VISUAL_PRESETS.map((preset) => (
                          <Button
                            key={preset.id}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="text-xs gap-1.5 h-8 border-border hover:bg-muted"
                            onClick={() => applyVisualPreset(preset)}
                          >
                            <span
                              className="w-3 h-3 rounded-full inline-block border border-white/20"
                              style={{ background: `linear-gradient(135deg, ${preset.themeColor}, ${preset.secondaryColor})` }}
                            />
                            {preset.name}
                          </Button>
                        ))}
                      </div>
                    </div>

                    {/* Gradients, Borders, Shadows, Corners */}
                    <div className="space-y-3 p-3.5 bg-muted/20 border border-border rounded-lg">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="text-xs font-semibold">Enable Gradients</label>
                          <p className="text-[11px] text-muted-foreground">Blend primary and secondary colors</p>
                        </div>
                        <Switch
                          checked={resolved.useGradients}
                          onCheckedChange={(c) => updateAppearance({
                            useGradients: c,
                            headerGradient: c,
                            userBubbleGradient: c,
                            launcherGradient: c,
                          })}
                        />
                      </div>

                      {resolved.useGradients && (
                        <div className="flex flex-wrap gap-4 pt-1 border-t border-border/60 text-xs">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <Switch checked={resolved.headerGradient} onCheckedChange={(c) => updateAppearance({ headerGradient: c })} />
                            Header
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <Switch checked={resolved.userBubbleGradient} onCheckedChange={(c) => updateAppearance({ userBubbleGradient: c })} />
                            User Bubble
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <Switch checked={resolved.launcherGradient} onCheckedChange={(c) => updateAppearance({ launcherGradient: c })} />
                            Launcher
                          </label>
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-border/60">
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Shadow</label>
                          <Select
                            value={resolved.shadowIntensity}
                            onValueChange={(val: any) => updateAppearance({ shadowIntensity: val })}
                          >
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">None</SelectItem>
                              <SelectItem value="subtle">Subtle</SelectItem>
                              <SelectItem value="medium">Medium</SelectItem>
                              <SelectItem value="strong">Strong</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Border (px)</label>
                          <Input
                            type="number"
                            min={0}
                            max={4}
                            value={resolved.borderWidth}
                            onChange={(e) => updateAppearance({ borderWidth: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })}
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Panel Radius</label>
                          <Input
                            type="number"
                            min={0}
                            max={32}
                            value={resolved.panelRadius}
                            onChange={(e) => updateAppearance({ panelRadius: Math.max(0, Math.min(32, Number(e.target.value) || 0)) })}
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Bubble Radius</label>
                          <Input
                            type="number"
                            min={0}
                            max={24}
                            value={resolved.bubbleRadius}
                            onChange={(e) => updateAppearance({ bubbleRadius: Math.max(0, Math.min(24, Number(e.target.value) || 0)) })}
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Typography & Bubble Style */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Font Family</label>
                        <Select
                          value={resolved.fontFamily}
                          onValueChange={(val: any) => updateAppearance({ fontFamily: val })}
                        >
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="system">System UI</SelectItem>
                            <SelectItem value="inter">Inter</SelectItem>
                            <SelectItem value="roboto">Roboto</SelectItem>
                            <SelectItem value="poppins">Poppins</SelectItem>
                            <SelectItem value="georgia">Georgia (Serif)</SelectItem>
                            <SelectItem value="mono">Monospace</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Font Size (px)</label>
                        <Input
                          type="number"
                          min={12}
                          max={18}
                          value={resolved.fontSize}
                          onChange={(e) => updateAppearance({ fontSize: Math.max(12, Math.min(18, Number(e.target.value) || 14)) })}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Bubble Style</label>
                        <Select
                          value={resolved.bubbleStyle}
                          onValueChange={(val: any) => updateAppearance({ bubbleStyle: val })}
                        >
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="rounded">Rounded</SelectItem>
                            <SelectItem value="pill">Soft Pill</SelectItem>
                            <SelectItem value="sharp">Sharp</SelectItem>
                            <SelectItem value="bordered">Bordered</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* 16 Individual Color Overrides */}
                    {resolved.themeMode === "custom" && (
                      <div className="space-y-3 pt-2 border-t border-border">
                        <div>
                          <h4 className="text-xs font-semibold text-foreground">Individual Element Overrides</h4>
                          <p className="text-[11px] text-muted-foreground">Customize colors for specific chat interface components.</p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
                          {CUSTOM_COLOR_FIELDS.map((field) => {
                            const val = (formData.appearance && formData.appearance[field.key]) || field.default;
                            return (
                              <div key={field.key} className="space-y-1 p-2 bg-muted/20 border border-border/80 rounded-md">
                                <label className="text-[11px] font-medium text-foreground block truncate">{field.label}</label>
                                <div className="flex items-center gap-2">
                                  <Input
                                    type="color"
                                    className="w-8 h-7 p-0.5 bg-card border border-border rounded cursor-pointer shrink-0"
                                    value={val}
                                    onChange={(e) => updateAppearanceColor(field.key, e.target.value)}
                                  />
                                  <Input
                                    value={val}
                                    onChange={(e) => updateAppearanceColor(field.key, e.target.value)}
                                    placeholder={field.default}
                                    className="font-mono text-[11px] h-7 px-2"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </TabsContent>

                  {/* TAB 3: BRANDING */}
                  <TabsContent value="branding" className="space-y-5 m-0">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Assistant Name</label>
                        <Input
                          value={formData.botName || ""}
                          onChange={(e) => setFormData({ ...formData, botName: e.target.value })}
                          placeholder="AI Assistant"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Business Logo / Avatar URL</label>
                        <Input
                          value={formData.botAvatar || ""}
                          onChange={(e) => setFormData({ ...formData, botAvatar: e.target.value || null })}
                          placeholder="https://example.com/logo.png"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Header Title (Optional Override)</label>
                        <Input
                          value={resolved.headerTitle}
                          onChange={(e) => updateAppearance({ headerTitle: e.target.value })}
                          placeholder={formData.botName || "Defaults to Assistant Name"}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Header Subtitle (Optional Override)</label>
                        <Input
                          value={resolved.headerSubtitle}
                          onChange={(e) => updateAppearance({ headerSubtitle: e.target.value })}
                          placeholder={formData.onlineStatus || "Defaults to Online Status"}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Online Status Text</label>
                        <Input
                          value={formData.onlineStatus || ""}
                          onChange={(e) => setFormData({ ...formData, onlineStatus: e.target.value })}
                          placeholder="Online"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Status Dot Color</label>
                        <div className="flex items-center gap-2">
                          <Input
                            type="color"
                            className="w-10 h-9 p-0.5 bg-card border border-border rounded cursor-pointer shrink-0"
                            value={resolved.statusColor}
                            onChange={(e) => updateAppearance({ statusColor: e.target.value })}
                          />
                          <Input
                            value={resolved.statusColor}
                            onChange={(e) => updateAppearance({ statusColor: e.target.value })}
                            className="font-mono text-xs"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 p-3.5 bg-muted/20 border border-border rounded-lg">
                      <label className="text-xs font-semibold block">Branding Visibility</label>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Show Header</span>
                          <Switch checked={resolved.showHeader} onCheckedChange={(c) => updateAppearance({ showHeader: c })} />
                        </label>
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Show Avatar</span>
                          <Switch checked={resolved.showAvatar} onCheckedChange={(c) => updateAppearance({ showAvatar: c })} />
                        </label>
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Show Online Status</span>
                          <Switch checked={resolved.showStatus} onCheckedChange={(c) => updateAppearance({ showStatus: c })} />
                        </label>
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Show Powered By</span>
                          <Switch checked={resolved.showPoweredBy} onCheckedChange={(c) => updateAppearance({ showPoweredBy: c })} />
                        </label>
                      </div>
                    </div>
                  </TabsContent>

                  {/* TAB 4: MESSAGES & COMPOSER */}
                  <TabsContent value="messages" className="space-y-5 m-0">
                    <div className="space-y-3 p-3.5 bg-muted/20 border border-border rounded-lg">
                      <label className="text-xs font-semibold block">Chat Messages</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Message Spacing</label>
                          <Select
                            value={resolved.messageSpacing}
                            onValueChange={(val: any) => updateAppearance({ messageSpacing: val })}
                          >
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="compact">Compact</SelectItem>
                              <SelectItem value="comfortable">Comfortable</SelectItem>
                              <SelectItem value="spacious">Spacious</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Message Alignment</label>
                          <Select
                            value={resolved.messageAlignment}
                            onValueChange={(val: any) => updateAppearance({ messageAlignment: val })}
                          >
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="standard">Standard (User Right / AI Left)</SelectItem>
                              <SelectItem value="left">All Left-Aligned</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 text-xs">
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Typing Indicator</span>
                          <Switch checked={resolved.showTypingIndicator} onCheckedChange={(c) => updateAppearance({ showTypingIndicator: c })} />
                        </label>
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Timestamps</span>
                          <Switch checked={resolved.showTimestamps} onCheckedChange={(c) => updateAppearance({ showTimestamps: c })} />
                        </label>
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Feedback Icons</span>
                          <Switch checked={resolved.showFeedback} onCheckedChange={(c) => updateAppearance({ showFeedback: c })} />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-3 p-3.5 bg-muted/20 border border-border rounded-lg">
                      <label className="text-xs font-semibold block">Composer</label>
                      <div className="space-y-1.5">
                        <label className="text-[11px] text-muted-foreground">Input Placeholder</label>
                        <Input
                          value={formData.inputPlaceholder || ""}
                          onChange={(e) => setFormData({ ...formData, inputPlaceholder: e.target.value })}
                          placeholder="Ask a question..."
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Input Bar Shape</label>
                          <Select
                            value={resolved.inputRadius}
                            onValueChange={(val: any) => updateAppearance({ inputRadius: val })}
                          >
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pill">Pill</SelectItem>
                              <SelectItem value="rounded">Rounded</SelectItem>
                              <SelectItem value="square">Square</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Send Button Shape</label>
                          <Select
                            value={resolved.sendButtonStyle}
                            onValueChange={(val: any) => updateAppearance({ sendButtonStyle: val })}
                          >
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="circle">Circle</SelectItem>
                              <SelectItem value="rounded">Rounded</SelectItem>
                              <SelectItem value="square">Square</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Show Microphone</span>
                          <Switch checked={resolved.showMicrophone} onCheckedChange={(c) => updateAppearance({ showMicrophone: c })} />
                        </label>
                        <label className="flex items-center justify-between p-2 rounded border border-border/60 bg-background/40">
                          <span>Enable Microphone</span>
                          <Switch
                            checked={resolved.microphoneEnabled}
                            disabled={!resolved.showMicrophone}
                            onCheckedChange={(c) => updateAppearance({ microphoneEnabled: c })}
                          />
                        </label>
                      </div>
                    </div>
                  </TabsContent>

                  {/* TAB 5: BEHAVIOR */}
                  <TabsContent value="behavior" className="space-y-5 m-0">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold">Welcome Message</label>
                      <p className="text-[11px] text-muted-foreground">Initial greeting shown when visitors open the chatbot</p>
                      <Textarea
                        value={formData.welcomeMessage || ""}
                        onChange={(e) => setFormData({ ...formData, welcomeMessage: e.target.value })}
                        placeholder="Hello 👋 How can I help you today?"
                        className="h-20"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold">Launcher Tooltip</label>
                      <p className="text-[11px] text-muted-foreground">Optional callout pill displayed next to the closed launcher button</p>
                      <Input
                        value={resolved.launcherTooltip}
                        onChange={(e) => updateAppearance({ launcherTooltip: e.target.value })}
                        placeholder="Need help? Chat with us!"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Auto-Open Behavior</label>
                        <Select
                          value={resolved.autoOpen}
                          onValueChange={(val: any) => updateAppearance({ autoOpen: val })}
                        >
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="never">Never (Click to Open)</SelectItem>
                            <SelectItem value="immediately">Open Immediately</SelectItem>
                            <SelectItem value="delay">Open After Delay</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {resolved.autoOpen === "delay" && (
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold">Auto-Open Delay (seconds)</label>
                          <Input
                            type="number"
                            min={1}
                            max={60}
                            value={resolved.autoOpenDelaySeconds}
                            onChange={(e) => updateAppearance({
                              autoOpenDelaySeconds: Math.max(1, Math.min(60, Number(e.target.value) || 5)),
                            })}
                          />
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Open / Close Animation</label>
                        <Select
                          value={resolved.animationStyle}
                          onValueChange={(val: any) => updateAppearance({ animationStyle: val })}
                        >
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="slide">Slide & Scale</SelectItem>
                            <SelectItem value="fade">Fade</SelectItem>
                            <SelectItem value="scale">Pop Scale</SelectItem>
                            <SelectItem value="none">None (Instant)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <label className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/20">
                        <div>
                          <span className="font-medium block">Allow Expand / Minimize</span>
                          <span className="text-[11px] text-muted-foreground">Show expand toggle in header</span>
                        </div>
                        <Switch checked={resolved.allowExpand} onCheckedChange={(c) => updateAppearance({ allowExpand: c })} />
                      </label>

                      <label className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/20">
                        <div>
                          <span className="font-medium block">Respect Reduced Motion</span>
                          <span className="text-[11px] text-muted-foreground">Honor prefers-reduced-motion</span>
                        </div>
                        <Switch checked={resolved.respectReducedMotion} onCheckedChange={(c) => updateAppearance({ respectReducedMotion: c })} />
                      </label>
                    </div>
                  </TabsContent>

                  {/* TAB 6: ADVANCED & CUSTOM CSS */}
                  <TabsContent value="advanced" className="space-y-6 m-0">
                    {formData.displayMode === "custom" && (
                      <div className="space-y-2">
                        <label className="text-sm font-medium">Custom Container Element ID</label>
                        <Input
                          value={formData.customContainerId || ""}
                          onChange={(e) => setFormData({ ...formData, customContainerId: e.target.value })}
                          placeholder="nova-chat-container"
                        />
                      </div>
                    )}

                    <div className="space-y-4">
                      <div>
                        <label className="text-sm font-medium">Public Business Contact Details (Widget Handoff)</label>
                        <p className="text-xs text-muted-foreground">
                          Only approved public contact channels are shared with website visitors. Private administrative numbers are never exposed publicly.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {(
                          [
                            { key: "whatsapp", label: "WhatsApp Number", placeholder: "+1234567890" },
                            { key: "telegram", label: "Telegram Username", placeholder: "@support" },
                            { key: "email", label: "Support Email", placeholder: "help@example.com" },
                            { key: "phone", label: "Phone Number", placeholder: "+1234567890" },
                            { key: "address", label: "Business Address", placeholder: "123 Main St, Suite 100" },
                          ] as const
                        ).map(({ key, label, placeholder }) => {
                          const policyMap = (formData.appearance?.contactSharingPolicy || formData.contactSharingPolicy || {}) as Record<string, string>;
                          const currentMode = policyMap[key] || "follow_prompt";
                          return (
                            <div key={key} className="space-y-1.5 p-2.5 rounded-md border border-border/60 bg-muted/20">
                              <div className="flex items-center justify-between gap-2">
                                <label className="text-xs font-medium text-muted-foreground">{label}</label>
                                <select
                                  aria-label={`${label} sharing policy`}
                                  value={currentMode}
                                  onChange={(e) =>
                                    setFormData({
                                      ...formData,
                                      appearance: {
                                        ...(formData.appearance || {}),
                                        contactSharingPolicy: {
                                          ...policyMap,
                                          [key]: e.target.value,
                                        },
                                      },
                                    })
                                  }
                                  className="text-[11px] bg-background border border-border rounded px-1.5 py-0.5 text-foreground"
                                >
                                  <option value="follow_prompt">Follow System Prompt</option>
                                  <option value="on_request">Only When Visitor Asks</option>
                                  <option value="always">Always Share</option>
                                  <option value="never">Never Share (Private)</option>
                                </select>
                              </div>
                              <Input
                                value={formData.humanHandoffLinks?.[key] || ""}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    humanHandoffLinks: { ...formData.humanHandoffLinks, [key]: e.target.value },
                                  })
                                }
                                placeholder={placeholder}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom CSS Editor Section */}
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <label className="text-sm font-medium text-foreground">Custom CSS Code (Optional)</label>
                          <button
                            type="button"
                            onClick={() => setIsAssistantOpen(true)}
                            className="text-muted-foreground hover:text-primary transition-colors focus:outline-none"
                            title="Open CSS Assistant & AI Generator"
                          >
                            <Info className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="file"
                            id="import-css-file"
                            accept=".css"
                            onChange={handleImportCSS}
                            className="hidden"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="w-7 h-7"
                            title="Import CSS file"
                            onClick={() => document.getElementById("import-css-file")?.click()}
                          >
                            <Upload className="w-4 h-4 text-muted-foreground hover:text-foreground" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="w-7 h-7"
                            title="Export CSS file"
                            onClick={handleExportCSS}
                          >
                            <Download className="w-4 h-4 text-muted-foreground hover:text-foreground" />
                          </Button>
                        </div>
                      </div>

                      <div className="relative">
                        <Textarea
                          value={editorCss}
                          onChange={(e) => handleCssChange(e.target.value)}
                          placeholder="/* Optional custom CSS overrides. e.g. */&#10;.chat-panel { border-radius: 20px !important; }"
                          className="font-mono text-[11px] h-40 bg-zinc-950 border-zinc-800 text-zinc-300 focus:border-zinc-700"
                        />
                      </div>

                      <div className="flex items-center justify-between text-xs font-semibold mt-1">
                        {editorCss.trim() === "" ? (
                          <span className="text-muted-foreground/60">No custom CSS overrides (using studio settings)</span>
                        ) : validationError ? (
                          <span className="text-red-500 flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            {validationError}
                          </span>
                        ) : (
                          <span className="text-green-500 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 shrink-0 bg-green-500/10 p-0.5 rounded-full" />
                            Valid CSS (Live Preview Updated)
                          </span>
                        )}
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs text-primary"
                          onClick={() => setIsAssistantOpen(true)}
                        >
                          Open CSS & AI Assistant →
                        </Button>
                      </div>
                    </div>
                  </TabsContent>
                </div>

                <div className="pt-4 border-t border-border mt-auto">
                  <Button
                    type="submit"
                    disabled={updateMutation.isPending || validationError === "This does not appear to be CSS"}
                    className="w-full gap-2 font-medium"
                  >
                    {updateMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Save Widget Settings
                  </Button>
                </div>
              </form>
            </Tabs>
          </CardContent>
        </Card>

        {/* Right Column: Reactive Live Preview Pane */}
        <Card className="bg-card border-border overflow-hidden flex flex-col sticky top-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 pb-3 px-5 pt-4">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <Eye className="w-4 h-4 text-primary" />
                Live Widget Preview
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  Simulated Preview
                </span>
              </CardTitle>
              <CardDescription className="text-xs">
                Matches embedded widget layout, styles, and controls ({resolved.panelWidth}×{resolved.panelHeight}px)
              </CardDescription>
            </div>

            {/* Viewport Switcher */}
            <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 p-1 rounded-lg">
              <Button
                type="button"
                size="sm"
                variant={previewMode === "desktop" ? "secondary" : "ghost"}
                className="h-7 px-2 text-xs gap-1"
                onClick={() => setPreviewMode("desktop")}
              >
                <Monitor className="w-3.5 h-3.5" />
                Desktop
              </Button>
              <Button
                type="button"
                size="sm"
                variant={previewMode === "tablet" ? "secondary" : "ghost"}
                className="h-7 px-2 text-xs gap-1"
                onClick={() => setPreviewMode("tablet")}
              >
                <Tablet className="w-3.5 h-3.5" />
                Tablet
              </Button>
              <Button
                type="button"
                size="sm"
                variant={previewMode === "mobile" ? "secondary" : "ghost"}
                className="h-7 px-2 text-xs gap-1"
                onClick={() => setPreviewMode("mobile")}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Mobile
              </Button>
            </div>
          </div>

          <CardContent className="flex-1 bg-zinc-900 p-4 relative flex items-center justify-center overflow-auto h-[620px] min-h-[500px]">
            <style dangerouslySetInnerHTML={{ __html: scopeCSS(calculatedPreviewCss, ".preview-container") }} />

            {/* Device Frame */}
            <div
              className="preview-container bg-zinc-950 border border-zinc-800 transition-all duration-300 relative overflow-hidden flex flex-col rounded-xl shadow-2xl"
              style={{
                width: previewMode === "mobile" ? "340px" : previewMode === "tablet" ? "480px" : "100%",
                height: previewMode === "mobile" ? "100%" : previewMode === "tablet" ? "520px" : "100%",
                maxHeight: "100%",
              }}
            >
              {/* Simulated host website background */}
              <div className="p-6 opacity-15 pointer-events-none select-none">
                <div className="w-2/3 h-5 bg-zinc-700 rounded mb-4"></div>
                <div className="w-full h-3 bg-zinc-700 rounded mb-2"></div>
                <div className="w-5/6 h-3 bg-zinc-700 rounded mb-2"></div>
                <div className="w-3/4 h-3 bg-zinc-700 rounded"></div>
              </div>

              {/* Widget Overlay Container */}
              <div
                className={`absolute inset-0 ${isFullScreenMode || isMobileFull ? "p-0" : "p-4"} flex flex-col justify-end ${isBottomLeft ? "items-start" : "items-end"} pointer-events-none`}
              >
                {previewOpen && (
                  <div
                    className="chat-panel open flex flex-col pointer-events-auto overflow-hidden transition-all duration-200"
                    style={
                      isFullScreenMode || isMobileFull
                        ? { width: "100%", height: "100%", borderRadius: 0 }
                        : isPanelMode
                          ? {
                              width: `min(100%, ${previewExpanded ? 460 : Math.min(resolved.panelWidth, 400)}px)`,
                              height: "100%",
                            }
                          : {
                              width: `min(100%, ${previewExpanded ? 460 : resolved.panelWidth}px)`,
                              height: `min(calc(100% - 68px), ${previewExpanded ? 540 : resolved.panelHeight}px)`,
                              marginBottom: "12px",
                            }
                    }
                  >
                    {resolved.showHeader ? (
                      <div className="header p-3.5 flex items-center justify-between shrink-0">
                        <div className="header-info flex items-center gap-2.5 min-w-0">
                          {renderPreviewAvatar()}
                          <div className="min-w-0">
                            <h4 className="title font-semibold text-sm leading-none truncate">{previewTitle}</h4>
                            {(resolved.showStatus || resolved.headerSubtitle) && (
                              <span className="subtitle text-[11px] opacity-90 mt-1 flex items-center gap-1.5 truncate">
                                {resolved.showStatus && <span className="status-dot w-1.5 h-1.5 rounded-full inline-block shrink-0" />}
                                {previewSubtitle}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {resolved.allowExpand && !isFullScreenMode && !isMobileFull && (
                            <button
                              type="button"
                              className="expand-btn p-1 opacity-80 hover:opacity-100 rounded"
                              onClick={() => setPreviewExpanded((v) => !v)}
                              aria-label={previewExpanded ? "Minimize preview" : "Expand preview"}
                            >
                              {previewExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          <button
                            type="button"
                            className="close-btn p-1 opacity-80 hover:opacity-100 rounded"
                            onClick={() => setPreviewOpen(false)}
                            aria-label="Close preview"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end p-2 shrink-0">
                        <button
                          type="button"
                          className="close-btn p-1 rounded-full bg-black/30 text-white"
                          onClick={() => setPreviewOpen(false)}
                          aria-label="Close preview"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="messages flex-1 p-3.5 overflow-y-auto flex flex-col">
                      <div className="message bot max-w-[85%]">
                        <div>{formData.welcomeMessage || "Hello 👋 How can I help you today?"}</div>
                        {resolved.showTimestamps && <span className="block text-[10px] opacity-60 mt-1">Just now</span>}
                      </div>

                      {previewMessages.map((msg, idx) => (
                        <div key={idx} className={`message ${msg.role} max-w-[85%]`}>
                          {msg.role === "bot" && (
                            <div className="text-[9px] uppercase tracking-wider opacity-60 mb-1 font-semibold">
                              Preview AI Response
                            </div>
                          )}
                          <div>{msg.text}</div>
                          {resolved.showTimestamps && <span className="block text-[10px] opacity-60 mt-1">{msg.time}</span>}
                          {msg.role === "bot" && resolved.showFeedback && (
                            <div className="feedback-actions flex gap-1.5 pt-1.5 border-t border-white/10 mt-2">
                              <button type="button" className="fb-btn text-xs opacity-70 hover:opacity-100" aria-label="Like">👍</button>
                              <button type="button" className="fb-btn text-xs opacity-70 hover:opacity-100" aria-label="Dislike">👎</button>
                              <button type="button" className="fb-btn text-xs opacity-70 hover:opacity-100" aria-label="Suggestion">💡</button>
                            </div>
                          )}
                        </div>
                      ))}

                      {previewTyping && resolved.showTypingIndicator && (
                        <div className="message bot self-start flex items-center gap-1 py-2.5 px-3.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60 animate-bounce" />
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60 animate-bounce [animation-delay:120ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60 animate-bounce [animation-delay:240ms]" />
                        </div>
                      )}
                    </div>

                    <form onSubmit={handleSendPreviewMessage} className="input-area p-3 shrink-0">
                      <div className="input-wrapper flex items-center px-3.5 py-1 gap-1.5">
                        <input
                          type="text"
                          className="flex-1 bg-transparent border-none focus:outline-none min-w-0 py-1.5"
                          placeholder={formData.inputPlaceholder || "Ask a question..."}
                          value={previewInput}
                          onChange={(e) => setPreviewInput(e.target.value)}
                          aria-label="Preview chat input"
                        />
                        {resolved.showMicrophone && (
                          <button
                            type="button"
                            disabled={!resolved.microphoneEnabled}
                            className="mic-btn p-1 rounded-full disabled:opacity-40"
                            title={resolved.microphoneEnabled ? "Voice input (simulated)" : "Microphone disabled"}
                            aria-label="Voice input"
                          >
                            <Mic className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button type="submit" className="send-btn w-8 h-8 flex items-center justify-center shrink-0" aria-label="Send message">
                          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
                        </button>
                      </div>
                      {resolved.showPoweredBy && (
                        <div className="text-center text-[10px] opacity-60 mt-1.5">Powered by NOVA AI</div>
                      )}
                    </form>
                  </div>
                )}

                {(!previewOpen || formData.displayMode === "floating") && (
                  <div className={`flex items-center gap-2.5 pointer-events-auto ${isBottomLeft ? "flex-row-reverse" : "flex-row"}`}>
                    {!previewOpen && resolved.launcherTooltip && (
                      <button
                        type="button"
                        onClick={() => setPreviewOpen(true)}
                        className="px-3 py-1.5 rounded-full text-xs font-medium shadow-lg border"
                        style={{
                          backgroundColor: resolved.widgetBg,
                          color: resolved.aiMsgText,
                          borderColor: resolved.borderColor,
                        }}
                      >
                        {resolved.launcherTooltip}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewOpen((v) => !v)}
                      className="floating-button shadow-lg flex items-center justify-center cursor-pointer shrink-0"
                      aria-label={previewOpen ? "Minimize widget preview" : "Open widget preview"}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 21 1.9-5.7a8.5 8.5 0 1 1 3.8 3.8z"/></svg>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* CSS Assistant Sheet (Preserved) */}
        <Sheet open={isAssistantOpen} onOpenChange={setIsAssistantOpen}>
          <SheetContent className="w-[450px] sm:w-[500px] max-w-full overflow-y-auto flex flex-col bg-zinc-950 border-l border-zinc-800 text-zinc-100 p-6">
            <SheetHeader className="border-b border-zinc-800 pb-4 mb-4">
              <SheetTitle className="text-zinc-100 flex items-center gap-2">
                <Info className="w-5 h-5 text-primary" />
                Custom CSS Assistant
              </SheetTitle>
              <SheetDescription className="text-zinc-400 text-xs">
                Browse widget selectors, apply built-in CSS templates, or use the AI CSS generator.
              </SheetDescription>
            </SheetHeader>

            <Tabs defaultValue="selectors" className="w-full flex-1 flex flex-col">
              <TabsList className="bg-zinc-900 border border-zinc-800 p-1 mb-4 grid grid-cols-3">
                <TabsTrigger value="selectors" className="text-xs">Selectors</TabsTrigger>
                <TabsTrigger value="themes" className="text-xs">Templates</TabsTrigger>
                <TabsTrigger value="ai" className="text-xs flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-yellow-400" />
                  AI Generator
                </TabsTrigger>
              </TabsList>

              <TabsContent value="selectors" className="space-y-4 flex-1 m-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-2.5" />
                  <Input
                    placeholder="Search selector name or description..."
                    className="pl-9 bg-zinc-900 border-zinc-800 text-xs focus:border-zinc-700 h-9 text-zinc-200"
                    value={selectorSearch}
                    onChange={(e) => setSelectorSearch(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5 max-h-[280px] overflow-y-auto border border-zinc-800 p-2 rounded-lg bg-zinc-900/40">
                  <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold px-2 block">
                    Available CSS Selectors
                  </span>
                  {filteredSelectors.length === 0 ? (
                    <p className="text-xs text-zinc-500 p-3 italic">No selectors matching search</p>
                  ) : (
                    filteredSelectors.map((sel) => (
                      <Tooltip key={sel.name}>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            className={`w-full text-left px-3 py-2 rounded-md transition-colors text-xs font-mono flex items-center justify-between ${
                              selectedSelector?.name === sel.name
                                ? "bg-primary text-white"
                                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300"
                            }`}
                            onClick={() => setSelectedSelector(sel)}
                          >
                            <span>{sel.name}</span>
                            <span className="text-[9px] opacity-75 font-sans">Details →</span>
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="bg-zinc-800 text-zinc-100 border border-zinc-700 text-xs p-2 max-w-xs shadow-xl">
                          <p className="font-semibold">{sel.name}</p>
                          <p className="text-[11px] text-zinc-300 mt-0.5">{sel.description}</p>
                        </TooltipContent>
                      </Tooltip>
                    ))
                  )}
                </div>

                {selectedSelector && (
                  <div className="p-4 bg-zinc-900 border border-zinc-800 rounded-lg space-y-3 relative">
                    <button
                      type="button"
                      onClick={() => setSelectedSelector(null)}
                      className="absolute top-2 right-2 text-zinc-500 hover:text-zinc-200 focus:outline-none"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <div>
                      <span className="text-[10px] bg-primary/20 text-primary px-2 py-0.5 rounded font-mono font-bold">{selectedSelector.name}</span>
                      <h4 className="text-xs font-semibold text-zinc-200 mt-2">What it controls</h4>
                      <p className="text-xs text-zinc-400 leading-relaxed mt-0.5">{selectedSelector.description}</p>
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-zinc-200">Common CSS properties</h4>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {selectedSelector.properties.map((p: string) => (
                          <span key={p} className="text-[10px] bg-zinc-950 text-zinc-400 px-1.5 py-0.5 rounded font-mono border border-zinc-800">{p}</span>
                        ))}
                      </div>
                    </div>
                    <div className="pt-2 flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="w-full text-xs gap-1.5 h-8 border-zinc-800 bg-transparent hover:bg-zinc-800"
                        onClick={() => {
                          const current = editorCss;
                          const delimiter = current && !current.endsWith("\n") ? "\n\n" : "";
                          handleCssChange(`${current}${delimiter}${selectedSelector.example}`);
                          toast({ title: `Injected CSS example for ${selectedSelector.name}` });
                        }}
                      >
                        <Play className="w-3 h-3 text-green-400" />
                        Inject Example
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="w-full text-xs gap-1.5 h-8"
                        onClick={() => {
                          const promptText = `I want to customize the "${selectedSelector.name}" selector in my chatbot widget.\nThis selector controls: ${selectedSelector.description}\nPlease generate custom CSS code for "${selectedSelector.name}".`;
                          navigator.clipboard.writeText(promptText);
                          toast({ title: "Prompt template copied to clipboard!" });
                        }}
                      >
                        <Copy className="w-3 h-3" />
                        Copy Prompt
                      </Button>
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="themes" className="space-y-4 flex-1 m-0">
                <div className="space-y-3">
                  {CSS_THEMES.map((theme) => (
                    <div key={theme.name} className="p-3.5 bg-zinc-900 border border-zinc-800 rounded-lg flex flex-col justify-between gap-3">
                      <div>
                        <h4 className="text-xs font-semibold text-zinc-200">{theme.name}</h4>
                        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{theme.description}</p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          className="text-xs gap-1 h-7.5 w-full bg-primary text-white"
                          onClick={() => applyCssThemePreset(theme)}
                        >
                          <Play className="w-3 h-3" />
                          Apply Template
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="text-xs gap-1 h-7.5 w-full border-zinc-800 hover:bg-zinc-800 bg-transparent"
                          onClick={() => handleCopyText(theme.css, theme.name, "template")}
                        >
                          {copiedTemplate === theme.name ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                          Copy CSS
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="ai" className="space-y-4 flex-1 m-0">
                {aiDisabled ? (
                  <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 text-yellow-400 rounded-lg text-xs leading-relaxed flex gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">AI Assistant Offline</p>
                      <p className="mt-1 opacity-90">No Gemini API keys configured. You can use appearance controls and theme presets directly.</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <form onSubmit={handleGenerateCSS} className="space-y-2">
                      <label className="text-xs font-semibold text-zinc-300">Describe desired widget appearance</label>
                      <Textarea
                        placeholder="Make the header background dark blue, apply 16px rounded corners to messages..."
                        className="bg-zinc-900 border-zinc-800 text-xs text-zinc-200 focus:border-zinc-700 h-24 placeholder-zinc-500"
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                      />
                      <Button
                        type="submit"
                        disabled={aiLoading || !aiPrompt.trim()}
                        className="w-full text-xs h-9 gap-1.5"
                      >
                        {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-yellow-400" />}
                        Generate CSS Styles
                      </Button>
                    </form>

                    {aiError && (
                      <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg text-xs flex gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{aiError}</span>
                      </div>
                    )}

                    {aiCssResult && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-zinc-300">Generated CSS Output</label>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => handleCopyText(aiCssResult, "ai-result", "example")}
                          >
                            <Copy className="w-3.5 h-3.5 text-zinc-400" />
                          </Button>
                        </div>
                        <pre className="text-[10px] bg-zinc-950 p-3 rounded-lg border border-zinc-800 text-zinc-300 font-mono overflow-x-auto max-h-[180px]">
                          {aiCssResult}
                        </pre>
                        <Button
                          type="button"
                          size="sm"
                          className="w-full text-xs"
                          onClick={() => {
                            handleCssChange(aiCssResult);
                            toast({ title: "Applied generated CSS to editor!" });
                          }}
                        >
                          Apply to Editor
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}
