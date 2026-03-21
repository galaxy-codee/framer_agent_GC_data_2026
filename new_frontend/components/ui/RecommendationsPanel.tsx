"use client";

import { useState, useEffect } from "react";

const API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

interface Recommendation {
  id: string;
  category: "channel_focus" | "content_strategy" | "publishing" | "growth";
  title: string;
  description: string;
  impact: "high" | "medium" | "low";
  metrics_referenced: string[];
  action_items: string[];
}

interface Insight {
  type: "trend" | "anomaly" | "opportunity";
  description: string;
}

interface RecommendationsData {
  generated_at?: string;
  summary?: string;
  recommendations: Recommendation[];
  insights: Insight[];
  error?: string;
}

const CATEGORY_CONFIG: Record<string, { label: string; icon: string; color: string }> = {
  channel_focus: { label: "Channel Focus", icon: "◎", color: "var(--pri)" },
  content_strategy: { label: "Content Strategy", icon: "◈", color: "var(--amber)" },
  publishing: { label: "Publishing", icon: "⊳", color: "var(--suc)" },
  growth: { label: "Growth", icon: "↑", color: "var(--green)" },
};

const IMPACT_CONFIG: Record<string, { label: string; color: string }> = {
  high: { label: "High Impact", color: "var(--red)" },
  medium: { label: "Medium", color: "var(--amber)" },
  low: { label: "Low", color: "var(--suc)" },
};

const INSIGHT_CONFIG: Record<string, { icon: string; color: string }> = {
  trend: { icon: "⌇", color: "var(--pri-lt)" },
  anomaly: { icon: "⚠", color: "var(--amber-lt)" },
  opportunity: { icon: "◈", color: "var(--suc)" },
};

