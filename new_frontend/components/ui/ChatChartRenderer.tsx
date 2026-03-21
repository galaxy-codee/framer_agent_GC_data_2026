// @ts-nocheck
"use client";

import { useRef, useEffect, useId } from "react";
import { Chart, registerables } from "chart.js";

Chart.register(...registerables);

const COLORS = [
  "#8b5cf6", "#06b6d4", "#10b981", "#f59e0b",
  "#ef4444", "#ec4899", "#6366f1", "#14b8a6",
];

/**
 * Renders a chart artifact from the backend /chat response inline in chat.
 * Supports: chart (bar/line/area/pie), image/figure (base64), table.
 */
export default function ChatChartRenderer({ artifact }: { artifact: any }) {
  const { type } = artifact;

  if (type === "image" || type === "figure") {
    return (
      <div style={{ marginTop: 6, borderRadius: 8, overflow: "hidden" }}>
        {artifact.title && (
          <div style={{ fontSize: 9, color: "var(--ink3)", marginBottom: 4, fontFamily: "var(--font-mono)" }}>
            {artifact.title}
          </div>
        )}
        <img
          src={`data:image/png;base64,${artifact.data}`}
          alt={artifact.title || "Chart"}
          style={{ width: "100%", borderRadius: 8, border: "1px solid var(--line)" }}
        />
      </div>
    );
  }

  if (type === "table") {
    return <TableRenderer artifact={artifact} />;
  }

  if (type === "chart") {
    return <ChartJSRenderer artifact={artifact} />;
  }

  // Unknown type — show label
  return (
    <div style={{
      fontSize: 10, padding: "6px 8px", borderRadius: 6,
      background: "var(--bg3)", border: "1px solid var(--line)",
      color: "var(--ink2)", fontFamily: "var(--font-mono)", marginTop: 6,
    }}>
      <span style={{ color: "var(--pri-lt)" }}>{type}</span>
      {artifact.title && <span> — {artifact.title}</span>}
    </div>
  );
}

function TableRenderer({ artifact }: { artifact: any }) {
  const { data, title } = artifact;
  if (!data || !Array.isArray(data) || data.length === 0) return null;
  const cols = Object.keys(data[0]);
  const rows = data.slice(0, 8);
  return (
    <div style={{ marginTop: 6, borderRadius: 8, overflow: "hidden", border: "1px solid var(--line)" }}>
      {title && (
        <div style={{
          fontSize: 9, color: "var(--ink3)", padding: "6px 8px",
          fontFamily: "var(--font-mono)", background: "var(--bg3)",
          borderBottom: "1px solid var(--line)",
        }}>
          {title}
        </div>
      )}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", fontSize: 10, borderCollapse: "collapse", fontFamily: "var(--font-mono)" }}>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c} style={{
                  textAlign: "left", padding: "5px 8px", color: "var(--ink3)",
                  borderBottom: "1px solid var(--line)", background: "var(--bg3)",
                  whiteSpace: "nowrap",
                }}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {cols.map((c) => (
                  <td key={c} style={{
                    padding: "4px 8px", color: "var(--ink2)",
                    borderBottom: "1px solid var(--line-lt)", whiteSpace: "nowrap",
                  }}>
                    {typeof row[c] === "number" ? row[c].toLocaleString() : String(row[c] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.length > 8 && (
        <div style={{ fontSize: 9, color: "var(--ink4)", padding: "4px 8px", fontFamily: "var(--font-mono)" }}>
          Showing 8 of {data.length} rows
        </div>
      )}
    </div>
  );
}

function ChartJSRenderer({ artifact }: { artifact: any }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const uid = useId();
  const { chartType, title, data, xKey, yKeys } = artifact;

  useEffect(() => {
    if (!canvasRef.current || !data || !Array.isArray(data) || data.length === 0) return;

    // Destroy previous chart
    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const labels = data.map((d: any) => d[xKey || Object.keys(d)[0]]);
    const keys = yKeys || Object.keys(data[0]).filter((k) => k !== (xKey || Object.keys(data[0])[0]));

    let config: any;

    if (chartType === "pie" || chartType === "doughnut") {
      config = {
        type: chartType === "doughnut" ? "doughnut" : "pie",
        data: {
          labels,
          datasets: [{
            data: data.map((d: any) => d[keys[0]] ?? d.value ?? 0),
            backgroundColor: COLORS.slice(0, data.length),
            borderWidth: 0,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { color: "rgba(255,255,255,0.6)", font: { size: 9 } } },
          },
        },
      };
    } else {
      // bar, line, area
      const type = chartType === "area" ? "line" : chartType === "line" ? "line" : "bar";
      config = {
        type,
        data: {
          labels,
          datasets: keys.map((key: string, i: number) => ({
            label: key,
            data: data.map((d: any) => d[key] ?? 0),
            backgroundColor: chartType === "area"
              ? COLORS[i % COLORS.length] + "40"
              : COLORS[i % COLORS.length],
            borderColor: COLORS[i % COLORS.length],
            borderWidth: type === "line" ? 2 : 0,
            fill: chartType === "area",
            tension: 0.3,
          })),
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: {
              ticks: { color: "rgba(255,255,255,0.5)", font: { size: 9 } },
              grid: { color: "rgba(255,255,255,0.06)" },
            },
            y: {
              ticks: { color: "rgba(255,255,255,0.5)", font: { size: 9 } },
              grid: { color: "rgba(255,255,255,0.06)" },
            },
          },
          plugins: {
            legend: { labels: { color: "rgba(255,255,255,0.6)", font: { size: 9 } } },
            tooltip: {
              backgroundColor: "rgba(20,20,30,0.95)",
              borderColor: "rgba(255,255,255,0.1)",
              borderWidth: 1,
            },
          },
        },
      };
    }

    chartRef.current = new Chart(canvasRef.current, config);

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [chartType, data, xKey, yKeys]);

  if (!data || !Array.isArray(data) || data.length === 0) {
    return (
      <div style={{ fontSize: 10, color: "var(--ink4)", padding: "6px 8px", marginTop: 6 }}>
        No chart data available
      </div>
    );
  }

  return (
    <div style={{
      marginTop: 6, borderRadius: 8, overflow: "hidden",
      background: "rgba(0,0,0,0.25)", border: "1px solid var(--line)",
      padding: 8,
    }}>
      {title && (
        <div style={{
          fontSize: 9, color: "var(--ink3)", marginBottom: 6,
          fontFamily: "var(--font-mono)", display: "flex", alignItems: "center", gap: 5,
        }}>
          <span style={{ color: "var(--pri-lt)" }}>◈</span> {title}
        </div>
      )}
      <div style={{ height: 180 }}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
