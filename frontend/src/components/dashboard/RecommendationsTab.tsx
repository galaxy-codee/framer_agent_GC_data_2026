'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles, Target, TrendingUp, BarChart3, Zap,
  RefreshCw, CheckCircle2, AlertTriangle, ArrowUpRight,
  Lightbulb, Filter
} from 'lucide-react';

const API_BASE = 'http://localhost:8000';

interface Recommendation {
  id: string;
  category: 'channel_focus' | 'content_strategy' | 'publishing' | 'growth';
  title: string;
  description: string;
  impact: 'high' | 'medium' | 'low';
  metrics_referenced: string[];
  action_items: string[];
}

interface Insight {
  type: 'trend' | 'anomaly' | 'opportunity';
  description: string;
}

interface RecommendationsData {
  generated_at?: string;
  summary?: string;
  recommendations: Recommendation[];
  insights: Insight[];
  error?: string;
}

const CATEGORY_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  channel_focus: { label: 'Channel Focus', icon: Target, color: 'from-blue-500 to-indigo-600' },
  content_strategy: { label: 'Content Strategy', icon: BarChart3, color: 'from-purple-500 to-pink-600' },
  publishing: { label: 'Publishing', icon: Zap, color: 'from-amber-500 to-orange-600' },
  growth: { label: 'Growth', icon: TrendingUp, color: 'from-green-500 to-emerald-600' },
};

const IMPACT_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  high: { label: 'High Impact', color: 'text-red-400', bg: 'bg-red-500/20 border-red-500/30' },
  medium: { label: 'Medium', color: 'text-yellow-400', bg: 'bg-yellow-500/20 border-yellow-500/30' },
  low: { label: 'Low', color: 'text-green-400', bg: 'bg-green-500/20 border-green-500/30' },
};

const INSIGHT_CONFIG: Record<string, { icon: any; color: string }> = {
  trend: { icon: TrendingUp, color: 'text-blue-400' },
  anomaly: { icon: AlertTriangle, color: 'text-yellow-400' },
  opportunity: { icon: Lightbulb, color: 'text-green-400' },
};

export default function RecommendationsTab() {
  const [data, setData] = useState<RecommendationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<string | null>(null);

  const fetchRecs = async (force = false) => {
    try {
      const res = await fetch(`${API_BASE}/recommendations${force ? '?force=true' : ''}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (e) {
      console.error('Failed to fetch recommendations:', e);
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
    r => !activeFilter || r.category === activeFilter
  ) || [];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center">
          <Sparkles className="w-8 h-8 text-indigo-400 animate-pulse mx-auto mb-3" />
          <p className="text-gray-400">Generating recommendations...</p>
        </div>
      </div>
    );
  }

  if (data?.error && !data.recommendations?.length) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center">
          <AlertTriangle className="w-8 h-8 text-yellow-400 mx-auto mb-3" />
          <p className="text-gray-400">{data.error}</p>
          <button onClick={handleRefresh} className="mt-4 px-4 py-2 bg-indigo-600 rounded-lg text-white text-sm hover:bg-indigo-500 transition">
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Banner */}
      {data?.summary && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-600/20 via-purple-600/20 to-pink-600/20 border border-indigo-500/20 p-6"
        >
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              <Sparkles className="w-6 h-6 text-indigo-400 mt-0.5 flex-shrink-0" />
              <div>
                <h3 className="text-lg font-semibold text-white mb-1">AI Strategy Summary</h3>
                <p className="text-gray-300 leading-relaxed">{data.summary}</p>
                {data.generated_at && (
                  <p className="text-xs text-gray-500 mt-2">
                    Generated: {new Date(data.generated_at).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-gray-400 hover:text-white hover:border-indigo-500/50 transition text-sm flex-shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </motion.div>
      )}

      {/* Category Filter Pills */}
      <div className="flex items-center gap-2 flex-wrap">
        <Filter className="w-4 h-4 text-gray-500" />
        <button
          onClick={() => setActiveFilter(null)}
          className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
            !activeFilter
              ? 'bg-indigo-600 text-white'
              : 'bg-gray-800/60 text-gray-400 hover:text-white border border-white/5'
          }`}
        >
          All ({data?.recommendations?.length || 0})
        </button>
        {Object.entries(CATEGORY_CONFIG).map(([key, cfg]) => {
          const count = data?.recommendations?.filter(r => r.category === key).length || 0;
          if (count === 0) return null;
          return (
            <button
              key={key}
              onClick={() => setActiveFilter(activeFilter === key ? null : key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition ${
                activeFilter === key
                  ? 'bg-indigo-600 text-white'
                  : 'bg-gray-800/60 text-gray-400 hover:text-white border border-white/5'
              }`}
            >
              <cfg.icon className="w-3 h-3" />
              {cfg.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Recommendation Cards Grid */}
      <div className="grid md:grid-cols-2 gap-4">
        <AnimatePresence mode="popLayout">
          {filteredRecs.map((rec, i) => {
            const catCfg = CATEGORY_CONFIG[rec.category] || CATEGORY_CONFIG.growth;
            const impactCfg = IMPACT_CONFIG[rec.impact] || IMPACT_CONFIG.medium;
            const CatIcon = catCfg.icon;

            return (
              <motion.div
                key={rec.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ delay: i * 0.05 }}
                className="rounded-xl bg-gray-900/80 border border-white/5 p-5 hover:border-indigo-500/30 transition-all duration-300"
              >
                {/* Header */}
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className={`w-7 h-7 rounded-lg bg-gradient-to-br ${catCfg.color} flex items-center justify-center`}>
                      <CatIcon className="w-3.5 h-3.5 text-white" />
                    </div>
                    <span className="text-xs text-gray-500 font-medium uppercase tracking-wider">
                      {catCfg.label}
                    </span>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${impactCfg.bg} ${impactCfg.color}`}>
                    {impactCfg.label}
                  </span>
                </div>

                {/* Title & Description */}
                <h4 className="text-white font-semibold mb-2">{rec.title}</h4>
                <p className="text-gray-400 text-sm leading-relaxed mb-3">{rec.description}</p>

                {/* Action Items */}
                {rec.action_items?.length > 0 && (
                  <div className="space-y-1.5 mb-3">
                    {rec.action_items.map((action, j) => (
                      <div key={j} className="flex items-start gap-2 text-sm">
                        <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400 mt-0.5 flex-shrink-0" />
                        <span className="text-gray-300">{action}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Referenced Metrics */}
                {rec.metrics_referenced?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {rec.metrics_referenced.map((metric, j) => (
                      <span key={j} className="px-2 py-0.5 rounded bg-gray-800/80 text-gray-500 text-[10px] font-mono">
                        {metric}
                      </span>
                    ))}
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Insights Section */}
      {data?.insights && data.insights.length > 0 && (
        <div>
          <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
            <Lightbulb className="w-5 h-5 text-yellow-400" />
            Key Insights
          </h3>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.insights.map((insight, i) => {
              const cfg = INSIGHT_CONFIG[insight.type] || INSIGHT_CONFIG.trend;
              const InsightIcon = cfg.icon;
              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className="rounded-xl bg-gray-900/60 border border-white/5 p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <InsightIcon className={`w-4 h-4 ${cfg.color} mt-0.5 flex-shrink-0`} />
                    <div>
                      <span className={`text-[10px] font-medium uppercase tracking-wider ${cfg.color}`}>
                        {insight.type}
                      </span>
                      <p className="text-gray-300 text-sm mt-1">{insight.description}</p>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
