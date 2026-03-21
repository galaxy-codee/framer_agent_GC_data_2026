"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";

const API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
const ALLOWED_EXTENSIONS = [".csv", ".xlsx", ".xls"];

interface UploadResult {
  success: boolean;
  mode: string;
  files: { filename: string; status: string; classified_role?: string; error?: string }[];
  metrics?: any[];
  skipped_kpis?: { id: string; name: string; reason: string }[];
  available_roles?: string[];
}

interface UploadDatasetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete?: () => void;
}

export default function UploadDatasetModal({ isOpen, onClose, onComplete }: UploadDatasetModalProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<"merge" | "standalone">("merge");
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const reset = () => {
    setFiles([]);
    setResult(null);
    setError(null);
    setUploading(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const isAllowed = (name: string) =>
    ALLOWED_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));

  const addFiles = (incoming: FileList | File[]) => {
    const valid = Array.from(incoming).filter((f) => isAllowed(f.name));
    const rejected = Array.from(incoming).length - valid.length;
    if (rejected > 0) setError(`${rejected} file(s) skipped — only .csv, .xlsx, .xls allowed`);
    else setError(null);
    setFiles((prev) => {
      const existing = new Set(prev.map((f) => f.name));
      const deduped = valid.filter((f) => !existing.has(f.name));
      return [...prev, ...deduped];
    });
    setResult(null);
  };

  const removeFile = (name: string) => {
    setFiles((prev) => prev.filter((f) => f.name !== name));
    setResult(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    addFiles(e.dataTransfer.files);
  };

  const handleUpload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
    setResult(null);

    try {
      const formData = new FormData();
      files.forEach((f) => formData.append("files", f));

      const res = await fetch(`${API_BASE}/datasets/upload-and-analyze?mode=${mode}`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        const detail = data.detail;
        if (typeof detail === "object" && detail.error) {
          const fileInfo = detail.files
            ?.filter((f: any) => f.status === "unclassified")
            .map((f: any) => f.filename)
            .join(", ");
          setError(`${detail.error}${fileInfo ? `. Unclassified: ${fileInfo}` : ""}`);
        } else {
          setError(typeof detail === "string" ? detail : "Upload failed");
        }
        return;
      }

      setResult(data);
      if (onComplete) onComplete();
      if (data.success) {
        setTimeout(() => window.location.reload(), 1500);
      }
    } catch (e: any) {
      setError(e.message || "Network error");
    } finally {
      setUploading(false);
    }
  };

  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  if (!isOpen || !mounted) return null;

  const modal = (
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={{ zIndex: 9999, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)" }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) handleClose(); }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[var(--bg2)] border border-[var(--line)] rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden max-h-[90vh] flex flex-col"
        style={{ fontFamily: "var(--font-body)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-[var(--line)]">
          <div>
            <h3 className="text-lg font-bold" style={{ color: "var(--ink)" }}>Upload Datasets</h3>
            <p className="text-xs mt-0.5" style={{ color: "var(--ink3)" }}>
              Upload CSV or Excel files to merge or analyze
            </p>
          </div>
          <button
            onClick={handleClose}
            className="p-2 rounded-lg hover:bg-[var(--bg3)] transition-colors"
            style={{ color: "var(--ink3)" }}
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* File Drop Zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className="border-2 border-dashed rounded-xl p-5 text-center transition-all cursor-pointer"
            style={{
              borderColor: dragOver ? "var(--pri)" : files.length > 0 ? "var(--suc)" : "var(--line)",
              background: dragOver ? "rgba(var(--pri-rgb),0.1)" : files.length > 0 ? "rgba(var(--suc-rgb),0.05)" : "transparent",
            }}
            onClick={() => {
              const input = document.createElement("input");
              input.type = "file";
              input.accept = ALLOWED_EXTENSIONS.join(",");
              input.multiple = true;
              input.onchange = (e: any) => {
                if (e.target.files?.length) addFiles(e.target.files);
              };
              input.click();
            }}
          >
            {files.length > 0 ? (
              <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                {files.map((f) => (
                  <div
                    key={f.name}
                    className="flex items-center gap-3 rounded-lg px-3 py-2"
                    style={{ background: "var(--bg3)" }}
                  >
                    <span style={{ color: "var(--suc)" }}>◉</span>
                    <div className="text-left flex-1 min-w-0">
                      <p className="text-sm font-medium truncate" style={{ color: "var(--ink)" }}>{f.name}</p>
                      <p className="text-[10px]" style={{ color: "var(--ink4)" }}>{(f.size / 1024).toFixed(1)} KB</p>
                    </div>
                    <button
                      onClick={() => removeFile(f.name)}
                      className="p-1 rounded hover:bg-[var(--bg2)]"
                      style={{ color: "var(--ink3)" }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <p
                  className="text-xs mt-2 cursor-pointer hover:underline"
                  style={{ color: "var(--ink3)" }}
                >
                  + Add more files
                </p>
              </div>
            ) : (
              <>
                <div className="text-3xl mb-2">📁</div>
                <p className="font-medium" style={{ color: "var(--ink2)" }}>
                  Drop files here or click to browse
                </p>
                <p className="text-xs mt-1" style={{ color: "var(--ink4)" }}>
                  Supports .csv, .xlsx, .xls — multiple files allowed
                </p>
              </>
            )}
          </div>

          {/* Mode Toggle */}
          <div>
            <label className="text-xs mb-2 block" style={{ color: "var(--ink3)" }}>Analysis Mode</label>
            <div className="grid grid-cols-2 gap-3">
              {[
                { value: "merge" as const, label: "Merge with Existing", desc: "Combine with current datasets" },
                { value: "standalone" as const, label: "Analyze Separately", desc: "Run analytics on uploaded files only" },
              ].map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setMode(opt.value)}
                  className="p-3 rounded-xl border text-left transition-all"
                  style={{
                    borderColor: mode === opt.value ? "var(--pri)" : "var(--line)",
                    background: mode === opt.value ? "rgba(var(--pri-rgb),0.1)" : "var(--bg3)",
                  }}
                >
                  <div
                    className="text-sm font-medium"
                    style={{ color: mode === opt.value ? "var(--pri-lt)" : "var(--ink2)" }}
                  >
                    {opt.label}
                  </div>
                  <div className="text-[10px] mt-0.5" style={{ color: "var(--ink4)" }}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Error */}
          {error && (
            <div
              className="rounded-xl p-3 text-sm"
              style={{ background: "rgba(var(--red-rgb),0.1)", border: "1px solid var(--red)", color: "var(--red-lt)" }}
            >
              {error}
            </div>
          )}

          {/* Result */}
          {result && (
            <div
              className="rounded-xl p-3 space-y-2"
              style={{ background: "rgba(var(--suc-rgb),0.1)", border: "1px solid var(--suc)" }}
            >
              {result.files?.map((f) => (
                <div key={f.filename} className="flex items-center gap-2">
                  <div
                    className="w-2 h-2 rounded-full"
                    style={{ background: f.status === "classified" ? "var(--suc)" : "var(--warn)" }}
                  />
                  <span className="text-sm truncate" style={{ color: "var(--ink2)" }}>{f.filename}</span>
                  {f.classified_role && (
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full"
                      style={{ background: "rgba(var(--suc-rgb),0.2)", color: "var(--suc)" }}
                    >
                      {f.classified_role}
                    </span>
                  )}
                </div>
              ))}
              {result.metrics && result.metrics.length > 0 && (
                <p className="text-xs" style={{ color: "var(--ink3)" }}>
                  Computed {result.metrics.length} KPIs
                </p>
              )}
            </div>
          )}

          {/* Upload Button */}
          <button
            onClick={handleUpload}
            disabled={files.length === 0 || uploading}
            className="w-full py-3 px-4 rounded-xl font-medium transition-all"
            style={{
              background: files.length === 0 || uploading ? "var(--bg3)" : "var(--pri)",
              color: files.length === 0 || uploading ? "var(--ink4)" : "var(--bg)",
              cursor: files.length === 0 || uploading ? "not-allowed" : "pointer",
            }}
          >
            {uploading ? (
              <span className="flex items-center justify-center gap-2">
                <span className="animate-spin">⟳</span>
                Analyzing {files.length} file{files.length > 1 ? "s" : ""}...
              </span>
            ) : (
              `${mode === "merge" ? "Upload & Merge" : "Upload & Analyze"} (${files.length} file${files.length !== 1 ? "s" : ""})`
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
