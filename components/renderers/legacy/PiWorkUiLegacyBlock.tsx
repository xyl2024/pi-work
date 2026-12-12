"use client";

import { useMemo, useState } from "react";
import {
  parseLegacyPiWorkUi,
  type LegacyPiWorkUiNode,
  type LegacyPiWorkUiTone,
  type LegacyPiWorkUiChartSeries,
} from "@/lib/shared/pi-work-ui-legacy";
import { piWorkUiReplyChoice, piWorkUiReplyConfirm } from "@/lib/shared/pi-work-ui";
import { useI18n } from "@/hooks/useI18n";
import type { PiWorkUiReplyHandler } from "../../chat/message-view/context";

interface Props {
  source: string;
  isStreaming?: boolean;
  onReply?: PiWorkUiReplyHandler;
}

const TONE_COLOR: Record<LegacyPiWorkUiTone, string> = {
  good: "var(--success)",
  warn: "var(--warning)",
  bad: "var(--error)",
  info: "var(--accent)",
  muted: "var(--text-muted)",
};

const TONE_BG: Record<LegacyPiWorkUiTone, string> = {
  good: "var(--success-bg)",
  warn: "var(--warning-bg)",
  bad: "var(--error-bg)",
  info: "var(--accent-soft)",
  muted: "var(--bg-subtle)",
};

const cardStyle: React.CSSProperties = {
  border: "1px solid var(--panel-border)",
  borderRadius: "var(--radius-md)",
  background: "var(--bg)",
  padding: "12px 14px",
  margin: "8px 0",
  overflow: "hidden",
};

const titleStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: "var(--text)",
  margin: "0 0 10px",
};

const mutedStyle: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };

const buttonBase: React.CSSProperties = {
  fontFamily: "inherit",
  fontSize: 13,
  borderRadius: "var(--radius-sm)",
  padding: "6px 12px",
  cursor: "pointer",
  border: "1px solid var(--panel-border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
};

export function PiWorkUiLegacyBlock({ source, isStreaming, onReply }: Props) {
  const [answered, setAnswered] = useState(false);
  const canReply = Boolean(onReply) && !isStreaming && !answered;
  const { t } = useI18n();
  const result = useMemo(() => parseLegacyPiWorkUi(source), [source]);

  if (
    isStreaming &&
    result.ok === false &&
    (result.error.reason === "empty" || result.error.reason === "invalidJson")
  ) {
    return (
      <div style={{ ...cardStyle, display: "grid", gap: 8 }} aria-busy="true">
        <div style={{ height: 10, width: "40%", borderRadius: "var(--radius-xs)", background: "var(--bg-subtle)" }} />
        <div style={{ height: 28, borderRadius: "var(--radius-sm)", background: "var(--bg-subtle)" }} />
        <div style={{ height: 28, width: "70%", borderRadius: "var(--radius-sm)", background: "var(--bg-subtle)" }} />
      </div>
    );
  }

  if (result.ok === false)
    return (
      <FallbackCard
        source={source}
        error={result.error}
        onReply={onReply?.send}
        canReply={canReply}
        onSent={() => setAnswered(true)}
      />
    );

  const rootTitle = result.root.kind === "stack" || result.root.kind === "row" ? result.root.title : null;
  return (
    <div style={cardStyle}>
      {rootTitle ? <div style={titleStyle}>{rootTitle}</div> : null}
      <NodeView node={result.root} canReply={canReply} onReply={onReply} onSent={() => setAnswered(true)} />
      {result.truncations.map((truncation, i) => (
        <div key={i} style={{ ...mutedStyle, marginTop: 6 }}>
          {t("Truncated: showing the first {n}", { n: truncation.limit })}
        </div>
      ))}
    </div>
  );
}

type NodeViewProps = {
  node: LegacyPiWorkUiNode;
  canReply: boolean;
  onReply?: PiWorkUiReplyHandler;
  onSent?: () => void;
};

