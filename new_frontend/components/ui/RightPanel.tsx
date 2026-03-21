// @ts-nocheck
"use client";

import { useState, useEffect, useRef } from 'react';
import { useDash } from '@/lib/contexts';
import { ANOMALIES, SAVED_VIEWS, STORY_PRESETS, M } from '@/lib/constants';
import { sendChatMessage, type ChatArtifact, fetchDatasets, deleteDataset, fetchActiveMode, restoreMainDashboard } from '@/lib/api';
import ChatChartRenderer from './ChatChartRenderer';

const COPILOT_STORAGE_KEY = "frammer_copilot";

function loadCopilotChat() {
  try {
    const raw = typeof window !== "undefined" && localStorage.getItem(COPILOT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { messages: parsed.messages || null, sessionId: parsed.sessionId || null };
    }
  } catch {}
  return { messages: null, sessionId: null };
}

function persistCopilotChat(messages: any[], sessionId: string | null) {
  try {
    localStorage.setItem(COPILOT_STORAGE_KEY, JSON.stringify({ messages, sessionId }));
  } catch {}
}

const TABS = [
  { id: 'explain', icon: '◈', label: 'Explain' },
  { id: 'compare', icon: '⇔', label: 'Compare' },
  { id: 'copilot', icon: '⊹', label: 'Copilot' },
  { id: 'upload', icon: '↑', label: 'Upload' },
];

