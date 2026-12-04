import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../contexts/AuthContext";
import { useAuthFetch } from "@/hooks/use-auth-fetch";
import { apiUrl } from "@/lib/api-url";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Loader2,
  MessageSquare,
  Users,
  Zap,
  DollarSign,
  Activity,
  RefreshCw,
  Download,
  TrendingUp,
  TrendingDown,
  Radio,
  Plus,
  Search,
  Trash2,
  CheckCircle2,
  MessageCircle,
  UserCheck,
  FileSpreadsheet,
  Layers,
  HelpCircle,
  AlertTriangle,
  BarChart2,
  Sparkles,
  Edit3,
  Check,
  ArrowLeft,
  Volume2,
  VolumeX,
  Target,
  ThumbsUp,
  Clock,
  CheckCheck,
  PieChart,
  Cpu,
  Copy,
  RotateCcw,
  GitBranch,
  Eraser
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from "recharts";
import { toast } from "sonner";

function DeltaBadge({ delta }: { delta: number | null | undefined }) {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return null;
  const isPositive = delta > 0;
  const isNegative = delta < 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.2 rounded-full ${
        isPositive
          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
          : isNegative
          ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
          : "bg-muted text-muted-foreground"
      }`}
    >
      {isPositive ? <TrendingUp className="w-2.5 h-2.5" /> : isNegative ? <TrendingDown className="w-2.5 h-2.5" /> : null}
      {isPositive ? `+${delta}%` : `${delta}%`}
    </span>
  );
}

export function Analytics({
  projectId,
  onSelectTab
}: {
  projectId: string;
  onSelectTab?: (tab: string, subtab?: string, options?: { pushHistory?: boolean }) => void;
}) {
  useAuth();
  const authFetch = useAuthFetch();
  const queryClient = useQueryClient();
  const [timeframe, setTimeframe] = useState<"24h" | "7d" | "30d" | "90d" | "all">("7d");
  const [activeInnerTab, setActiveInnerTab] = useState("overview");
  const [isLive, setIsLive] = useState(true);
  const [streamStatus, setStreamStatus] = useState<"connected" | "connecting" | "reconnecting" | "paused">("connecting");
  const [liveActiveNow, setLiveActiveNow] = useState<number | null>(null);
  const [liveCounters, setLiveCounters] = useState<{
    totalSessions?: number;
    totalMsgs?: number;
    totalLeads?: number;
    unresolvedGaps?: number;
  } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [realtimeActivities, setRealtimeActivities] = useState<any[]>([]);
  const [lastRefetchedAt, setLastRefetchedAt] = useState<Date>(new Date());
  const [secondsSinceSync, setSecondsSinceSync] = useState(0);
  const [livePulseFlash, setLivePulseFlash] = useState(false);
  const soundEnabledRef = useRef(soundEnabled);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Filters & State
  const [leadSearch, setLeadSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [scoreFilter, setScoreFilter] = useState<string>("ALL");
  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);
  const [faqSearch, setFaqSearch] = useState("");
  const [faqCategoryFilter, setFaqCategoryFilter] = useState("ALL");
  const [gapFilter, setGapFilter] = useState<"ALL" | "UNRESOLVED" | "RESOLVED">("ALL");
  const [feedbackFilter, setFeedbackFilter] = useState<"ALL" | "LIKE" | "DISLIKE" | "SUGGESTION">("ALL");
  const [activityFilter, setActivityFilter] = useState<string>("ALL");

  const [newLeadForm, setNewLeadForm] = useState({
    name: "",
    email: "",
    phone: "",
    company: "",
    notes: "",
    status: "NEW",
    score: "MEDIUM"
  });

  const [editingLead, setEditingLead] = useState<any | null>(null);

  const triggerPulseFlash = useCallback(() => {
    setLivePulseFlash(true);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => setLivePulseFlash(false), 1200);
  }, []);

  // Audio Chime on live event arrival
  const playChime = useCallback(() => {
    if (!soundEnabledRef.current || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch {}
  }, []);

  // Upgraded Analytics Query
  const {
    data: analyticsData,
    isLoading: isLoadingAnalytics,
    isFetching: isFetchingAnalytics,
    refetch: refetchAnalytics
  } = useQuery({
    queryKey: ["widget-analytics", projectId, timeframe],
    queryFn: async () => {
      const res = await authFetch(apiUrl(`/api/projects/${projectId}/widget/analytics?timeframe=${timeframe}`));
      if (!res.ok) {
        return null;
      }
      setLastRefetchedAt(new Date());
      return res.json();
    },
    enabled: !!projectId,
    refetchInterval: isLive
      ? streamStatus === "connected"
        ? 30000 // Safety net sync even while SSE is healthy
        : 4000 // Fast fallback polling when SSE is reconnecting/paused
      : false,
  });

  // Reset per-project live state when switching projects
  useEffect(() => {
    setRealtimeActivities([]);
    setLiveActiveNow(null);
    setLiveCounters(null);
  }, [projectId]);

  // Live Timer: seconds since last sync
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsSinceSync(Math.max(0, Math.floor((Date.now() - lastRefetchedAt.getTime()) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [lastRefetchedAt]);

  // Connect to SSE Activity & Analytics Real-time Stream with resilient auto-reconnect
  useEffect(() => {
    if (!projectId || !isLive) {
      setStreamStatus("paused");
      return;
    }

    let isMounted = true;
    let activeController: AbortController | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempt = 0;

    const scheduleAnalyticsInvalidation = () => {
      if (invalidateTimer) return;
      invalidateTimer = setTimeout(() => {
        invalidateTimer = null;
        if (!isMounted) return;
        queryClient.invalidateQueries({ queryKey: ["widget-analytics", projectId] });
        setLastRefetchedAt(new Date());
      }, 200);
    };

    const scheduleReconnect = () => {
      if (!isMounted) return;
      setStreamStatus("reconnecting");
      const delayMs = Math.min(15000, 1000 * Math.pow(2, Math.min(retryAttempt, 4)));
      retryAttempt += 1;
      reconnectTimer = setTimeout(() => {
        if (isMounted) connectStream();
      }, delayMs);
    };

    async function connectStream() {
      if (!isMounted) return;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      try {
        setStreamStatus(retryAttempt > 0 ? "reconnecting" : "connecting");
        const streamUrl = apiUrl(`/api/projects/${projectId}/widget/analytics/stream`);
        const res = await authFetch(streamUrl, {
          signal: controller.signal,
          headers: { Accept: "text/event-stream" }
        });

        if (!res.ok || !res.body) {
          scheduleReconnect();
          return;
        }

        if (isMounted) {
          setStreamStatus("connected");
          retryAttempt = 0;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (isMounted) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() || "";

          for (const chunk of parts) {
            const trimmed = chunk.trim();
            if (trimmed.startsWith("data: ")) {
              try {
                const eventData = JSON.parse(trimmed.slice(6));
                if (!isMounted) break;

                if (eventData.type === "connected") {
                  setStreamStatus("connected");
                } else if (eventData.type === "pulse") {
                  if (typeof eventData.activeNow === "number") {
                    setLiveActiveNow(eventData.activeNow);
                  }
                  if (eventData.counters) {
                    setLiveCounters(eventData.counters);
                  }
                  if (eventData.changed) {
                    triggerPulseFlash();
                    scheduleAnalyticsInvalidation();
                  }
                } else if (eventData.type === "metrics_invalidate") {
                  triggerPulseFlash();
                  scheduleAnalyticsInvalidation();
                } else if (eventData.type === "activity" && eventData.data) {
                  const act = eventData.data;
                  setRealtimeActivities((prev) => {
                    const filtered = prev.filter((p) => p.id !== act.id);
                    return [act, ...filtered].slice(0, 60);
                  });

                  triggerPulseFlash();

                  if (act.type === "lead" || act.type === "message" || act.type === "feedback" || act.type === "handoff") {
                    playChime();
                    if (act.type === "lead" && !String(act.title || "").startsWith("Lead Updated") && !String(act.title || "").startsWith("Lead Removed")) {
                      toast.success(act.title || "Live Lead Alert: Contact captured!");
                    }
                  }

                  scheduleAnalyticsInvalidation();
                }
              } catch {
                // Ignore parse errors on malformed chunks
              }
            }
          }
        }

        if (isMounted && !controller.signal.aborted) {
          scheduleReconnect();
        }
      } catch (err: any) {
        if (err?.name !== "AbortError" && isMounted) {
          scheduleReconnect();
        }
      }
    }

    connectStream();

    const handleVisibilityOrFocus = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      queryClient.invalidateQueries({ queryKey: ["widget-analytics", projectId] });
      setLastRefetchedAt(new Date());
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      isMounted = false;
      activeController?.abort();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (invalidateTimer) clearTimeout(invalidateTimer);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [projectId, isLive, queryClient, playChime, triggerPulseFlash]);

  // Add Lead Mutation
  const addLeadMutation = useMutation({
    mutationFn: async (payload: typeof newLeadForm) => {
      const res = await authFetch(apiUrl(`/api/projects/${projectId}/widget/leads`), {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed to capture lead");
      return res.json();
    },
    onSuccess: () => {
      toast.success("New lead added successfully!");
      setIsAddLeadOpen(false);
      setNewLeadForm({ name: "", email: "", phone: "", company: "", notes: "", status: "NEW", score: "MEDIUM" });
      queryClient.invalidateQueries({ queryKey: ["widget-analytics", projectId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Error adding lead");
    }
  });

  // Update Lead Status / Details Mutation
  const updateLeadMutation = useMutation({
    mutationFn: async ({ leadId, updates }: { leadId: string; updates: any }) => {
      const res = await authFetch(apiUrl(`/api/projects/${projectId}/widget/leads/${leadId}`), {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error("Failed to update lead");
      return res.json();
    },
    onSuccess: () => {
      toast.success("Lead updated successfully.");
      setEditingLead(null);
      queryClient.invalidateQueries({ queryKey: ["widget-analytics", projectId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Error updating lead");
    }
  });

  // Delete Lead Mutation
  const deleteLeadMutation = useMutation({
    mutationFn: async (leadId: string) => {
      const res = await authFetch(apiUrl(`/api/projects/${projectId}/widget/leads/${leadId}`), {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete lead");
      return res.json();
    },
    onSuccess: () => {
      toast.success("Lead removed successfully.");
      queryClient.invalidateQueries({ queryKey: ["widget-analytics", projectId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Error removing lead");
    }
  });

  // Resolve or Reopen Knowledge Gap Mutation
  const resolveGapMutation = useMutation({
    mutationFn: async (arg: string | { gapId: string; isResolved: boolean }) => {
      const gapId = typeof arg === "string" ? arg : arg.gapId;
      const isResolved = typeof arg === "string" ? true : arg.isResolved;
      const res = await authFetch(apiUrl(`/api/projects/${projectId}/widget/unanswered-questions/${gapId}/resolve`), {
        method: "PATCH",
        body: JSON.stringify({ isResolved }),
      });
      if (!res.ok) throw new Error("Failed to update knowledge gap");
      return res.json();
    },
    onSuccess: (updated) => {
      toast.success(updated?.isResolved === false ? "Knowledge gap reopened." : "Knowledge gap marked as resolved!");
      queryClient.invalidateQueries({ queryKey: ["widget-analytics", projectId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Error updating question");
    }
  });

  // Export Analytics JSON
  const handleExportAnalytics = () => {
    if (!analyticsData) return;
    const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
      JSON.stringify(analyticsData, null, 2)
    )}`;
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", jsonString);
    downloadAnchor.setAttribute("download", `analytics-report-${projectId}-${timeframe}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    toast.success("Analytics report exported successfully!");
  };

  // Rule 10: Formula Sanitization for CSV Export
  const sanitizeCsvCell = (val: any): string => {
    if (val === null || val === undefined) return '""';
    let str = String(val);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    return `"${str.replace(/"/g, '""')}"`;
  };

  // Export Leads CSV
  const handleExportLeads = () => {
    const leads = analyticsData?.leads || [];
    if (leads.length === 0) {
      toast.error("No leads available to export.");
      return;
    }
    const headers = ["Name", "Email", "Phone", "Company", "Intent", "Status", "Score", "Score Value", "Captured Date"];
    const csvRows = [
      headers.join(","),
      ...leads.map((l: any) => [
        sanitizeCsvCell(l.name || "Anonymous Lead"),
        sanitizeCsvCell(l.email || ""),
        sanitizeCsvCell(l.phone || ""),
        sanitizeCsvCell(l.company || ""),
        sanitizeCsvCell(l.userIntent || "general"),
        sanitizeCsvCell(l.status || "NEW"),
        sanitizeCsvCell(l.score || "MEDIUM"),
        sanitizeCsvCell(l.scoreValue || 50),
        sanitizeCsvCell(new Date(l.createdAt).toLocaleString())
      ].join(","))
    ];
    const csvString = `data:text/csv;charset=utf-8,${encodeURIComponent(csvRows.join("\n"))}`;
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", csvString);
    downloadAnchor.setAttribute("download", `leads-${projectId}.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    toast.success(`Exported ${leads.length} leads safely to CSV.`);
  };

  const rawTimeSeries = analyticsData?.timeSeries || [];
  const timeSeries = useMemo(() => {
    if (timeframe !== "24h") return rawTimeSeries;
    return rawTimeSeries.map((pt: any) => {
      if (!pt.rawDate) return pt;
      const parsed = new Date(pt.rawDate);
      if (Number.isNaN(parsed.getTime())) return pt;
      const localLabel = `${parsed.getHours().toString().padStart(2, "0")}:00`;
      return { ...pt, date: localLabel };
    });
  }, [rawTimeSeries, timeframe]);

  const topQuestions = analyticsData?.topQuestions || [];
  const faqCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const q of topQuestions) {
      if (q.category) cats.add(q.category);
    }
    return ["ALL", ...Array.from(cats)];
  }, [topQuestions]);

  if (isLoadingAnalytics && !analyticsData) {
    return (
      <div className="flex flex-col items-center justify-center p-16 space-y-4">
        <Loader2 className="animate-spin w-8 h-8 text-primary" />
        <p className="text-sm text-muted-foreground animate-pulse">Loading live chatbot business intelligence...</p>
      </div>
    );
  }

  const baseSummary = analyticsData?.summary || {
    totalConversations: analyticsData?.totalConversations || 0,
    totalMessages: analyticsData?.totalMessages || 0,
    uniqueVisitors: analyticsData?.uniqueVisitors || 0,
    tokenUsage: analyticsData?.tokenUsage || 0,
    promptTokens: 0,
    completionTokens: 0,
    aiCost: analyticsData?.aiCost || "0.0000",
    avgResponseTimeMs: analyticsData?.avgResponseTimeMs || 0,
    p95ResponseTimeMs: analyticsData?.p95ResponseTimeMs || 0,
    capturedLeads: analyticsData?.leads?.length || 0,
    leadsInWindow: analyticsData?.leads?.length || 0,
    highIntentLeads: 0,
    conversionRate: "0.0",
    avgMessagesPerConv: "0.0",
    activeToday: 0,
    activeNow: 0,
    satisfactionRate: 100,
    resolutionRate: 100,
    pipeline: { NEW: 0, CONTACTED: 0, QUALIFIED: 0, CONVERTED: 0, LOST: 0 },
    intents: { pricing: 0, demo: 0, sales: 0, support: 0, general: 0 }
  };

  // Instant live counter merge for all-time / immediate feedback before refetch completes
  const summary = {
    ...baseSummary,
    totalConversations:
      timeframe === "all" && typeof liveCounters?.totalSessions === "number"
        ? Math.max(baseSummary.totalConversations, liveCounters.totalSessions)
        : baseSummary.totalConversations,
    totalMessages:
      timeframe === "all" && typeof liveCounters?.totalMsgs === "number"
        ? Math.max(baseSummary.totalMessages, liveCounters.totalMsgs)
        : baseSummary.totalMessages,
    capturedLeads:
      typeof liveCounters?.totalLeads === "number"
        ? Math.max(baseSummary.capturedLeads, liveCounters.totalLeads)
        : baseSummary.capturedLeads,
  };

  const comparison = analyticsData?.comparison || null;
  const channelBreakdown = analyticsData?.channelBreakdown || {
    website: { messages: summary.totalMessages, conversations: summary.totalConversations, percentage: summary.totalMessages > 0 ? 100 : 0 },
    whatsapp: { messages: 0, conversations: 0, percentage: 0 },
  };
  const modelBreakdown = analyticsData?.modelBreakdown || [];
  const unansweredQuestions = analyticsData?.unansweredQuestions || [];
  const openGapsCount =
    typeof liveCounters?.unresolvedGaps === "number"
      ? liveCounters.unresolvedGaps
      : unansweredQuestions.filter((q: any) => !q.isResolved).length;

  const csat = analyticsData?.csat || {
    score: summary.satisfactionRate ?? 100,
    hasFeedback: false,
    totalLikes: 0,
    totalDislikes: 0,
    totalFeedback: 0
  };
  const pipeline = analyticsData?.pipeline || summary.pipeline || { NEW: 0, CONTACTED: 0, QUALIFIED: 0, CONVERTED: 0, LOST: 0 };
  const intentDistribution = analyticsData?.intentDistribution || summary.intents || { pricing: 0, demo: 0, sales: 0, support: 0, general: 0 };
  const peakHours = analyticsData?.peakHours || [];
  const peakHourEntry = peakHours.reduce(
    (best: any, cur: any) => (!best || (cur.messages || 0) > (best.messages || 0) ? cur : best),
    null
  );

  const conversionFunnel = analyticsData?.conversionFunnel || [
    { stage: "Website Visitors", count: summary.uniqueVisitors, dropoff: "100%" },
    { stage: "Started Chats", count: summary.totalConversations, dropoff: summary.uniqueVisitors > 0 ? `${Math.round((summary.totalConversations / Math.max(1, summary.uniqueVisitors)) * 100)}%` : "0%" },
    { stage: "Engaged Conversations", count: summary.totalConversations, dropoff: summary.totalConversations > 0 ? "100%" : "0%" },
    { stage: "Captured Leads", count: summary.leadsInWindow ?? summary.capturedLeads, dropoff: `${summary.conversionRate}%` },
    { stage: "High-Intent Deals", count: summary.highIntentLeads, dropoff: summary.capturedLeads > 0 ? `${Math.round((summary.highIntentLeads / Math.max(1, summary.capturedLeads)) * 100)}%` : "0%" },
    { stage: "Converted Customers", count: pipeline.CONVERTED || 0, dropoff: "—" }
  ];
  const funnelMax = Math.max(1, ...conversionFunnel.map((s: any) => Number(s.count || 0)));

  // Combined Deduplicated Real-time Live Activities
  const combinedActivities = [
    ...realtimeActivities,
    ...(analyticsData?.recentActivity || []).filter(
      (a: any) => !realtimeActivities.some((ra) => ra.id === a.id)
    )
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  // Filtered Leads
  const leadsList = (analyticsData?.leads || []).filter((lead: any) => {
    if (statusFilter !== "ALL" && (lead.status || "NEW") !== statusFilter) return false;
    if (scoreFilter !== "ALL" && (lead.score || "MEDIUM") !== scoreFilter) return false;
    if (!leadSearch.trim()) return true;
    const q = leadSearch.toLowerCase();
    return (
      (lead.name && lead.name.toLowerCase().includes(q)) ||
      (lead.email && lead.email.toLowerCase().includes(q)) ||
      (lead.phone && lead.phone.toLowerCase().includes(q)) ||
      (lead.company && lead.company.toLowerCase().includes(q)) ||
      (lead.notes && lead.notes.toLowerCase().includes(q))
    );
  });

  // Filtered FAQs
  const filteredFaqs = topQuestions.filter((q: any) => {
    if (faqCategoryFilter !== "ALL" && (q.category || "General").toLowerCase() !== faqCategoryFilter.toLowerCase()) return false;
    if (!faqSearch.trim()) return true;
    return q.questionText.toLowerCase().includes(faqSearch.toLowerCase());
  });

  // Filtered Gaps
  const filteredGaps = unansweredQuestions.filter((g: any) => {
    if (gapFilter === "UNRESOLVED" && g.isResolved) return false;
    if (gapFilter === "RESOLVED" && !g.isResolved) return false;
    return true;
  });

  // Filtered Feedback
  const filteredFeedback = (analyticsData?.feedback || []).filter((fb: any) => {
    if (feedbackFilter === "LIKE" && fb.category !== "AI_RESPONSE_LIKE") return false;
    if (feedbackFilter === "DISLIKE" && fb.category !== "AI_RESPONSE_DISLIKE") return false;
    if (feedbackFilter === "SUGGESTION" && fb.category !== "SUGGESTION") return false;
    return true;
  });

  // Filtered Activities
  const filteredActivities = combinedActivities.filter((act: any) => {
    if (activityFilter === "ALL") return true;
    return act.type === activityFilter;
  });

  const activeNowDisplay = liveActiveNow ?? summary.activeNow ?? 0;
  const latestLiveEvent = combinedActivities[0] || null;
  const totalPipelineLeads = Math.max(
    1,
    (Object.values(pipeline) as any[]).reduce<number>((acc, v) => acc + Number(v || 0), 0)
  );
  const totalIntentsCount = Math.max(
    1,
    (Object.values(intentDistribution) as any[]).reduce<number>((acc, v) => acc + Number(v || 0), 0)
  );

  const latencyHealth =
    summary.avgResponseTimeMs <= 0
      ? { label: "Awaiting traffic", color: "text-muted-foreground" }
      : summary.avgResponseTimeMs < 1200
      ? { label: "Fast & Healthy", color: "text-emerald-600 dark:text-emerald-400" }
      : summary.avgResponseTimeMs < 2500
      ? { label: "Moderate Latency", color: "text-amber-600 dark:text-amber-400" }
      : { label: "Elevated Latency", color: "text-rose-600 dark:text-rose-400" };

  return (
    <div className="space-y-6 mt-6">
      {/* Top Navigation Bar: Back to Overview */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (onSelectTab) {
                onSelectTab("overview", undefined, { pushHistory: true });
              } else {
                const overviewTab = (document.querySelector('[data-value="overview"]') as HTMLElement) || (document.querySelector('[value="overview"]') as HTMLElement);
                if (overviewTab) overviewTab.click();
              }
            }}
            data-testid="analytics-back-to-overview-btn"
            aria-label="Back to Overview Dashboard"
            className="text-xs font-semibold gap-1.5 text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Overview
          </Button>
          <span className="text-muted-foreground text-xs">/</span>
          <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <BarChart2 className="w-3.5 h-3.5 text-primary" />
            Detailed Analytics & Intelligence
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] w-fit text-muted-foreground font-mono">
            Project: {projectId}
          </Badge>
          <Badge
            variant="outline"
            className={`text-[10px] font-mono transition-all duration-300 ${
              livePulseFlash ? "bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border-emerald-500 scale-105" : "text-muted-foreground"
            }`}
          >
            {isFetchingAnalytics
              ? "Syncing live..."
              : secondsSinceSync <= 1
              ? "Synced just now"
              : `Synced ${secondsSinceSync}s ago`}
          </Badge>
        </div>
      </div>

      {/* Header Controls Bar with Live Instant Status */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card border border-border p-4 rounded-xl shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-primary/10 text-primary">
            <BarChart2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight">Chatbot Business Intelligence</h2>
              <Badge
                variant={isLive && streamStatus === "connected" ? "default" : "outline"}
                className={`text-xs px-2.5 py-0.5 flex items-center gap-1.5 transition-all ${
                  isLive && streamStatus === "connected"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                    : streamStatus === "connecting" || streamStatus === "reconnecting"
                    ? "bg-amber-500/15 text-amber-600 border-amber-500/30"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isLive && streamStatus === "connected"
                      ? "bg-emerald-500 animate-pulse"
                      : streamStatus === "connecting" || streamStatus === "reconnecting"
                      ? "bg-amber-500 animate-ping"
                      : "bg-muted-foreground"
                  }`}
                />
                {isLive && streamStatus === "connected"
                  ? "LIVE INSTANT SYNC ACTIVE"
                  : streamStatus === "reconnecting"
                  ? "RECONNECTING STREAM..."
                  : streamStatus === "connecting"
                  ? "CONNECTING STREAM..."
                  : "STREAM PAUSED"}
              </Badge>

              {activeNowDisplay > 0 && (
                <Badge className="bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 text-[11px] gap-1 px-2 py-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping" />
                  {activeNowDisplay} ACTIVE NOW
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Zero-latency real-time telemetry across Web Widget & WhatsApp • Updated {lastRefetchedAt.toLocaleTimeString()}
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Timeframe Selector */}
          <div className="bg-muted p-1 rounded-lg flex items-center gap-1 text-xs">
            {(["24h", "7d", "30d", "90d", "all"] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`px-2.5 py-1 rounded-md font-medium capitalize transition-all ${
                  timeframe === tf
                    ? "bg-card text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tf === "24h" ? "24 Hours" : tf === "7d" ? "7 Days" : tf === "30d" ? "30 Days" : tf === "90d" ? "90 Days" : "All Time"}
              </button>
            ))}
          </div>

          {/* Sound Alert Toggle */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSoundEnabled(!soundEnabled);
              if (!soundEnabled) {
                toast.success("Live audio alerts enabled for new leads & queries");
              }
            }}
            title={soundEnabled ? "Disable Sound Alerts" : "Enable Sound Alerts for Live Events"}
            className="h-8 px-2.5 text-xs gap-1.5"
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-500" /> : <VolumeX className="w-3.5 h-3.5 text-muted-foreground" />}
            <span className="hidden sm:inline">{soundEnabled ? "Sound On" : "Sound Off"}</span>
          </Button>

          {/* Live Switch */}
          <div className="flex items-center gap-2 px-3 py-1.5 border border-border rounded-lg bg-card text-xs">
            <Radio className={`w-3.5 h-3.5 ${isLive ? "text-emerald-500 animate-pulse" : "text-muted-foreground"}`} />
            <span className="font-medium text-foreground">Live Sync</span>
            <Switch
              checked={isLive}
              onCheckedChange={(checked) => {
                setIsLive(checked);
                if (checked) refetchAnalytics();
              }}
            />
          </div>

          {/* Refresh Button */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              refetchAnalytics();
              toast.info("Instant metrics sync triggered");
            }}
            disabled={isFetchingAnalytics}
            className="gap-1.5 text-xs h-8"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetchingAnalytics ? "animate-spin text-primary" : ""}`} />
            Refresh
          </Button>

          {/* Export Report */}
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportAnalytics}
            className="gap-1.5 text-xs h-8"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </Button>
        </div>
      </div>

      {/* Live Event Ticker Strip */}
      {isLive && latestLiveEvent && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 rounded-xl border text-xs transition-all duration-300 ${
            livePulseFlash
              ? "bg-emerald-500/10 border-emerald-500/40 shadow-xs"
              : "bg-muted/30 border-border/80"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
              Latest Live Event
            </span>
            <span className="font-semibold text-foreground truncate">{latestLiveEvent.title}</span>
            <span className="text-muted-foreground truncate hidden md:inline">— {latestLiveEvent.detail}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] text-muted-foreground font-mono">
              {new Date(latestLiveEvent.timestamp).toLocaleTimeString()}
            </span>
            <button
              type="button"
              onClick={() => setActiveInnerTab("live-feed")}
              className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
            >
              Open Live Stream →
            </button>
          </div>
        </div>
      )}

      {/* Upgraded KPI Cards Grid (8 Scorecards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3">
        {/* 1. Conversations Card */}
        <Card className={`bg-card border-border hover:border-primary/40 transition-all shadow-2xs ${livePulseFlash ? "ring-1 ring-emerald-500/30" : ""}`}>
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Conversations</span>
              <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-500">
                <MessageSquare className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xl font-bold text-foreground">{summary.totalConversations.toLocaleString()}</span>
                <DeltaBadge delta={comparison?.conversationsDeltaPct} />
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-1 truncate">
                <TrendingUp className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                <span>Today: {summary.activeToday}</span>
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 2. Total Messages Card */}
        <Card className={`bg-card border-border hover:border-primary/40 transition-all shadow-2xs ${livePulseFlash ? "ring-1 ring-emerald-500/30" : ""}`}>
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Total Messages</span>
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-500">
                <MessageCircle className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xl font-bold text-foreground">{summary.totalMessages.toLocaleString()}</span>
                <DeltaBadge delta={comparison?.messagesDeltaPct} />
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                Avg {summary.avgMessagesPerConv} / conv
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 3. Unique Visitors Card */}
        <Card className={`bg-card border-border hover:border-primary/40 transition-all shadow-2xs ${livePulseFlash ? "ring-1 ring-emerald-500/30" : ""}`}>
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Unique Visitors</span>
              <div className="p-1.5 rounded-lg bg-violet-500/10 text-violet-500">
                <Users className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xl font-bold text-foreground">{summary.uniqueVisitors.toLocaleString()}</span>
                <DeltaBadge delta={comparison?.visitorsDeltaPct} />
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                Conv: <span className="font-semibold text-emerald-600 dark:text-emerald-400">{summary.conversionRate}%</span>
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 4. Captured Leads Card */}
        <Card className={`bg-card border-border hover:border-primary/40 transition-all shadow-2xs ${livePulseFlash ? "ring-1 ring-emerald-500/30" : ""}`}>
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Captured Leads</span>
              <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-500">
                <UserCheck className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xl font-bold text-foreground">{summary.capturedLeads.toLocaleString()}</span>
                <DeltaBadge delta={comparison?.leadsDeltaPct} />
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                High-Intent: <span className="font-semibold text-emerald-600 dark:text-emerald-400">{summary.highIntentLeads}</span>
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 5. Resolution Rate Card */}
        <Card className="bg-card border-border hover:border-primary/40 transition-all shadow-2xs">
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Resolution Rate</span>
              <div className="p-1.5 rounded-lg bg-teal-500/10 text-teal-500">
                <CheckCheck className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="text-xl font-bold text-foreground">{summary.resolutionRate ?? 100}%</div>
              <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5 truncate font-medium">
                {openGapsCount} open gap{openGapsCount === 1 ? "" : "s"}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 6. CSAT Satisfaction Card */}
        <Card className="bg-card border-border hover:border-primary/40 transition-all shadow-2xs">
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Visitor CSAT</span>
              <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-500">
                <ThumbsUp className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="text-xl font-bold text-foreground">
                {csat.hasFeedback ? `${csat.score}%` : "—"}
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                {csat.hasFeedback ? `${csat.totalLikes} 👍 / ${csat.totalDislikes} 👎` : "No ratings yet"}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 7. Est. AI Cost Card */}
        <Card className="bg-card border-border hover:border-primary/40 transition-all shadow-2xs">
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Est. AI Cost</span>
              <div className="p-1.5 rounded-lg bg-pink-500/10 text-pink-500">
                <DollarSign className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="text-xl font-bold text-foreground">${summary.aiCost}</div>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                {Number(summary.tokenUsage || 0).toLocaleString()} tokens
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 8. Avg Latency Card */}
        <Card className="bg-card border-border hover:border-primary/40 transition-all shadow-2xs">
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[11px] font-medium">Response Latency</span>
              <div className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-500">
                <Activity className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <div className="text-xl font-bold text-foreground">
                {summary.avgResponseTimeMs > 0 ? `${summary.avgResponseTimeMs} ms` : "—"}
              </div>
              <p className={`text-[10px] font-medium mt-0.5 flex items-center gap-1 truncate ${latencyHealth.color}`}>
                <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                <span>{latencyHealth.label}</span>
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Dashboard Tabs */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" />
                Chatbot Intelligence & Lead Dashboard
              </CardTitle>
              <CardDescription>
                Full operational intelligence: CRM leads, real-time activity stream, conversion funnels, FAQs, and knowledge gaps.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-xs bg-muted/50">
                {timeframe.toUpperCase()} Window
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs value={activeInnerTab} onValueChange={setActiveInnerTab} className="w-full">
            <TabsList className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 w-full bg-muted p-1 rounded-xl mb-6">
              <TabsTrigger value="overview" className="gap-1.5 text-xs">
                <BarChart2 className="w-3.5 h-3.5" />
                Overview & Charts
              </TabsTrigger>
              <TabsTrigger value="faq" className="gap-1.5 text-xs">
                <HelpCircle className="w-3.5 h-3.5" />
                Top Questions ({topQuestions.length})
              </TabsTrigger>
              <TabsTrigger value="gaps" className="gap-1.5 text-xs">
                <AlertTriangle className="w-3.5 h-3.5" />
                Unanswered ({unansweredQuestions.length})
              </TabsTrigger>
              <TabsTrigger value="leads" className="gap-1.5 text-xs">
                <UserCheck className="w-3.5 h-3.5" />
                Leads ({summary.capturedLeads})
              </TabsTrigger>
              <TabsTrigger value="feedback" className="gap-1.5 text-xs">
                <MessageSquare className="w-3.5 h-3.5" />
                Feedback ({analyticsData?.feedback?.length || 0})
              </TabsTrigger>
              <TabsTrigger value="live-feed" className="gap-1.5 text-xs">
                <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                Live Stream
              </TabsTrigger>
              <TabsTrigger value="engagement" className="gap-1.5 text-xs">
                <PieChart className="w-3.5 h-3.5" />
                Engagement & Traffic
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: OVERVIEW */}
            <TabsContent value="overview" className="space-y-6">
              {/* Full Conversion Funnel Visualization */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="pb-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <Target className="w-4 h-4 text-emerald-500" />
                        Full Conversion Funnel (Visitor to Closed Deal)
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Tracks visitor progression from landing to conversation engagement and CRM conversion.
                      </CardDescription>
                    </div>
                    <Badge variant="outline" className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold w-fit">
                      Conversion Rate: {summary.conversionRate}%
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-2">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {conversionFunnel.map((step: any, idx: number) => {
                      const pctWidth = Math.max(4, Math.min(100, Math.round((Number(step.count || 0) / funnelMax) * 100)));
                      return (
                        <div key={step.stage} className="p-3 rounded-xl border border-border bg-muted/20 relative group hover:border-primary/40 transition-all space-y-2">
                          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                            <span className="font-semibold uppercase tracking-wider">Step {idx + 1}</span>
                            <span className="font-bold text-foreground">{step.dropoff}</span>
                          </div>
                          <div className="text-xl font-bold text-foreground">{Number(step.count || 0).toLocaleString()}</div>
                          <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-500/80 rounded-full transition-all duration-500"
                              style={{ width: `${Number(step.count || 0) > 0 ? pctWidth : 0}%` }}
                            />
                          </div>
                          <div className="text-[11px] text-muted-foreground font-medium truncate" title={step.stage}>
                            {step.stage}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* Lead Pipeline Velocity Summary */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-primary" />
                      CRM Lead Pipeline Distribution
                    </CardTitle>
                    <button
                      type="button"
                      onClick={() => setActiveInnerTab("leads")}
                      className="text-xs text-primary hover:underline font-semibold cursor-pointer"
                    >
                      Manage Leads →
                    </button>
                  </div>
                </CardHeader>
                <CardContent className="pt-2">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {(["NEW", "CONTACTED", "QUALIFIED", "CONVERTED", "LOST"] as const).map((stage) => {
                      const count = Number((pipeline as any)[stage] || 0);
                      const pct = Math.round((count / totalPipelineLeads) * 100);
                      const barClass =
                        stage === "CONVERTED"
                          ? "bg-emerald-500"
                          : stage === "QUALIFIED"
                          ? "bg-blue-500"
                          : stage === "CONTACTED"
                          ? "bg-violet-500"
                          : stage === "NEW"
                          ? "bg-amber-500"
                          : "bg-rose-500";
                      return (
                        <div key={stage} className="p-3 rounded-xl border border-border bg-muted/20 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="font-semibold text-muted-foreground">{stage}</span>
                            <span className="font-mono text-foreground">{count > 0 ? `${pct}%` : "0%"}</span>
                          </div>
                          <div className="text-lg font-bold text-foreground">{count}</div>
                          <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div className={`h-full rounded-full transition-all duration-500 ${barClass}`} style={{ width: `${count > 0 ? Math.max(6, pct) : 0}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* Main Charts Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Conversations Trend Chart */}
                <Card className="bg-card border-border shadow-xs">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-primary" />
                        Conversation & Message Trends
                      </span>
                      <Badge variant="outline" className="text-[10px]">{timeframe.toUpperCase()}</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="h-[260px] w-full">
                      {timeSeries.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={timeSeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                            <defs>
                              <linearGradient id="colorConv" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.4} />
                                <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.0} />
                              </linearGradient>
                              <linearGradient id="colorMsgs" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#10B981" stopOpacity={0.4} />
                                <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                            <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                            <Tooltip
                              contentStyle={{ backgroundColor: "rgba(15, 23, 42, 0.92)", borderColor: "#334155", borderRadius: "8px", color: "#fff", fontSize: "12px" }}
                            />
                            <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
                            <Area type="monotone" dataKey="conversations" name="Conversations" stroke="#8B5CF6" strokeWidth={2} fillOpacity={1} fill="url(#colorConv)" />
                            <Area type="monotone" dataKey="messages" name="Messages" stroke="#10B981" strokeWidth={2} fillOpacity={1} fill="url(#colorMsgs)" />
                          </AreaChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No conversation data recorded yet</div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Token Usage Chart */}
                <Card className="bg-card border-border shadow-xs">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Zap className="w-4 h-4 text-amber-500" />
                        Token Usage & AI Cost Breakdown
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        ${summary.aiCost} Est.
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="h-[260px] w-full">
                      {timeSeries.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={timeSeries} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                            <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} />
                            <Tooltip
                              formatter={(value: any, name: any, item: any) => {
                                if (name === "Token Usage") {
                                  const cost = item?.payload?.aiCost ?? 0;
                                  return [`${Number(value).toLocaleString()} tokens ($${Number(cost).toFixed(4)})`, name];
                                }
                                return [`$${Number(value).toFixed(4)}`, name];
                              }}
                              contentStyle={{ backgroundColor: "rgba(15, 23, 42, 0.92)", borderColor: "#334155", borderRadius: "8px", color: "#fff", fontSize: "12px" }}
                            />
                            <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
                            <Bar dataKey="tokenUsage" name="Token Usage" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No token usage logged yet</div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Latency Trend */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <Activity className="w-4 h-4 text-cyan-500" />
                      Response Latency Trend (ms)
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      {summary.p95ResponseTimeMs > 0 && (
                        <Badge variant="outline" className="text-[10px] font-mono">
                          P95: {summary.p95ResponseTimeMs} ms
                        </Badge>
                      )}
                      <Badge variant="outline" className={`text-[10px] ${latencyHealth.color}`}>
                        {latencyHealth.label}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-4">
                  <div className="h-[200px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={timeSeries} margin={{ top: 10, right: 20, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} domain={[0, "auto"]} />
                        <Tooltip
                          formatter={(value: any) => [`${value} ms`, "Avg Response Time"]}
                          contentStyle={{ backgroundColor: "rgba(15, 23, 42, 0.92)", borderColor: "#334155", borderRadius: "8px", color: "#fff", fontSize: "12px" }}
                        />
                        <Line type="monotone" dataKey="responseTimeMs" name="Avg Response Time (ms)" stroke="#06B6D4" strokeWidth={2.5} dot={{ r: 3 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 2: TOP QUESTIONS (FAQs) */}
            <TabsContent value="faq" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Frequently Asked Questions</h3>
                  <p className="text-xs text-muted-foreground">User queries normalized and clustered by frequency.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={faqCategoryFilter} onValueChange={setFaqCategoryFilter}>
                    <SelectTrigger className="w-[150px] h-8 text-xs">
                      <SelectValue placeholder="Category" />
                    </SelectTrigger>
                    <SelectContent>
                      {faqCategories.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat === "ALL" ? "All Categories" : cat}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="relative w-48 sm:w-64">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Search FAQ..."
                      value={faqSearch}
                      onChange={(e) => setFaqSearch(e.target.value)}
                      className="pl-8 h-8 text-xs"
                    />
                  </div>
                  <Badge variant="outline" className="text-xs">{filteredFaqs.length} FAQs</Badge>
                </div>
              </div>

              {filteredFaqs.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredFaqs.map((fq: any) => (
                    <Card key={fq.id} className="bg-card border-border hover:border-primary/40 transition-all p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-foreground">{fq.questionText}</span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Badge variant="secondary" className="text-[10px] px-2 py-0">
                              {fq.category || "General"}
                            </Badge>
                            <span>Asked {fq.count} time{fq.count === 1 ? "" : "s"}</span>
                            {fq.lastAskedAt && (
                              <span>• {new Date(fq.lastAskedAt).toLocaleDateString()}</span>
                            )}
                          </div>
                        </div>
                        <div className="text-sm font-bold text-primary bg-primary/10 px-2.5 py-1 rounded-lg shrink-0">
                          #{fq.count}
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="p-12 text-center bg-card border border-border rounded-xl">
                  <HelpCircle className="w-8 h-8 text-muted-foreground/40 mx-auto mb-3" />
                  <p className="text-sm font-medium">No frequent questions recorded yet.</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    When visitors ask questions in your widget, normalized FAQs will be aggregated here automatically.
                  </p>
                </div>
              )}
            </TabsContent>

            {/* TAB 3: UNANSWERED QUESTIONS (KNOWLEDGE GAPS) */}
            <TabsContent value="gaps" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Unanswered Questions & Knowledge Gaps</h3>
                  <p className="text-xs text-muted-foreground">Queries where chatbot confidence was low or context was missing.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="bg-muted p-1 rounded-lg flex items-center text-xs">
                    {(["ALL", "UNRESOLVED", "RESOLVED"] as const).map((mode) => (
                      <button
                        key={mode}
                        onClick={() => setGapFilter(mode)}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                          gapFilter === mode ? "bg-card text-foreground font-semibold shadow-xs" : "text-muted-foreground"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <Badge variant="outline" className="text-xs">{filteredGaps.length} Gaps</Badge>
                </div>
              </div>

              {filteredGaps.length > 0 ? (
                <div className="space-y-3">
                  {filteredGaps.map((gap: any) => (
                    <Card key={gap.id} className={`bg-card border p-4 transition-all ${
                      gap.isResolved ? "border-emerald-500/30 bg-emerald-500/5" : "border-border hover:border-amber-500/40"
                    }`}>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="space-y-1 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-foreground">{gap.questionText}</span>
                            <Badge variant={gap.isResolved ? "default" : "destructive"} className="text-[10px]">
                              {gap.isResolved ? "RESOLVED" : "UNRESOLVED"}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                            <span>Asked {gap.askedCount} time{gap.askedCount === 1 ? "" : "s"}</span>
                            <span>•</span>
                            <span>Reason: {gap.reason || "Low Retrieval Confidence"}</span>
                            {gap.sourceUrl && (
                              <>
                                <span>•</span>
                                <span className="truncate max-w-[200px]">Source: {gap.sourceUrl}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              navigator.clipboard?.writeText(gap.questionText || "");
                              toast.success("Question copied to clipboard");
                            }}
                            className="gap-1 text-xs"
                            title="Copy question"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copy
                          </Button>

                          {!gap.isResolved ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => resolveGapMutation.mutate({ gapId: gap.id, isResolved: true })}
                              disabled={resolveGapMutation.isPending}
                              className="gap-1.5 text-xs border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Mark Resolved
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => resolveGapMutation.mutate({ gapId: gap.id, isResolved: false })}
                              disabled={resolveGapMutation.isPending}
                              className="gap-1.5 text-xs"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Reopen
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="p-12 text-center bg-card border border-border rounded-xl">
                  <AlertTriangle className="w-8 h-8 text-muted-foreground/40 mx-auto mb-3" />
                  <p className="text-sm font-medium">No knowledge gaps detected matching filter!</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Questions that your AI assistant cannot confidently answer will be surfaced here for easy review.
                  </p>
                </div>
              )}
            </TabsContent>

            {/* TAB 4: CAPTURED LEADS (CRM) */}
            <TabsContent value="leads" className="space-y-4">
              {/* Pipeline Stage Quick Filters */}
              <div className="flex flex-wrap items-center gap-2 pb-2">
                {(["ALL", "NEW", "CONTACTED", "QUALIFIED", "CONVERTED", "LOST"] as const).map((st) => {
                  const count = st === "ALL" ? (analyticsData?.leads || []).length : (pipeline as any)[st] || 0;
                  return (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                        statusFilter === st
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "bg-muted hover:bg-muted/80 text-muted-foreground"
                      }`}
                    >
                      <span>{st}</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-background/20 font-mono">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search & Actions Bar */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Search name, email, company..."
                      value={leadSearch}
                      onChange={(e) => setLeadSearch(e.target.value)}
                      className="pl-9 text-xs"
                    />
                  </div>

                  <Select value={scoreFilter} onValueChange={setScoreFilter}>
                    <SelectTrigger className="w-[120px] text-xs">
                      <SelectValue placeholder="Intent Score" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Scores</SelectItem>
                      <SelectItem value="HIGH">High Intent</SelectItem>
                      <SelectItem value="MEDIUM">Medium</SelectItem>
                      <SelectItem value="LOW">Low</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportLeads}
                    className="gap-1.5 text-xs"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                    Export CSV
                  </Button>

                  <Dialog open={isAddLeadOpen} onOpenChange={setIsAddLeadOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm" className="gap-1.5 text-xs">
                        <Plus className="w-3.5 h-3.5" />
                        Add Lead
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-md">
                      <DialogHeader>
                        <DialogTitle>Manual Lead Entry</DialogTitle>
                        <DialogDescription>
                          Add a new contact lead for your project.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-3 py-2 text-xs">
                        <div className="space-y-1">
                          <label className="font-medium">Full Name</label>
                          <Input
                            placeholder="Jane Smith"
                            value={newLeadForm.name}
                            onChange={(e) => setNewLeadForm({ ...newLeadForm, name: e.target.value })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="font-medium">Email Address</label>
                            <Input
                              placeholder="jane@company.com"
                              type="email"
                              value={newLeadForm.email}
                              onChange={(e) => setNewLeadForm({ ...newLeadForm, email: e.target.value })}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="font-medium">Phone Number</label>
                            <Input
                              placeholder="+1 (555) 000-0000"
                              value={newLeadForm.phone}
                              onChange={(e) => setNewLeadForm({ ...newLeadForm, phone: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="font-medium">Company Name</label>
                          <Input
                            placeholder="Acme Corp"
                            value={newLeadForm.company}
                            onChange={(e) => setNewLeadForm({ ...newLeadForm, company: e.target.value })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="font-medium">Status</label>
                            <Select
                              value={newLeadForm.status}
                              onValueChange={(val) => setNewLeadForm({ ...newLeadForm, status: val })}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="NEW">NEW</SelectItem>
                                <SelectItem value="CONTACTED">CONTACTED</SelectItem>
                                <SelectItem value="QUALIFIED">QUALIFIED</SelectItem>
                                <SelectItem value="CONVERTED">CONVERTED</SelectItem>
                                <SelectItem value="LOST">LOST</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <label className="font-medium">Score</label>
                            <Select
                              value={newLeadForm.score}
                              onValueChange={(val) => setNewLeadForm({ ...newLeadForm, score: val })}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="LOW">LOW</SelectItem>
                                <SelectItem value="MEDIUM">MEDIUM</SelectItem>
                                <SelectItem value="HIGH">HIGH</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="font-medium">Notes</label>
                          <Input
                            placeholder="Interested in enterprise custom setup"
                            value={newLeadForm.notes}
                            onChange={(e) => setNewLeadForm({ ...newLeadForm, notes: e.target.value })}
                          />
                        </div>
                      </div>
                      <DialogFooter>
                        <Button
                          disabled={addLeadMutation.isPending || (!newLeadForm.name && !newLeadForm.email)}
                          onClick={() => addLeadMutation.mutate(newLeadForm)}
                          className="w-full"
                        >
                          {addLeadMutation.isPending && <Loader2 className="animate-spin w-4 h-4 mr-2" />}
                          Save Lead
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>

              {/* Leads Table */}
              <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs">
                <div className="bg-muted/80 p-3.5 border-b border-border grid grid-cols-12 font-medium text-xs text-muted-foreground">
                  <div className="col-span-3">Contact / Company</div>
                  <div className="col-span-3">Email & Phone</div>
                  <div className="col-span-2">Status</div>
                  <div className="col-span-2">Intent & Score</div>
                  <div className="col-span-2 text-right">Actions</div>
                </div>

                {leadsList.length > 0 ? (
                  <div className="divide-y divide-border">
                    {leadsList.map((lead: any) => (
                      <div key={lead.id} className="p-3.5 grid grid-cols-12 text-xs items-center hover:bg-muted/40 transition-colors">
                        <div className="col-span-3 font-medium text-foreground truncate pr-2 flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                            {(lead.name || "L")[0].toUpperCase()}
                          </div>
                          <div className="truncate">
                            <p className="font-semibold truncate text-foreground">{lead.name || "Anonymous Lead"}</p>
                            {lead.company && <p className="text-[10px] text-muted-foreground truncate">{lead.company}</p>}
                          </div>
                        </div>

                        <div className="col-span-3 text-muted-foreground truncate pr-2">
                          {lead.email ? (
                            <a href={`mailto:${lead.email}`} className="truncate text-foreground font-medium hover:text-primary block">
                              {lead.email}
                            </a>
                          ) : (
                            <p className="truncate text-foreground font-medium">—</p>
                          )}
                          <p className="text-[10px] text-muted-foreground truncate">{lead.phone || "—"}</p>
                        </div>

                        <div className="col-span-2 pr-2">
                          <Select
                            value={lead.status || "NEW"}
                            onValueChange={(newStatus) => updateLeadMutation.mutate({ leadId: lead.id, updates: { status: newStatus } })}
                          >
                            <SelectTrigger className="h-7 text-[11px] px-2">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="NEW">NEW</SelectItem>
                              <SelectItem value="CONTACTED">CONTACTED</SelectItem>
                              <SelectItem value="QUALIFIED">QUALIFIED</SelectItem>
                              <SelectItem value="CONVERTED">CONVERTED</SelectItem>
                              <SelectItem value="LOST">LOST</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="col-span-2 pr-2">
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={`text-[10px] px-2 py-0 font-semibold ${
                                lead.score === "HIGH"
                                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                  : lead.score === "MEDIUM"
                                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {lead.score || "MEDIUM"}
                            </Badge>
                            <span className="text-[10px] text-muted-foreground capitalize truncate">
                              {lead.userIntent || "general"}
                            </span>
                          </div>
                        </div>

                        <div className="col-span-2 text-right flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => setEditingLead(lead)}
                            title="Edit Lead Notes"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-red-500"
                            onClick={() => deleteLeadMutation.mutate(lead.id)}
                            title="Delete Lead"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-12 text-center bg-card">
                    <UserCheck className="w-8 h-8 text-muted-foreground/40 mx-auto mb-3" />
                    <p className="text-sm font-medium">No leads captured matching filter.</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Leads captured during chatbot interactions will automatically populate here in real time.
                    </p>
                  </div>
                )}
              </div>

              {/* Rich Lead Qualification & Follow-up Modal */}
              {editingLead && (
                <Dialog open={!!editingLead} onOpenChange={() => setEditingLead(null)}>
                  <DialogContent className="sm:max-w-xl">
                    <DialogHeader>
                      <div className="flex items-center justify-between gap-3 pr-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-base shrink-0">
                            {(editingLead.name || "L")[0].toUpperCase()}
                          </div>
                          <div>
                            <DialogTitle className="text-base font-bold flex items-center gap-2">
                              {editingLead.name || "Anonymous Lead"}
                              <Badge
                                variant="outline"
                                className={`text-[10px] px-2 py-0.5 font-semibold ${
                                  editingLead.score === "HIGH"
                                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                    : editingLead.score === "MEDIUM"
                                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                                    : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {editingLead.score || "MEDIUM"} INTENT
                              </Badge>
                            </DialogTitle>
                            <DialogDescription className="text-xs mt-0.5">
                              Captured via AI Chatbot • {new Date(editingLead.createdAt || Date.now()).toLocaleString()}
                            </DialogDescription>
                          </div>
                        </div>
                      </div>
                    </DialogHeader>

                    <div className="space-y-4 py-3 text-xs">
                      {/* Contact Info Card */}
                      <div className="grid grid-cols-2 gap-3 bg-muted/40 p-3.5 rounded-xl border border-border">
                        <div>
                          <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1">Email</p>
                          {editingLead.email ? (
                            <a href={`mailto:${editingLead.email}`} className="font-medium text-primary hover:underline truncate block">
                              {editingLead.email}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">Not provided</span>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1">Phone</p>
                          {editingLead.phone ? (
                            <a href={`tel:${editingLead.phone}`} className="font-medium text-primary hover:underline truncate block">
                              {editingLead.phone}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">Not provided</span>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1">Company</p>
                          <Input
                            className="h-7 text-xs bg-background"
                            placeholder="Add company..."
                            value={editingLead.company || ""}
                            onChange={(e) => setEditingLead({ ...editingLead, company: e.target.value })}
                          />
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1">Intent Category</p>
                          <span className="font-semibold text-foreground capitalize bg-background px-2 py-1 rounded border border-border inline-block">
                            {editingLead.userIntent || "General Inquiry"}
                          </span>
                        </div>
                      </div>

                      {/* Recommended Follow-up Action */}
                      <div className="bg-primary/5 border border-primary/20 p-3 rounded-xl flex items-center justify-between">
                        <div>
                          <p className="text-[10px] text-primary uppercase font-bold tracking-wider">Recommended Next Action</p>
                          <p className="font-semibold text-foreground mt-0.5">
                            {editingLead.score === "HIGH" && (editingLead.userIntent === "pricing" || editingLead.userIntent === "purchase")
                              ? "Send Pricing Quote & Call Immediately"
                              : editingLead.score === "HIGH" && editingLead.userIntent === "demo"
                              ? "Schedule Product Demo Walkthrough"
                              : editingLead.email || editingLead.phone
                              ? "Follow up via Email / Phone"
                              : "Nurture lead via chatbot updates"}
                          </p>
                        </div>
                        <Badge className="bg-primary text-primary-foreground font-semibold">Priority</Badge>
                      </div>

                      {/* Status Selector */}
                      <div className="space-y-1.5">
                        <label className="font-semibold text-foreground">Lead Lifecycle Status</label>
                        <Select
                          value={editingLead.status || "NEW"}
                          onValueChange={(val) => setEditingLead({ ...editingLead, status: val })}
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="NEW">NEW — Uncontacted Lead</SelectItem>
                            <SelectItem value="CONTACTED">CONTACTED — Reached out via phone/email</SelectItem>
                            <SelectItem value="QUALIFIED">QUALIFIED — Needs identified, high-fit</SelectItem>
                            <SelectItem value="CONVERTED">CONVERTED — Deal closed / customer onboarded</SelectItem>
                            <SelectItem value="LOST">LOST — Unresponsive / not a fit</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Owner Notes */}
                      <div className="space-y-1.5">
                        <label className="font-semibold text-foreground">Follow-up Notes & Conversation Summary</label>
                        <Textarea
                          rows={3}
                          placeholder="Record details of your follow-up calls, customer requirements, or next step commitments..."
                          value={editingLead.notes || ""}
                          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setEditingLead({ ...editingLead, notes: e.target.value })}
                          className="bg-background text-xs font-sans"
                        />
                      </div>
                    </div>

                    <DialogFooter className="flex gap-2 sm:justify-between">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          if (confirm("Are you sure you want to delete this lead?")) {
                            deleteLeadMutation.mutate(editingLead.id);
                            setEditingLead(null);
                          }
                        }}
                        className="border-red-500/30 text-red-500 hover:bg-red-500/10 text-xs"
                      >
                        Delete Lead
                      </Button>
                      <div className="flex gap-2">
                        <Button type="button" variant="ghost" onClick={() => setEditingLead(null)} className="text-xs">
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          onClick={() => updateLeadMutation.mutate({ leadId: editingLead.id, updates: editingLead })}
                          disabled={updateLeadMutation.isPending}
                          className="text-xs gap-1.5"
                        >
                          {updateLeadMutation.isPending && <Loader2 className="animate-spin w-3.5 h-3.5" />}
                          Save Lead Details
                        </Button>
                      </div>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              )}
            </TabsContent>

            {/* TAB 5: FEEDBACK */}
            <TabsContent value="feedback" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">AI Response Feedback & Visitor CSAT</h3>
                  <p className="text-xs text-muted-foreground">Monitor visitor satisfaction (likes and dislikes) regarding AI answers.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="bg-muted p-1 rounded-lg flex items-center text-xs">
                    {(["ALL", "LIKE", "DISLIKE", "SUGGESTION"] as const).map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setFeedbackFilter(cat)}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                          feedbackFilter === cat ? "bg-card text-foreground font-semibold shadow-xs" : "text-muted-foreground"
                        }`}
                      >
                        {cat === "ALL" ? "All" : cat === "LIKE" ? "👍 Helpful" : cat === "DISLIKE" ? "👎 Unhelpful" : "💡 Ideas"}
                      </button>
                    ))}
                  </div>
                  <Badge variant="outline" className="text-xs">{filteredFeedback.length} Recorded</Badge>
                </div>
              </div>

              {filteredFeedback.length > 0 ? (
                <div className="space-y-3">
                  {filteredFeedback.map((fb: any) => (
                    <Card key={fb.id} className="bg-card border-border p-4 hover:border-primary/40 transition-all">
                      <div className="flex items-start justify-between gap-3 text-xs">
                        <div className="space-y-1.5 flex-1">
                          <div className="flex items-center gap-2">
                            {fb.category === "SUGGESTION" ? (
                              <Badge className="bg-amber-500/10 text-amber-500 border-amber-500/20 gap-1">💡 Suggestion</Badge>
                            ) : fb.category === "AI_RESPONSE_LIKE" ? (
                              <Badge className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 gap-1">👍 Helpful</Badge>
                            ) : (
                              <Badge variant="destructive" className="gap-1 bg-red-500/10 text-red-500 border-red-500/20">👎 Not Helpful</Badge>
                            )}
                            <span className="text-[10px] text-muted-foreground">{new Date(fb.createdAt).toLocaleString()}</span>
                          </div>
                          <div className="p-3 bg-muted/40 rounded-md border border-border text-foreground font-medium">
                            <span className="text-muted-foreground text-[10px] uppercase block mb-1">
                              {fb.category === "SUGGESTION" ? "Visitor Suggestion Note" : "AI Response Context"}
                            </span>
                            {fb.comment}
                          </div>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="p-12 text-center bg-card border border-border rounded-xl">
                  <MessageSquare className="w-8 h-8 text-muted-foreground/40 mx-auto mb-3" />
                  <p className="text-sm font-medium">No feedback matching filter.</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    When visitors click 👍 or 👎 on AI responses in your widget, their feedback will appear here.
                  </p>
                </div>
              )}
            </TabsContent>

            {/* TAB 6: LIVE STREAM */}
            <TabsContent value="live-feed" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${isLive && streamStatus === "connected" ? "bg-emerald-500 animate-ping" : "bg-muted-foreground"}`} />
                  <h3 className="text-sm font-semibold text-foreground">Real-Time Interaction Feed</h3>
                  <Badge variant="outline" className="text-[10px]">
                    {isLive && streamStatus === "connected"
                      ? "LIVE STREAM ACTIVE"
                      : isLive
                      ? "RECONNECTING..."
                      : "STREAM PAUSED"}
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  <Select value={activityFilter} onValueChange={setActivityFilter}>
                    <SelectTrigger className="w-[140px] h-8 text-xs">
                      <SelectValue placeholder="Filter Event" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Events</SelectItem>
                      <SelectItem value="lead">Leads Only</SelectItem>
                      <SelectItem value="message">Queries Only</SelectItem>
                      <SelectItem value="ai_response">AI Answers</SelectItem>
                      <SelectItem value="conversation_started">New Sessions</SelectItem>
                      <SelectItem value="tool_execution">Tools Only</SelectItem>
                      <SelectItem value="feedback">Feedback Only</SelectItem>
                      <SelectItem value="handoff">Handoffs / Gaps</SelectItem>
                    </SelectContent>
                  </Select>

                  {realtimeActivities.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRealtimeActivities([])}
                      className="h-8 text-xs gap-1 text-muted-foreground"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      Clear
                    </Button>
                  )}

                  <Badge variant="outline" className="text-xs">
                    {filteredActivities.length} Events
                  </Badge>
                </div>
              </div>

              {filteredActivities.length > 0 ? (
                <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                  {filteredActivities.map((act: any, idx: number) => (
                    <div
                      key={act.id}
                      className={`p-3 rounded-lg border border-border bg-card hover:bg-muted/40 transition-all flex items-start gap-3 text-xs ${
                        idx === 0 && livePulseFlash ? "border-emerald-500 bg-emerald-500/5 shadow-xs" : ""
                      }`}
                    >
                      <div className={`p-2 rounded-lg mt-0.5 shrink-0 ${
                        act.type === "lead"
                          ? "bg-emerald-500/10 text-emerald-500"
                          : act.type === "message"
                          ? "bg-blue-500/10 text-blue-500"
                          : act.type === "tool_execution"
                          ? "bg-purple-500/10 text-purple-500"
                          : act.type === "feedback"
                          ? "bg-amber-500/10 text-amber-500"
                          : act.type === "handoff"
                          ? "bg-rose-500/10 text-rose-500"
                          : "bg-cyan-500/10 text-cyan-500"
                      }`}>
                        {act.type === "lead" ? (
                          <UserCheck className="w-4 h-4" />
                        ) : act.type === "message" ? (
                          <MessageSquare className="w-4 h-4" />
                        ) : act.type === "tool_execution" ? (
                          <Zap className="w-4 h-4" />
                        ) : act.type === "feedback" ? (
                          <ThumbsUp className="w-4 h-4" />
                        ) : act.type === "handoff" ? (
                          <AlertTriangle className="w-4 h-4" />
                        ) : (
                          <Sparkles className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 space-y-0.5 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground truncate">{act.title}</span>
                          <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                            {new Date(act.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-muted-foreground truncate">{act.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-12 text-center bg-card border border-border rounded-xl">
                  <Sparkles className="w-8 h-8 text-muted-foreground/40 mx-auto mb-3" />
                  <p className="text-sm font-medium">Waiting for live activity...</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    When visitors send messages or submit contact info in the widget, live events will stream here instantly.
                  </p>
                </div>
              )}
            </TabsContent>

            {/* TAB 7: PEAK TRAFFIC & CHANNELS */}
            <TabsContent value="engagement" className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="lg:col-span-2 bg-card border-border shadow-xs">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-primary" />
                        24-Hour Peak Engagement Pattern
                      </span>
                      <div className="flex items-center gap-2">
                        {peakHourEntry && peakHourEntry.messages > 0 && (
                          <Badge className="bg-primary/15 text-primary border-primary/30 text-[10px]">
                            Peak: {peakHourEntry.hour} ({peakHourEntry.messages} msgs)
                          </Badge>
                        )}
                        <Badge variant="outline" className="text-[10px]">Hourly Breakdown</Badge>
                      </div>
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Analyze customer traffic across the 24-hour cycle to optimize support coverage and automated promotions.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="h-[260px] w-full">
                      {peakHours.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={peakHours} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                            <XAxis dataKey="hour" tick={{ fontSize: 10 }} interval={2} />
                            <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                            <Tooltip
                              contentStyle={{ backgroundColor: "rgba(15, 23, 42, 0.92)", borderColor: "#334155", borderRadius: "8px", color: "#fff", fontSize: "12px" }}
                              formatter={(val: any) => [`${val} messages`, "Chat Volume"]}
                            />
                            <Bar dataKey="messages" name="Chat Messages" fill="#8B5CF6" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No peak hour data available</div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-card border-border shadow-xs">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <Layers className="w-4 h-4 text-blue-500" />
                      Channel & Intent Distribution
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-3 space-y-4">
                    <div className="space-y-2">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Website Live Widget</span>
                        <span className="font-semibold text-foreground">
                          {channelBreakdown.website?.percentage ?? 0}% ({Number(channelBreakdown.website?.messages || 0).toLocaleString()} msgs)
                        </span>
                      </div>
                      <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-all duration-500"
                          style={{ width: `${channelBreakdown.website?.percentage ?? 0}%` }}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">WhatsApp Business API</span>
                        <span className="font-semibold text-foreground">
                          {channelBreakdown.whatsapp?.percentage ?? 0}% ({Number(channelBreakdown.whatsapp?.messages || 0).toLocaleString()} msgs)
                        </span>
                      </div>
                      <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                          style={{ width: `${channelBreakdown.whatsapp?.percentage ?? 0}%` }}
                        />
                      </div>
                    </div>
                    <div className="pt-3 border-t border-border space-y-2">
                      <p className="text-xs font-semibold text-foreground">Lead Intent Categories</p>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        {Object.entries(intentDistribution).map(([intent, count]) => {
                          const c = Number(count || 0);
                          const pct = Math.round((c / totalIntentsCount) * 100);
                          return (
                            <div key={intent} className="p-2 rounded-lg bg-muted/40 border border-border space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="capitalize text-muted-foreground">{intent}</span>
                                <span className="font-bold text-foreground">{c}</span>
                              </div>
                              <div className="h-1 w-full bg-muted rounded-full overflow-hidden">
                                <div className="h-full bg-primary/70 rounded-full" style={{ width: `${c > 0 ? Math.max(8, pct) : 0}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* AI Model & Provider Telemetry Breakdown */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-primary" />
                      AI Model & Provider Telemetry
                    </CardTitle>
                    <Badge variant="outline" className="text-[10px]">
                      {modelBreakdown.length} Active Model{modelBreakdown.length === 1 ? "" : "s"}
                    </Badge>
                  </div>
                  <CardDescription className="text-xs">
                    Live request volume, success rate, token consumption, and latency per LLM provider.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-2">
                  {modelBreakdown.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {modelBreakdown.map((m: any, idx: number) => (
                        <div key={`${m.provider}-${m.model}-${idx}`} className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground truncate">{m.model}</span>
                            <Badge variant="secondary" className="text-[10px] uppercase">{m.provider}</Badge>
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-[11px] pt-1">
                            <div>
                              <span className="text-muted-foreground block">Requests</span>
                              <span className="font-bold text-foreground">{Number(m.requests || 0).toLocaleString()}</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground block">Success</span>
                              <span className="font-bold text-emerald-600 dark:text-emerald-400">{m.successRate}%</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground block">Latency</span>
                              <span className="font-bold text-foreground">{m.avgLatencyMs} ms</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1 border-t border-border/60">
                            <span>{Number(m.totalTokens || 0).toLocaleString()} tokens</span>
                            <span className="font-mono">${m.cost}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
                      No provider request telemetry logged for this timeframe yet.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