export default function RecommendationsPanel() {
  const [data, setData] = useState<RecommendationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<string | null>(null);

  const fetchRecs = async (force = false) => {
    try {
      const res = await fetch(`${API_BASE}/recommendations${force ? "?force=true" : ""}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (e) {
      console.error("Failed to fetch recommendations:", e);
    }
  };

  useEffect(() => {
    setLoading(true);
    fetchRecs().finally(() => setLoading(false));
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchRecs(true);
    setRefreshing(false);
  };

  const filteredRecs = data?.recommendations?.filter(
    (r) => !activeFilter || r.category === activeFilter
  ) || [];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="text-center">
          <div className="text-2xl animate-pulse mb-3">✨</div>
          <p style={{ color: "var(--ink3)" }}>Generating recommendations...</p>
        </div>
      </div>
    );
  }

  if (data?.error && !data.recommendations?.length) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="text-center">
          <div className="text-2xl mb-3">⚠</div>
          <p style={{ color: "var(--ink3)" }}>{data.error}</p>
          <button
            onClick={handleRefresh}
            className="mt-4 px-4 py-2 rounded-lg text-sm"
            style={{ background: "var(--pri)", color: "var(--bg)" }}
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Summary Banner */}
      {data?.summary && (
        <div
          className="rounded-xl p-5 border"
          style={{
            background: "linear-gradient(135deg, rgba(var(--pri-rgb),0.1) 0%, rgba(var(--amber-rgb),0.05) 100%)",
            borderColor: "rgba(var(--pri-rgb),0.2)",
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="text-xl">✨</span>
              <div>
                <h3 className="font-semibold mb-1" style={{ color: "var(--ink)" }}>
                  AI Strategy Summary
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: "var(--ink2)" }}>
                  {data.summary}
                </p>
                {data.generated_at && (
                  <p className="text-[10px] mt-2" style={{ color: "var(--ink4)" }}>
                    Generated: {new Date(data.generated_at).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all"
              style={{
                background: "var(--bg3)",
                border: "1px solid var(--line)",
                color: "var(--ink3)",
              }}
            >
              <span className={refreshing ? "animate-spin" : ""}>⟳</span>
              Refresh
            </button>
          </div>
        </div>
      )}

      {/* Category Filter Pills */}
      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ color: "var(--ink4)" }}>⊞</span>
        <button
          onClick={() => setActiveFilter(null)}
          className="px-3 py-1.5 rounded-full text-xs font-medium transition"
          style={{
            background: !activeFilter ? "var(--pri)" : "var(--bg3)",
            color: !activeFilter ? "var(--bg)" : "var(--ink3)",
            border: `1px solid ${!activeFilter ? "var(--pri)" : "var(--line)"}`,
          }}
        >
          All ({data?.recommendations?.length || 0})
        </button>
        {Object.entries(CATEGORY_CONFIG).map(([key, cfg]) => {
          const count = data?.recommendations?.filter((r) => r.category === key).length || 0;
          if (count === 0) return null;
          return (
            <button
              key={key}
              onClick={() => setActiveFilter(activeFilter === key ? null : key)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition"
              style={{
                background: activeFilter === key ? "var(--pri)" : "var(--bg3)",
                color: activeFilter === key ? "var(--bg)" : "var(--ink3)",
                border: `1px solid ${activeFilter === key ? "var(--pri)" : "var(--line)"}`,
              }}
            >
              <span>{cfg.icon}</span>
              {cfg.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Recommendation Cards Grid */}
      <div className="grid md:grid-cols-2 gap-4">
        {filteredRecs.map((rec, i) => {
          const catCfg = CATEGORY_CONFIG[rec.category] || CATEGORY_CONFIG.growth;
          const impactCfg = IMPACT_CONFIG[rec.impact] || IMPACT_CONFIG.medium;

          return (
            <div
              key={rec.id}
              className="rounded-xl border p-4 transition-all hover:border-[var(--pri-dim)]"
              style={{
                background: "var(--bg2)",
                borderColor: "var(--line)",
              }}
            >
              {/* Header */}
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-sm"
                    style={{ background: `${catCfg.color}20`, color: catCfg.color }}
                  >
                    {catCfg.icon}
                  </div>
                  <span
                    className="text-[10px] font-medium uppercase tracking-wider"
                    style={{ color: "var(--ink4)" }}
                  >
                    {catCfg.label}
                  </span>
                </div>
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                  style={{
                    background: `${impactCfg.color}20`,
                    color: impactCfg.color,
                    border: `1px solid ${impactCfg.color}40`,
                  }}
                >
                  {impactCfg.label}
                </span>
              </div>

              {/* Title & Description */}
              <h4 className="font-semibold mb-2" style={{ color: "var(--ink)" }}>
                {rec.title}
              </h4>
              <p className="text-sm leading-relaxed mb-3" style={{ color: "var(--ink3)" }}>
                {rec.description}
              </p>

              {/* Action Items */}
              {rec.action_items?.length > 0 && (
                <div className="space-y-1.5 mb-3">
                  {rec.action_items.map((action, j) => (
                    <div key={j} className="flex items-start gap-2 text-sm">
                      <span style={{ color: "var(--pri)" }}>✓</span>
                      <span style={{ color: "var(--ink2)" }}>{action}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Referenced Metrics */}
              {rec.metrics_referenced?.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {rec.metrics_referenced.map((metric, j) => (
                    <span
                      key={j}
                      className="px-2 py-0.5 rounded text-[10px]"
                      style={{
                        background: "var(--bg3)",
                        color: "var(--ink4)",
                        fontFamily: "var(--font-mono)",
                      }}
                    >
                      {metric}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Insights Section */}
      {data?.insights && data.insights.length > 0 && (
        <div>
          <h3
            className="text-lg font-semibold mb-4 flex items-center gap-2"
            style={{ color: "var(--ink)" }}
          >
            <span style={{ color: "var(--amber)" }}>◈</span>
            Key Insights
          </h3>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.insights.map((insight, i) => {
              const cfg = INSIGHT_CONFIG[insight.type] || INSIGHT_CONFIG.trend;
              return (
                <div
                  key={i}
                  className="rounded-xl border p-4"
                  style={{ background: "var(--bg2)", borderColor: "var(--line)" }}
                >
                  <div className="flex items-start gap-2.5">
                    <span style={{ color: cfg.color }}>{cfg.icon}</span>
                    <div>
                      <span
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: cfg.color }}
                      >
                        {insight.type}
                      </span>
                      <p className="text-sm mt-1" style={{ color: "var(--ink2)" }}>
                        {insight.description}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