export default function RightPanel({ open, activeTab, setActiveTab, onClose, attachedData, onRemoveData, chatSessionId, onChatSessionId }: any) {
  const dash = useDash();

  return (
    <div className={`rp-shell${open ? ' open' : ''}`}>
      <div className="rp-tabs">
        {TABS.map(t => (
          <div
            key={t.id}
            className={`rp-tab${activeTab === t.id ? ' active' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            <span className="rp-tab-icon">{t.icon}</span>
            <span className="rp-tab-label">{t.label}</span>
          </div>
        ))}
        <button className="rp-close" onClick={onClose}>✕</button>
      </div>

      <div className="rp-body">
        {activeTab === 'explain' && <ExplainTab dash={dash} />}
        {activeTab === 'compare' && <CompareTab dash={dash} />}
        {activeTab === 'copilot' && <CopilotTab dash={dash} attachedData={attachedData} onRemoveData={onRemoveData} sessionId={chatSessionId} onSessionId={onChatSessionId} />}
        {activeTab === 'upload' && <UploadTab />}
      </div>
    </div>
  );
}

function ExplainTab({ dash }: any) {
  const sel = dash?.selectedCtx || {};
  const hasSelection = sel.channel || sel.month || sel.language || sel.user;

  if (!hasSelection) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">◈</div>
        <div className="empty-state-text">Select a data point to see detailed explanation</div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 10 }}>
          <button className="explain-action" onClick={() => dash?.selectCtx?.({ month: "Feb'26" })}>Feb 2026</button>
          <button className="explain-action" onClick={() => dash?.selectCtx?.({ channel: 'D' })}>Ch-D</button>
          <button className="explain-action" onClick={() => dash?.selectCtx?.({ language: 'English' })}>English</button>
        </div>
      </div>
    );
  }

  const entity = sel.channel ? `Channel ${sel.channel}` : sel.month || sel.language || sel.user || '';

  return (
    <>
      <div className="explain-card">
        <div className="explain-entity">{entity}</div>
        <div className="explain-delta">Primary metric: {M.publishRate}% publish rate platform average</div>
        <div className="explain-row"><span className="explain-lbl">Uploaded</span><span className="explain-val">{M.uploaded.toLocaleString()}</span></div>
        <div className="explain-row"><span className="explain-lbl">Created</span><span className="explain-val">{M.created.toLocaleString()}</span></div>
        <div className="explain-row"><span className="explain-lbl">Published</span><span className="explain-val">{M.published}</span></div>
        <div className="explain-row"><span className="explain-lbl">AI Multiplier</span><span className="explain-val">{M.multiplier}×</span></div>
        <div className="explain-actions">
          <button className="explain-action" onClick={() => dash?.startInvestigation?.('pub_gap')}>⚑ Investigate</button>
          <button className="explain-action" onClick={() => dash?.pinFinding?.({ id: entity, label: entity })}>📌 Pin</button>
        </div>
      </div>
    </>
  );
}

function EvidenceTab({ dash }: any) {
  return (
    <>
      <div className="rp-section-lbl">Anomalies</div>
      {ANOMALIES.map(a => (
        <div key={a.id} className="ev-item" onClick={() => dash?.startInvestigation?.(a.id)}>
          <div className="ev-item-label">{a.type === 'crit' ? '⚑ CRITICAL' : '⚠ WARNING'}</div>
          <div className="ev-item-val">{a.title}</div>
          <div className="ev-item-sub">{a.detail}</div>
        </div>
      ))}

      {dash?.pinnedFindings?.length > 0 && (
        <>
          <div className="rp-section-lbl">Pinned Findings</div>
          {dash.pinnedFindings.map((p: any) => (
            <div key={p.id} className="pin-item">
              📌 {p.label}
              <span className="pin-item-x" onClick={() => dash?.unpinFinding?.(p.id)}>✕</span>
            </div>
          ))}
        </>
      )}
    </>
  );
}

function CompareTab({ dash }: any) {
  const cs = dash?.compareState;

  if (!cs) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">⇔</div>
        <div className="empty-state-text">Start a comparison to see side-by-side analysis</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10, width: '100%' }}>
          <button className="explain-action" onClick={() => dash?.openCompare?.('channel', 'A', 'channel', 'D')}>⇔ Ch-A vs Ch-D</button>
          <button className="explain-action" onClick={() => dash?.openCompare?.('language', 'English', 'language', 'Hindi')}>⇔ English vs Hindi</button>
          <button className="explain-action" onClick={() => dash?.openCompare?.('period', 'H1', 'period', 'H2')}>⇔ H1 vs H2</button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="rp-section-lbl">Comparison</div>
      <div className="explain-card">
        <div className="explain-entity">{cs.a} vs {cs.b}</div>
        <div className="explain-delta">Type: {cs.typeA}</div>
        <div className="explain-actions">
          <button className="explain-action" onClick={() => dash?.closeCompare?.()}>Close comparison</button>
        </div>
      </div>
    </>
  );
}

function ViewsTab({ dash }: any) {
  return (
    <>
      <div className="rp-section-lbl">Saved Views</div>
      {SAVED_VIEWS.map(v => (
        <div
          key={v.id}
          className="sv-item"
          onClick={() => {
            dash?.scrollToSection?.(v.section);
            if (v.anomaly) dash?.startInvestigation?.(v.anomaly);
            if (v.panelTab) dash?.openPanel?.(v.panelTab);
          }}
        >
          <div className="sv-icon">{v.icon}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="sv-name">{v.name}</div>
            <div className="sv-desc">{v.desc}</div>
          </div>
          <span className="sv-arrow">›</span>
        </div>
      ))}

      <div className="rp-section-lbl" style={{ marginTop: 20 }}>Story Presets</div>
      {STORY_PRESETS.map(s => (
        <div key={s.id} className="sv-item" onClick={() => dash?.startStory?.(s.id)}>
          <div className="sv-icon">▶</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="sv-name">{s.title}</div>
            <div className="sv-desc">{s.narrative.slice(0, 60)}...</div>
          </div>
          <span className="sv-arrow">›</span>
        </div>
      ))}
    </>
  );
}

function CopilotTab({ dash, attachedData, onRemoveData, sessionId, onSessionId }: any) {
  const defaultMsg = [{ role: 'assistant', text: 'I can help you explore the dashboard data. What would you like to know?' }];
  const persisted = loadCopilotChat();

  const [messages, setMessagesRaw] = useState<{ role: string; text: string; artifacts?: ChatArtifact[]; suggestions?: string[] }[]>(
    persisted.messages || defaultMsg
  );
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  // Restore persisted sessionId on mount
  useEffect(() => {
    if (persisted.sessionId && !sessionId && onSessionId) {
      onSessionId(persisted.sessionId);
    }
  }, []);

  const setMessages = (updater: any) => {
    setMessagesRaw((prev: any) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistCopilotChat(next, sessionId);
      return next;
    });
  };

  const sel = dash?.selectedCtx || {};
  const hasContext = sel.channel || sel.month || sel.language || sel.user;
  const sources = Array.isArray(attachedData) ? attachedData : [];

  const buildMessage = (userMsg: string) => {
    let msg = userMsg;
    if (sources.length > 0) {
      const ctx = sources.map((s: any) =>
        `[Attached: ${s.name}] ${JSON.stringify(s.data).substring(0, 800)}`
      ).join('\n');
      msg = `${ctx}\n\nQuestion: ${msg}`;
    }
    return msg;
  };

  const handleSend = async (txt?: string) => {
    const userMsg = (txt || input).trim();
    if (!userMsg || loading) return;
    setInput('');
    setMessages((prev: any) => [...prev, { role: 'user', text: userMsg }]);
    setLoading(true);

    try {
      const res = await sendChatMessage(buildMessage(userMsg), sessionId);
      if (res.session_id && onSessionId) {
        onSessionId(res.session_id);
        persistCopilotChat(messages, res.session_id);
      }
      setMessages((prev: any) => [...prev, {
        role: 'assistant',
        text: res.response,
        artifacts: res.artifacts,
        suggestions: res.suggestions,
      }]);
    } catch (e: any) {
      setMessages((prev: any) => [...prev, {
        role: 'assistant',
        text: `Failed to reach backend: ${e.message}. Make sure the server is running on localhost:8000.`,
      }]);
    } finally {
      setLoading(false);
    }
  };

  const clearChat = () => {
    setMessagesRaw(defaultMsg);
    persistCopilotChat(defaultMsg, null);
    if (onSessionId) onSessionId(null);
  };

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages, loading]);

  const lastAssistant = [...messages].reverse().find((m: any) => m.role === 'assistant');
  const suggestions = lastAssistant?.suggestions || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', margin: '-16px', overflow: 'hidden' }}>
      {/* Context capsule */}
      {hasContext && (
        <div className="cop-ctx-capsule">
          <span className="cop-ctx-label">Context</span>
          {sel.channel && <span>Ch-{sel.channel}</span>}
          {sel.month && <span>{sel.month}</span>}
          {sel.language && <span>{sel.language}</span>}
          {sel.user && <span>{sel.user}</span>}
        </div>
      )}

      <div className="rp-chat-body" ref={chatRef}>
        {messages.map((msg: any, i: number) => (
          <div key={i} className={`chat-msg ${msg.role === 'user' ? 'user' : ''}`}>
            {msg.role === 'assistant' && <div className="chat-mav">F</div>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="chat-bbl">{msg.text}</div>
              {/* Render chart/image/table artifacts inline */}
              {msg.artifacts && msg.artifacts.length > 0 && (
                <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {msg.artifacts.map((a: any, ai: number) => (
                    <ChatChartRenderer key={ai} artifact={a} />
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="chat-msg">
            <div className="chat-mav">F</div>
            <div className="chat-bbl" style={{ color: 'var(--ink4)', fontStyle: 'italic' }}>Analysing data...</div>
          </div>
        )}

        {messages.length <= 1 && !loading && (
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
            <button className="chat-qp" onClick={() => handleSend('What is the publish rate?')}>Publish rate?</button>
            <button className="chat-qp" onClick={() => handleSend('Show channel breakdown')}>Channel breakdown</button>
            <button className="chat-qp" onClick={() => handleSend('What datasets are available?')}>Datasets?</button>
          </div>
        )}
        {suggestions.length > 0 && messages.length > 1 && !loading && (
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
            {suggestions.map((s: string, i: number) => (
              <button key={i} className="chat-qp" onClick={() => handleSend(s)}>{s}</button>
            ))}
          </div>
        )}
      </div>

      {/* Attached graph sources */}
      {sources.length > 0 && (
        <div style={{
          padding: '6px 14px 0', borderTop: '1px solid var(--line-lt)',
          display: 'flex', gap: 4, flexWrap: 'wrap', flexShrink: 0,
          background: 'var(--bg2)',
        }}>
          {sources.map((source: any) => (
            <div key={source.name} style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '3px 6px 3px 8px', background: 'var(--pri-dim)',
              border: '1px solid rgba(255,71,87,0.18)', borderRadius: 20,
              fontSize: 10, color: 'var(--ink2)',
            }}>
              <span style={{ fontSize: 10, opacity: 0.6 }}>◈</span>
              <span style={{
                overflow: 'hidden', textOverflow: 'ellipsis',
                whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', fontWeight: 500,
                maxWidth: 140,
              }}>
                {source.name}
              </span>
              <button
                onClick={() => onRemoveData?.(source.name)}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--ink4)', fontSize: 12, lineHeight: 1,
                  padding: 0, flexShrink: 0, display: 'flex',
                  alignItems: 'center', justifyContent: 'center',
                  borderRadius: '50%', width: 16, height: 16,
                  transition: 'all 0.1s',
                }}
                onMouseEnter={e => { e.currentTarget.style.color = 'var(--dan-lt)'; e.currentTarget.style.background = 'rgba(255,71,87,0.1)'; }}
                onMouseLeave={e => { e.currentTarget.style.color = 'var(--ink4)'; e.currentTarget.style.background = 'none'; }}
                title={`Remove ${source.name}`}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="rp-chat-foot">
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', width: '100%' }}>
          <input
            className="chat-inp"
            placeholder={sources.length > 0 ? `Ask about ${sources[sources.length - 1].name}...` : "Ask about the data..."}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSend()}
            disabled={loading}
            style={{ flex: 1 }}
          />
          <button className="chat-send" onClick={() => handleSend()} disabled={loading}>↑</button>
          {messages.length > 1 && (
            <button
              onClick={clearChat}
              title="Clear chat"
              style={{
                background: 'none', border: '1px solid var(--line)', borderRadius: 6,
                color: 'var(--ink4)', cursor: 'pointer', fontSize: 10, padding: '5px 7px',
                fontFamily: 'var(--font-mono)', flexShrink: 0,
              }}
            >
              ↺
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const UPLOAD_API = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
const ALLOWED_EXT = [".csv", ".xlsx", ".xls"];

function UploadTab() {
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<'merge' | 'standalone'>('merge');
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [datasets, setDatasets] = useState<any[]>([]);
  const [loadingDs, setLoadingDs] = useState(true);
  const [activeMode, setActiveMode] = useState<any>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  // Load existing datasets on mount
  useEffect(() => {
    loadDatasets();
  }, []);

  const loadDatasets = async () => {
    setLoadingDs(true);
    try {
      const [ds, am] = await Promise.all([fetchDatasets(), fetchActiveMode()]);
      setDatasets(ds || []);
      setActiveMode(am);
    } catch {}
    setLoadingDs(false);
  };

  const isAllowed = (name: string) => ALLOWED_EXT.some(ext => name.toLowerCase().endsWith(ext));

  const addFiles = (incoming: FileList | File[]) => {
    const valid = Array.from(incoming).filter(f => isAllowed(f.name));
    const rejected = Array.from(incoming).length - valid.length;
    if (rejected > 0) setError(`${rejected} file(s) skipped — only .csv, .xlsx, .xls`);
    else setError(null);
    setFiles(prev => {
      const existing = new Set(prev.map(f => f.name));
      return [...prev, ...valid.filter(f => !existing.has(f.name))];
    });
    setResult(null);
  };

  const handleUpload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      const formData = new FormData();
      files.forEach(f => formData.append('files', f));
      const res = await fetch(`${UPLOAD_API}/datasets/upload-and-analyze?mode=${mode}`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = data.detail;
        if (typeof detail === 'object' && detail.error) {
          const unclassified = detail.files?.filter((f: any) => f.status === 'unclassified').map((f: any) => f.filename).join(', ');
          setError(`${detail.error}${unclassified ? `. Unclassified: ${unclassified}` : ''}`);
        } else {
          setError(typeof detail === 'string' ? detail : 'Upload failed');
        }
        return;
      }
      setResult(data);
      setFiles([]);
      // Refresh dataset list
      await loadDatasets();
      if (data.success) {
        setTimeout(() => window.location.reload(), 2000);
      }
    } catch (e: any) {
      setError(e.message || 'Network error');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (filename: string) => {
    setDeleting(filename);
    const ok = await deleteDataset(filename);
    if (ok) {
      await loadDatasets();
    } else {
      setError(`Failed to delete ${filename}`);
    }
    setDeleting(null);
  };

  const handleRestore = async () => {
    const ok = await restoreMainDashboard();
    if (ok) {
      await loadDatasets();
      setTimeout(() => window.location.reload(), 1000);
    }
  };

  return (
    <>
      {/* Active mode banner */}
      {activeMode && activeMode.mode === 'standalone' && (
        <div style={{
          padding: '8px 12px', marginBottom: 12, borderRadius: 8,
          background: 'rgba(var(--amber-rgb, 245,158,11),0.12)',
          border: '1px solid rgba(var(--amber-rgb, 245,158,11),0.3)',
          fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink2)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        }}>
          <span>Standalone mode active</span>
          <button onClick={handleRestore} style={{
            fontSize: 9, padding: '3px 8px', borderRadius: 4,
            background: 'var(--bg3)', border: '1px solid var(--line)',
            color: 'var(--ink2)', cursor: 'pointer', fontFamily: 'var(--font-mono)',
          }}>Restore main</button>
        </div>
      )}

      {/* Upload zone */}
      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
        onClick={() => {
          const inp = document.createElement('input');
          inp.type = 'file'; inp.accept = ALLOWED_EXT.join(','); inp.multiple = true;
          inp.onchange = (e: any) => { if (e.target.files?.length) addFiles(e.target.files); };
          inp.click();
        }}
        style={{
          border: `2px dashed ${dragOver ? 'var(--pri)' : files.length > 0 ? 'var(--suc)' : 'var(--line)'}`,
          borderRadius: 10, padding: files.length > 0 ? '8px 10px' : '18px 12px',
          textAlign: 'center', cursor: 'pointer', transition: 'all 0.15s',
          background: dragOver ? 'rgba(var(--pri-rgb),0.06)' : 'transparent',
        }}
      >
        {files.length > 0 ? (
          <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {files.map(f => (
              <div key={f.name} style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '5px 8px', borderRadius: 6, background: 'var(--bg3)',
              }}>
                <span style={{ color: 'var(--suc)', fontSize: 10 }}>◉</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: 'var(--ink)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</div>
                  <div style={{ fontSize: 9, color: 'var(--ink4)', fontFamily: 'var(--font-mono)' }}>{(f.size / 1024).toFixed(1)} KB</div>
                </div>
                <button onClick={() => setFiles(prev => prev.filter(x => x.name !== f.name))} style={{
                  background: 'none', border: 'none', color: 'var(--ink4)',
                  cursor: 'pointer', fontSize: 14, padding: 0,
                }}>×</button>
              </div>
            ))}
            <div style={{ fontSize: 9, color: 'var(--ink4)', marginTop: 2, cursor: 'pointer' }}>+ Add more files</div>
          </div>
        ) : (
          <>
            <div style={{ fontSize: 20, marginBottom: 4 }}>↑</div>
            <div style={{ fontSize: 11, color: 'var(--ink2)', fontWeight: 500 }}>Drop files or click to browse</div>
            <div style={{ fontSize: 9, color: 'var(--ink4)', fontFamily: 'var(--font-mono)', marginTop: 3 }}>.csv, .xlsx, .xls</div>
          </>
        )}
      </div>

      {/* Mode toggle */}
      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        {(['merge', 'standalone'] as const).map(m => (
          <button key={m} onClick={() => setMode(m)} style={{
            flex: 1, padding: '8px 6px', borderRadius: 8, fontSize: 10,
            border: `1px solid ${mode === m ? 'var(--pri)' : 'var(--line)'}`,
            background: mode === m ? 'rgba(var(--pri-rgb),0.08)' : 'var(--bg3)',
            color: mode === m ? 'var(--pri-lt)' : 'var(--ink3)',
            cursor: 'pointer', fontFamily: 'var(--font-mono)', textAlign: 'center',
          }}>
            <div style={{ fontWeight: 600 }}>{m === 'merge' ? 'Merge' : 'Standalone'}</div>
            <div style={{ fontSize: 8, marginTop: 2, color: 'var(--ink4)' }}>
              {m === 'merge' ? 'Add to existing' : 'Analyze separately'}
            </div>
          </button>
        ))}
      </div>

      {/* Upload button */}
      <button onClick={handleUpload} disabled={files.length === 0 || uploading} style={{
        width: '100%', marginTop: 10, padding: '9px 0', borderRadius: 8,
        border: 'none', fontSize: 11, fontWeight: 600, cursor: files.length === 0 || uploading ? 'not-allowed' : 'pointer',
        background: files.length === 0 || uploading ? 'var(--bg3)' : 'var(--pri)',
        color: files.length === 0 || uploading ? 'var(--ink4)' : 'var(--bg)',
        fontFamily: 'var(--font-mono)', letterSpacing: '0.04em',
      }}>
        {uploading ? '⟳ Analyzing...' : `${mode === 'merge' ? 'Upload & Merge' : 'Upload & Analyze'} (${files.length})`}
      </button>

      {/* Error */}
      {error && (
        <div style={{
          marginTop: 8, padding: '8px 10px', borderRadius: 8, fontSize: 10,
          background: 'rgba(var(--red-rgb),0.1)', border: '1px solid var(--red)',
          color: 'var(--red-lt)', fontFamily: 'var(--font-mono)',
        }}>{error}</div>
      )}

      {/* Result */}
      {result && (
        <div style={{
          marginTop: 8, padding: '8px 10px', borderRadius: 8, fontSize: 10,
          background: 'rgba(var(--suc-rgb),0.1)', border: '1px solid var(--suc)',
          fontFamily: 'var(--font-mono)',
        }}>
          {result.files?.map((f: any) => (
            <div key={f.filename} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: f.status === 'classified' ? 'var(--suc)' : 'var(--warn)', flexShrink: 0 }} />
              <span style={{ color: 'var(--ink2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.filename}</span>
              {f.classified_role && <span style={{ fontSize: 8, padding: '1px 5px', borderRadius: 10, background: 'rgba(var(--suc-rgb),0.2)', color: 'var(--suc)' }}>{f.classified_role}</span>}
            </div>
          ))}
          {result.success && <div style={{ marginTop: 4, color: 'var(--suc)', fontSize: 9 }}>Reloading dashboard...</div>}
        </div>
      )}

      {/* Divider */}
      <div style={{ margin: '14px 0 10px', borderTop: '1px solid var(--line-lt)' }} />

      {/* Existing datasets */}
      <div style={{ fontSize: 8, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--ink4)', marginBottom: 8 }}>
        LOADED DATASETS
      </div>
      {loadingDs ? (
        <div style={{ fontSize: 10, color: 'var(--ink4)', fontStyle: 'italic' }}>Loading...</div>
      ) : datasets.length === 0 ? (
        <div style={{ fontSize: 10, color: 'var(--ink4)' }}>No datasets loaded</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {datasets.map((ds: any) => (
            <div key={ds.id || ds.filename} style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 8px', borderRadius: 6, background: 'var(--bg3)',
              border: '1px solid var(--line-lt)',
            }}>
              <span style={{ fontSize: 9, color: 'var(--pri-lt)' }}>◉</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontSize: 10, color: 'var(--ink)', fontWeight: 500,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{ds.display_name || ds.filename}</div>
                <div style={{ fontSize: 8, color: 'var(--ink4)', fontFamily: 'var(--font-mono)' }}>
                  {ds.role || ds.classified_role || 'unknown'}{ds.rows ? ` · ${ds.rows} rows` : ''}
                </div>
              </div>
              <button
                onClick={() => handleDelete(ds.filename)}
                disabled={deleting === ds.filename}
                title={`Delete ${ds.filename}`}
                style={{
                  background: 'none', border: 'none', cursor: deleting === ds.filename ? 'wait' : 'pointer',
                  color: 'var(--ink4)', fontSize: 11, padding: '2px 4px', borderRadius: 4,
                  transition: 'color 0.15s',
                }}
                onMouseEnter={e => (e.currentTarget.style.color = 'var(--red-lt)')}
                onMouseLeave={e => (e.currentTarget.style.color = 'var(--ink4)')}
              >
                {deleting === ds.filename ? '⟳' : '×'}
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