function NodeView({ node, canReply, onReply, onSent }: NodeViewProps) {
  if (node.kind === "stack") {
    return (
      <div style={{ display: "grid", gap: 10 }}>
        {node.children.map((child, i) => (
          <NodeView key={i} node={child} canReply={canReply} onReply={onReply} onSent={onSent} />
        ))}
      </div>
    );
  }
  if (node.kind === "row") {
    return (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {node.children.map((child, i) => (
          <div key={i} style={{ flex: "1 1 140px", minWidth: 120 }}>
            <NodeView node={child} canReply={canReply} onReply={onReply} onSent={onSent} />
          </div>
        ))}
      </div>
    );
  }
  if (node.kind === "text") {
    return (
      <div
        style={{
          fontSize: 13,
          color: node.tone === "muted" ? "var(--text-muted)" : "var(--text)",
          whiteSpace: "pre-wrap",
        }}
      >
        {node.text}
      </div>
    );
  }
  if (node.kind === "metric") return <MetricView node={node} />;
  if (node.kind === "chart") return <ChartView node={node} />;
  if (node.kind === "compare") return <CompareView node={node} />;
  if (node.kind === "steps") return <StepsView node={node} />;
  if (node.kind === "callout") {
    return (
      <div
        style={{
          borderLeft: `3px solid ${TONE_COLOR[node.tone]}`,
          background: TONE_BG[node.tone],
          borderRadius: "var(--radius-sm)",
          padding: "8px 10px",
          fontSize: 13,
          whiteSpace: "pre-wrap",
        }}
      >
        {node.text}
      </div>
    );
  }
  if (node.kind === "options") return <OptionsView node={node} canReply={canReply} onReply={onReply} />;
  if (node.kind === "confirm") return <ConfirmView node={node} canReply={canReply} onReply={onReply} />;
  return null;
}

function MetricView({ node }: { node: Extract<LegacyPiWorkUiNode, { kind: "metric" }> }) {
  return (
    <div>
      <div style={mutedStyle}>{node.label}</div>
      <div style={{ fontSize: 20, fontWeight: 650, color: node.tone ? TONE_COLOR[node.tone] : "var(--text)" }}>
        {node.value}
      </div>
      {node.caption ? <div style={{ ...mutedStyle, marginTop: 2 }}>{node.caption}</div> : null}
    </div>
  );
}

const chartTransition = "opacity 100ms var(--ease-standard)";

function dimOpacity(selected: number | null, index: number): number {
  return selected !== null && selected !== index ? 0.25 : 1;
}

type TipAnchor = { leftPercent: number; topPercent: number };

function tipPosition({ leftPercent, topPercent }: TipAnchor): React.CSSProperties {
  const horizontal = leftPercent < 24 ? "start" : leftPercent > 76 ? "end" : "center";
  const vertical = topPercent < 34 ? "below" : "above";
  const translateX = horizontal === "center" ? "-50%" : "0";
  const translateY = vertical === "above" ? "-100%" : "0";
  return {
    top: `${Math.min(100, Math.max(0, topPercent))}%`,
    ...(horizontal === "end" ? { right: 0 } : horizontal === "start" ? { left: 0 } : { left: `${leftPercent}%` }),
    transform: `translate(${translateX}, ${translateY}) translateY(${vertical === "above" ? -6 : 6}px)`,
  };
}

function pointTopPercent(
  index: number,
  series: LegacyPiWorkUiChartSeries[],
  min: number,
  max: number,
  height: number,
  padding: number,
): number {
  const values = series.map((s) => s.values[index]).filter((v): v is number => v !== null && v !== undefined);
  if (values.length === 0) return 0.5;
  const range = max - min || 1;
  const y = height - padding - ((Math.max(...values) - min) / range) * (height - padding * 2);
  return y / height;
}

function ChartTip({
  categories,
  series,
  unit,
  index,
  anchor,
}: {
  categories: string[];
  series: LegacyPiWorkUiChartSeries[];
  unit: string | null;
  index: number;
  anchor: TipAnchor;
}) {
  const category = categories[index] ?? `#${index + 1}`;
  return (
    <div
      style={{
        position: "absolute",
        ...tipPosition(anchor),
        maxWidth: "100%",
        background: "var(--bg-elevated)",
        boxShadow: "var(--elevation-prominent)",
        borderRadius: "var(--radius-sm)",
        padding: "5px 9px",
        fontSize: 12,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        pointerEvents: "none",
        zIndex: 2,
      }}
    >
      <div style={{ color: "var(--text-muted)", marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis" }}>
        {category}
      </div>
      {series.map((s, si) => {
        const v = s.values[index];
        if (v === null || v === undefined) return null;
        return (
          <div key={si} style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
            {s.name ? <span style={{ color: "var(--text-muted)" }}>{s.name}</span> : null}
            <span style={{ color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>
              {new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v)}
              {unit ? unit : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ChartView({ node }: { node: Extract<LegacyPiWorkUiNode, { kind: "chart" }> }) {
  const palette = ["var(--accent)", "var(--success)", "var(--warning)", "#9a5cf5", "#e64980", "var(--text-muted)"];
  const categories = node.categories;
  const series = node.series.filter((s) => s.values.length > 0);
  const caption = node.caption ?? (node.unit ? node.unit : null);
  const [active, setActive] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const selected = hovered ?? active;
  const toggle = (index: number) => setActive((prev) => (prev === index ? null : index));

  if (node.chartKind === "donut" && series.length > 0) {
    const values = series[0].values.map((v) => (v === null ? 0 : Math.abs(v)));
    const total = values.reduce((a, b) => a + b, 0);
    const size = 120;
    const stroke = 16;
    const radius = (size - stroke) / 2;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const segments = values.map((value, i) => {
      const fraction = total > 0 ? value / total : 0;
      const seg = { fraction, color: palette[i % palette.length], offset };
      offset += fraction * circumference;
      return seg;
    });
    return (
      <ChartShell caption={caption}>
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ position: "relative" }}>
            <svg width={size} height={size} role="img" style={{ display: "block" }}>
              <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke="var(--bg-subtle)"
                  strokeWidth={stroke}
                />
                {segments.map((seg, i) => (
                  <circle
                    key={i}
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={stroke}
                    strokeDasharray={`${seg.fraction * circumference} ${circumference}`}
                    strokeDashoffset={-seg.offset}
                    style={{ opacity: dimOpacity(selected, i), transition: chartTransition, cursor: "pointer" }}
                    onClick={() => toggle(i)}
                    onMouseEnter={() => setHovered(i)}
                    onMouseLeave={() => setHovered(null)}
                  />
                ))}
              </g>
            </svg>
            {selected !== null ? (
              <ChartTip
                categories={categories}
                series={series}
                unit={node.unit}
                index={selected}
                anchor={{ leftPercent: 50, topPercent: 100 }}
              />
            ) : null}
          </div>
          <div style={{ display: "grid", gap: 4 }}>
            {categories.map((label, i) => (
              <LegendItem
                key={i}
                color={palette[i % palette.length]}
                label={label}
                value={values[i]}
                dim={dimOpacity(selected, i)}
              />
            ))}
          </div>
        </div>
      </ChartShell>
    );
  }

  if (node.chartKind === "line") {
    const width = 320;
    const height = 120;
    const padding = 6;
    const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
    const max = Math.max(...all, 0);
    const min = Math.min(...all, 0);
    const range = max - min || 1;
    const count = Math.max(categories.length, 1);
    const x = (i: number) => padding + (i * (width - padding * 2)) / Math.max(count - 1, 1);
    const y = (v: number) => height - padding - ((v - min) / range) * (height - padding * 2);
    return (
      <ChartShell caption={caption}>
        <div style={{ position: "relative" }}>
          <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img" style={{ display: "block" }}>
            {series.map((s, si) => (
              <g key={si} style={{ transition: chartTransition }}>
                <polyline
                  fill="none"
                  stroke={palette[si % palette.length]}
                  strokeWidth={2}
                  opacity={selected !== null ? 0.35 : 1}
                  points={s.values
                    .map((v, i) => (v === null ? "" : `${x(i)},${y(v)}`))
                    .filter(Boolean)
                    .join(" ")}
                />
                {s.values.map((v, i) =>
                  v === null ? null : (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(v)}
                      r={selected === i ? 4 : 2.5}
                      fill={palette[si % palette.length]}
                      style={{ opacity: dimOpacity(selected, i), transition: chartTransition }}
                    />
                  ),
                )}
              </g>
            ))}
          </svg>
          {selected !== null ? (
            <>
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: `${(selected / Math.max(categories.length - 1, 1)) * 100 * ((width - padding * 2) / width) + (padding / width) * 100}%`,
                  width: 1,
                  background: "var(--panel-border)",
                  pointerEvents: "none",
                }}
              />
              <ChartTip
                categories={categories}
                series={series}
                unit={node.unit}
                index={selected}
                anchor={{
                  leftPercent: (selected / Math.max(categories.length - 1, 1)) * 100,
                  topPercent: pointTopPercent(selected, series, min, max, height, padding) * 100,
                }}
              />
            </>
          ) : null}
          <div style={{ position: "absolute", inset: 0, display: "flex" }}>
            {categories.map((_, i) => (
              <div
                key={i}
                style={{ flex: 1, cursor: "pointer" }}
                onClick={() => toggle(i)}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
              />
            ))}
          </div>
        </div>
        <CategoryRow categories={categories} />
      </ChartShell>
    );
  }

  const max = Math.max(...series.flatMap((s) => s.values.filter((v): v is number => v !== null)), 0) || 1;
  const isHbar = node.chartKind === "hbar";
  return (
    <ChartShell caption={caption}>
      <div style={{ display: "grid", gap: isHbar ? 6 : 0, position: "relative" }}>
        {selected !== null ? (
          <ChartTip
            categories={categories}
            series={series}
            unit={node.unit}
            index={selected}
            anchor={{
              leftPercent: isHbar ? 55 : ((selected + 0.5) / Math.max(categories.length, 1)) * 100,
              topPercent: 0,
            }}
          />
        ) : null}
        {isHbar ? (
          categories.map((label, i) => (
            <div
              key={i}
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(48px, auto) 1fr",
                alignItems: "center",
                gap: 8,
                cursor: "pointer",
              }}
              onClick={() => toggle(i)}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
            >
              <span
                style={{
                  ...mutedStyle,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  transition: chartTransition,
                  opacity: dimOpacity(selected, i),
                }}
              >
                {label}
              </span>
              <div style={{ display: "flex", gap: 3 }}>
                {series.map((s, si) => {
                  const v = s.values[i];
                  if (v === null || v === undefined) return null;
                  return (
                    <div
                      key={si}
                      style={{
                        height: 12,
                        borderRadius: "var(--radius-xs)",
                        background: palette[si % palette.length],
                        width: `${(Math.abs(v) / max) * 100}%`,
                        transition: chartTransition,
                        opacity: dimOpacity(selected, i),
                      }}
                    />
                  );
                })}
              </div>
            </div>
          ))
        ) : (
          <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 110 }}>
            {categories.map((label, i) => (
              <div
                key={i}
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 4,
                  height: "100%",
                  justifyContent: "flex-end",
                  cursor: "pointer",
                }}
                onClick={() => toggle(i)}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-end",
                    gap: 2,
                    height: "100%",
                    width: "100%",
                    justifyContent: "center",
                  }}
                >
                  {series.map((s, si) => {
                    const v = s.values[i];
                    if (v === null || v === undefined) return null;
                    return (
                      <div
                        key={si}
                        style={{
                          width: Math.max(8, 100 / series.length - 4),
                          height: `${(Math.abs(v) / max) * 100}%`,
                          minHeight: 2,
                          borderRadius: "var(--radius-xs) var(--radius-xs) 0 0",
                          background: palette[si % palette.length],
                          transition: chartTransition,
                          opacity: dimOpacity(selected, i),
                        }}
                      />
                    );
                  })}
                </div>
                <span
                  style={{ ...mutedStyle, fontSize: 11, transition: chartTransition, opacity: dimOpacity(selected, i) }}
                >
                  {label}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      {series.some((s) => s.name) ? (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
          {series.map((s, si) =>
            s.name ? <LegendItem key={si} color={palette[si % palette.length]} label={s.name} /> : null,
          )}
        </div>
      ) : null}
    </ChartShell>
  );
}

function LegendItem({ color, label, value, dim }: { color: string; label: string; value?: number; dim?: number }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        fontSize: 12,
        color: "var(--text-muted)",
        transition: chartTransition,
        opacity: dim ?? 1,
      }}
    >
      <span style={{ width: 8, height: 8, borderRadius: "var(--radius-xs)", background: color, flex: "none" }} />
      <span>{label}</span>
      {value !== undefined ? (
        <span style={{ color: "var(--text)" }}>
          {new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)}
        </span>
      ) : null}
    </div>
  );
}

function CategoryRow({ categories }: { categories: string[] }) {
  if (categories.length === 0) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 2 }}>
      <span style={mutedStyle}>{categories[0]}</span>
      {categories.length > 2 ? <span style={mutedStyle}>{categories[Math.floor(categories.length / 2)]}</span> : null}
      <span style={mutedStyle}>{categories[categories.length - 1]}</span>
    </div>
  );
}

function ChartShell({ caption, children }: { caption: string | null; children: React.ReactNode }) {
  return (
    <div>
      {children}
      {caption ? <div style={{ ...mutedStyle, marginTop: 4 }}>{caption}</div> : null}
    </div>
  );
}

function CompareView({ node }: { node: Extract<LegacyPiWorkUiNode, { kind: "compare" }> }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${node.items.length}, minmax(0, 1fr))`, gap: 10 }}>
      {node.items.map((item, i) => (
        <div
          key={i}
          style={{ border: "1px solid var(--panel-border)", borderRadius: "var(--radius-sm)", padding: "8px 10px" }}
        >
          <div
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 6 }}
          >
            <span style={{ fontSize: 13, fontWeight: 600 }}>{item.title}</span>
            {item.badge ? (
              <span
                style={{
                  ...mutedStyle,
                  fontSize: 11,
                  background: "var(--bg-subtle)",
                  borderRadius: "var(--radius-xs)",
                  padding: "1px 6px",
                }}
              >
                {item.badge}
              </span>
            ) : null}
          </div>
          <div style={{ display: "grid", gap: 4 }}>
            {item.rows.map(([label, value], j) => (
              <div key={j} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12 }}>
                <span style={{ color: "var(--text-muted)" }}>{label}</span>
                <span style={{ color: "var(--text)", textAlign: "right" }}>{value}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const STEP_DOT: Record<string, { color: string; fill: string }> = {
  done: { color: "var(--success)", fill: "var(--success)" },
  current: { color: "var(--accent)", fill: "var(--accent)" },
  todo: { color: "var(--text-muted)", fill: "transparent" },
  failed: { color: "var(--error)", fill: "var(--error)" },
};

function StepsView({ node }: { node: Extract<LegacyPiWorkUiNode, { kind: "steps" }> }) {
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {node.items.map((item, i) => {
        const dot = STEP_DOT[item.status];
        return (
          <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "var(--radius-circle)",
                border: `2px solid ${dot.color}`,
                background: dot.fill,
                flex: "none",
                marginTop: 4,
              }}
            />
            <div>
              <div style={{ fontSize: 13, color: item.status === "todo" ? "var(--text-muted)" : "var(--text)" }}>
                {item.label}
              </div>
              {item.detail ? <div style={{ ...mutedStyle, marginTop: 1 }}>{item.detail}</div> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function OptionsView({
  node,
  canReply,
  onReply,
}: NodeViewProps & { node: Extract<LegacyPiWorkUiNode, { kind: "options" }> }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [freetext, setFreetext] = useState("");
  const canTap = canReply && Boolean(onReply);

  const choiceText = (labels: string[]) =>
    piWorkUiReplyChoice({
      title: null,
      labels,
      freetext: node.freetext ? freetext : null,
    });

  const fill = () => {
    if (!onReply) return;
    const labels = [...selected].sort((a, b) => a - b).map((i) => node.options[i].label);
    if (!labels.length && !freetext.trim()) return;
    onReply.fill(choiceText(labels));
    setSelected(new Set());
    setFreetext("");
  };

  const toggle = (i: number) => {
    if (!node.multi) {
      onReply?.fill(choiceText([node.options[i].label]));
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (prev.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };

  return (
    <div style={{ display: "grid", gap: 6 }}>
      {node.options.map((option, i) => {
        const active = selected.has(i);
        return (
          <button
            key={i}
            disabled={!canTap}
            onClick={() => toggle(i)}
            style={{
              ...buttonBase,
              display: "block",
              width: "100%",
              textAlign: "left",
              ...(active ? { background: "var(--accent-soft)", border: "1px solid var(--accent)" } : {}),
              ...(!canTap ? { cursor: "default", opacity: 0.7 } : {}),
            }}
          >
            <span>{option.label}</span>
            {option.description ? (
              <span style={{ display: "block", fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                {option.description}
              </span>
            ) : null}
          </button>
        );
      })}
      {node.freetext && canTap ? (
        <input
          value={freetext}
          onChange={(e) => setFreetext(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") fill();
          }}
          placeholder={t("Other")}
          style={{
            ...buttonBase,
            width: "100%",
            boxSizing: "border-box",
            background: "var(--bg)",
          }}
        />
      ) : null}
      {node.multi && canTap ? (
        <button
          onClick={fill}
          style={{ ...buttonBase, border: "1px solid var(--accent)", color: "var(--accent)", justifySelf: "start" }}
        >
          {t("Confirm")}
        </button>
      ) : null}
    </div>
  );
}

function ConfirmView({
  node,
  canReply,
  onReply,
}: NodeViewProps & { node: Extract<LegacyPiWorkUiNode, { kind: "confirm" }> }) {
  const { t } = useI18n();
  const canTap = canReply && Boolean(onReply);
  const confirmLabel = node.confirmLabel ?? t("Confirm");
  const cancelLabel = node.cancelLabel ?? t("Cancel");

  const fill = (confirmed: boolean) => {
    if (!onReply) return;
    onReply.fill(
      piWorkUiReplyConfirm({
        title: null,
        confirmed,
        label: confirmed ? confirmLabel : cancelLabel,
        defaultLabel: confirmed ? t("Confirm") : t("Cancel"),
      }),
    );
  };

  return (
    <div style={{ display: "flex", gap: 8 }}>
      <button
        disabled={!canTap}
        onClick={() => fill(true)}
        style={{
          ...buttonBase,
          border: "1px solid var(--accent)",
          color: "var(--accent)",
          ...(!canTap ? { cursor: "default", opacity: 0.7 } : {}),
        }}
      >
        {confirmLabel}
      </button>
      <button
        disabled={!canTap}
        onClick={() => fill(false)}
        style={{ ...buttonBase, ...(!canTap ? { cursor: "default", opacity: 0.7 } : {}) }}
      >
        {cancelLabel}
      </button>
    </div>
  );
}

type FallbackErrorReason = "empty" | "tooLarge" | "invalidJson" | "tooDeep" | "schema" | "unknownType";

function errorText(
  reason: FallbackErrorReason,
  detail: { type?: string; path?: string },
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (reason) {
    case "empty":
      return t("This view is empty");
    case "tooLarge":
      return t("This block is too large to display");
    case "invalidJson":
      return t("This view is malformed");
    case "unknownType":
      return t("Unknown view type {type}", { type: detail.type ?? "" });
    default:
      return t("Invalid value at {path}", { path: detail.path ?? "" });
  }
}

function FallbackCard({
  source,
  error,
  onReply,
  canReply,
  onSent,
}: {
  source: string;
  error: { reason: FallbackErrorReason; path?: string };
  onReply?: (text: string) => void;
  canReply: boolean;
  onSent?: () => void;
}) {
  const { t } = useI18n();
  const detail = "path" in error ? { path: error.path, type: (error as { type?: string }).type } : {};
  if (error.reason === "empty" && !source.trim()) {
    return <div style={{ ...cardStyle, ...mutedStyle }}>{t("This view is empty")}</div>;
  }
  return (
    <div style={cardStyle}>
      <div style={{ ...mutedStyle, marginBottom: 6 }}>{t("This view is malformed")}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
        <span style={{ color: "var(--error)", fontSize: 12 }}>{errorText(error.reason, detail, t)}</span>
        {onReply && canReply ? (
          <button
            onClick={() => {
              onReply(
                t("The previous pi-work-ui view could not be displayed: {error}. Please fix and resend.", {
                  error: errorText(error.reason, detail, t),
                }),
              );
              onSent?.();
            }}
            style={{
              ...buttonBase,
              border: "1px solid var(--accent)",
              color: "var(--accent)",
              padding: "3px 10px",
              fontSize: 12,
            }}
          >
            {t("Ask it to resend")}
          </button>
        ) : null}
      </div>
      <pre
        style={{
          margin: 0,
          padding: "8px 10px",
          background: "var(--bg-panel)",
          border: "1px solid var(--panel-border)",
          borderRadius: "var(--radius-sm)",
          fontFamily: "var(--font-mono)",
          fontSize: 12,
          overflow: "auto",
          maxHeight: 240,
        }}
      >
        {source}
      </pre>
    </div>
  );
}
