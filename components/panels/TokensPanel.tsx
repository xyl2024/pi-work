"use client";

import { useEffect, useMemo, useRef } from "react";
import type * as echarts from "echarts";
import { useI18n } from "@/hooks/useI18n";
import { useContainerWidth } from "@/hooks/useContainerWidth";
import { useFormatCurrency } from "@/hooks/useFormatCurrency";
import { EchartsChart } from "@/components/renderers/EchartsChart";
import { useTheme } from "@/hooks/useTheme";
import { usePanelEscapeGuard } from "@/hooks/usePanelEscapeGuard";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewChip } from "@/components/main-view/MainViewChip";
import { MainViewSelect } from "@/components/main-view/MainViewSelect";
import { MainViewState } from "@/components/main-view/MainViewState";
import { MainViewBackProvider } from "./MainViewBackButton";
import {
  openTokens,
  reloadTokens,
  setTokensCategoryMetric,
  setTokensCwd,
  setTokensRange,
  useTokensPanel,
  type TokenCategoryMetric,
} from "@/lib/client/tokens-panel";
import type { Range, SummaryBucket } from "@/lib/shared/token-audit-types";
import { resolveMainViewLayout } from "@/lib/shared/main-view-layout";

const RANGES: Range[] = ["today", "7d", "30d", "all"];

const modelLabelKey = (bucket: SummaryBucket): string => bucket.key;

function fmtNum(n: number, locale: "en" | "zh" = "en"): string {
  if (locale === "zh" && n >= 100_000_000) return `${(n / 100_000_000).toFixed(2)}亿`;
  if (locale === "en" && n >= 1_048_576) return `${(n / 1_048_576).toFixed(2)}M`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)}k`;
  return String(Math.round(n));
}

function fmtPct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function fmtHour(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:00`;
}

function fmtMonthDay(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function fmtDayKey(key: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], 0, 0, 0, 0).getTime();
}

const DAY_MS = 86_400_000;

function zeroPadDaySeries(fromTs: number, toTs: number, raw: SummaryBucket[]): SummaryBucket[] {
  if (!Number.isFinite(fromTs) || !Number.isFinite(toTs) || toTs < fromTs) return [];
  const byTs = new Map<number, SummaryBucket>();
  for (const b of raw) {
    const ts = fmtDayKey(b.key);
    if (ts !== null) byTs.set(ts, b);
  }
  const start = new Date(fromTs);
  start.setHours(0, 0, 0, 0);
  const startMs = start.getTime();
  const out: SummaryBucket[] = [];
  for (let t = startMs; t <= toTs; t += DAY_MS) {
    const hit = byTs.get(t);
    if (hit) {
      out.push(hit);
    } else {
      const d = new Date(t);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      out.push({
        key,
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costTotal: 0,
        durationMs: 0,
        firstAt: 0,
        lastAt: 0,
      });
    }
  }
  return out;
}

const PALETTE = ["#5470c6", "#91cc75", "#fac858", "#ee6666", "#73c0de", "#3ba272", "#fc8452", "#9a60b4"];

function paletteColor(i: number): string {
  return PALETTE[i % PALETTE.length];
}

function useChartTheme() {
  const { preset, isDark } = useTheme();
  return useMemo(() => {
    void preset;
    if (typeof document === "undefined") {
      return isDark
        ? { text: "#d4d4d4", axis: "#666", tooltipBg: "rgba(40,40,40,0.92)", emptyCell: "#2a2f35", accent: "#60a5fa" }
        : { text: "#333", axis: "#bbb", tooltipBg: "rgba(255,255,255,0.95)", emptyCell: "#f1f3f5", accent: "#2563eb" };
    }
    const cs = getComputedStyle(document.documentElement);
    const text = cs.getPropertyValue("--text").trim() || (isDark ? "#d4d4d4" : "#333");
    const axis = cs.getPropertyValue("--border").trim() || (isDark ? "#666" : "#ddd");
    const tooltipBg = isDark ? "rgba(40,40,40,0.92)" : "rgba(255,255,255,0.96)";
    const emptyCell = isDark ? "#2a2f35" : "#f1f3f5";
    const accent = cs.getPropertyValue("--accent").trim() || (isDark ? "#60a5fa" : "#2563eb");
    return { text, axis, tooltipBg, emptyCell, accent };
  }, [preset, isDark]);
}

export function TokensPanel({ onExit, visible = true }: { onExit?: () => void; visible?: boolean } = {}) {
  const { t } = useI18n();
  const { view } = useTokensPanel();
  const { range, cwdFilter, cwds, categoryMetric, time, model, heatmap, loadError } = view;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { width } = useContainerWidth<HTMLDivElement>(containerRef);
  const layout = resolveMainViewLayout(width);

  useEffect(() => {
    openTokens();
  }, []);

  usePanelEscapeGuard(containerRef, () => onExit?.(), visible);

  useEffect(() => {
    if (!visible) return;
    const element = containerRef.current;
    if (element && !element.contains(document.activeElement)) element.focus({ preventScroll: true });
  }, [visible]);

  const chartsReady = time !== null && model !== null && heatmap !== null;
  const loading = !chartsReady && loadError === null;

  return (
    <MainViewBackProvider onBack={onExit ?? null}>
      <MainViewContainer containerRef={containerRef} tabIndex={-1} style={{ outline: "none" }}>
        <MainViewHeader
          title={t("Token audit")}
          chips={
            <>
              {RANGES.map((item) => (
                <MainViewChip
                  key={item}
                  active={range === item}
                  onClick={() => setTokensRange(item)}
                  label={rangeLabel(item, t)}
                />
              ))}
              <MainViewSelect
                label={t("Filter by cwd")}
                value={cwdFilter ?? ""}
                onChange={(value) => setTokensCwd(value === "" ? null : value)}
                options={[{ value: "", label: t("All cwds") }, ...cwds.map((cwd) => ({ value: cwd, label: cwd }))]}
              />
            </>
          }
        />
        <div
          data-scroll-wide
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: "12px 16px 20px",
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          {loadError !== null && <MainViewState phase="error" errorMessage={loadError} onRetry={reloadTokens} />}
          {loading && <MainViewState phase="loading" skeletonRows={6} />}
          {chartsReady && (
            <>
              <KpiStrip totals={time.totals} />

              <ChartCard>
                <CostOverTimeChart range={range} buckets={time.buckets} />
              </ChartCard>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: layout === "split" ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)",
                  gap: 12,
                }}
              >
                <ChartCard>
                  <TokenHeatmapChart buckets={heatmap.buckets} />
                </ChartCard>
                <ChartCard
                  headerRight={<CostMetricToggle metric={categoryMetric} onChange={setTokensCategoryMetric} />}
                >
                  <CostByCategoryChart
                    buckets={model.buckets}
                    totalCost={model.totals.costTotal}
                    metric={categoryMetric}
                    labelKey={modelLabelKey}
                    unknownLabel={t("Unknown")}
                  />
                </ChartCard>
              </div>
            </>
          )}
        </div>
      </MainViewContainer>
    </MainViewBackProvider>
  );
}

function rangeLabel(r: Range, t: (k: string) => string): string {
  if (r === "today") return t("Today");
  if (r === "7d") return t("Last 7 days");
  if (r === "30d") return t("Last 30 days");
  return t("All time");
}

interface KpiStripProps {
  totals: SummaryBucket;
}

function KpiStrip({ totals }: KpiStripProps) {
  const { t, locale } = useI18n();
  const { formatCost } = useFormatCurrency();
  const totalTokens = totals.inputTokens + totals.outputTokens + totals.cacheReadTokens + totals.cacheWriteTokens;
  const hitDenom = totals.inputTokens + totals.cacheReadTokens;
  const hitRate = hitDenom > 0 ? totals.cacheReadTokens / hitDenom : null;
  return (
    <div style={kpiGridStyle}>
      <KpiCard label={t("Total cost")} value={formatCost(totals.costTotal)} accent />
      <KpiCard
        label={t("Calls")}
        value={fmtNum(totals.calls, locale)}
        sub={totals.calls > 0 ? `${totals.calls} ${t("audit")}` : undefined}
      />
      <KpiCard label={t("Total tokens")} value={fmtNum(totalTokens, locale)} sub={t("incl. cache")} />
      <KpiCard
        label={t("Cache hit rate")}
        value={hitRate === null ? "—" : fmtPct(hitRate)}
        sub={hitRate !== null ? fmtNum(totals.cacheReadTokens, locale) : undefined}
      />
    </div>
  );
}

const kpiGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: 8,
};

function KpiCard({
  label,
  value,
  sub,
  accent,
  warn,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
  warn?: boolean;
}) {
  const color = warn ? "var(--error)" : accent ? "var(--accent)" : "var(--text)";
  return (
    <div
      style={{
        background: "transparent",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        padding: "10px 12px",
        display: "flex",
        flexDirection: "column",
        gap: 2,
        minHeight: 64,
      }}
    >
      <span style={{ fontSize: 16, fontWeight: 600, color, fontFamily: "var(--font-mono)", lineHeight: 1.2 }}>
        {value}
      </span>
      <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{label}</span>
      {sub && <span style={{ fontSize: 9, color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>{sub}</span>}
    </div>
  );
}

function ChartCard({
  title,
  headerRight,
  children,
}: {
  title?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        background: "transparent",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        padding: "8px 10px 6px",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        minWidth: 0,
      }}
    >
      {(title || headerRight) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            minHeight: title ? undefined : 20,
          }}
        >
          {title ? (
            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", letterSpacing: 0.2 }}>{title}</div>
          ) : (
            <span />
          )}
          {headerRight}
        </div>
      )}
      {children}
    </div>
  );
}

function padTimeBuckets(range: Range, raw: SummaryBucket[]): { ts: number; b: SummaryBucket }[] {
  if (range === "today") {
    const parsed = raw
      .map((b) => {
        const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(b.key);
        if (!m) return null;
        const ts = new Date(+m[1], +m[2] - 1, +m[3], +m[4], 0, 0, 0).getTime();
        return { ts, b };
      })
      .filter((x): x is { ts: number; b: SummaryBucket } => x !== null);
    parsed.sort((a, b) => a.ts - b.ts);
    return parsed;
  }
  const parsed = raw
    .map((b) => {
      const ts = fmtDayKey(b.key);
      if (ts === null) return null;
      return { ts, b };
    })
    .filter((x): x is { ts: number; b: SummaryBucket } => x !== null);
  parsed.sort((a, b) => a.ts - b.ts);
  const now = Date.now();
  let fromTs: number;
  if (range === "7d") fromTs = now - 7 * DAY_MS;
  else if (range === "30d") fromTs = now - 30 * DAY_MS;
  else {
    if (parsed.length === 0) return [];
    fromTs = parsed[0].ts;
  }
  return zeroPadDaySeries(fromTs, now, raw).map((b) => {
    const ts = fmtDayKey(b.key) ?? 0;
    return { ts, b };
  });
}

function TokenHeatmapChart({ buckets }: { buckets: SummaryBucket[] }) {
  const { t } = useI18n();
  const theme = useChartTheme();
  const { formatCost } = useFormatCurrency();
  const option = useMemo<echarts.EChartsCoreOption>(() => {
    const now = new Date();
    const from = new Date(now.getTime() - 29 * DAY_MS);
    const dayKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
    const data: Array<{ value: [string, number]; calls: number; cost: number }> = [];
    const cursor = new Date(from);
    for (let i = 0; i < 30; i += 1) {
      const date = dayKey(cursor);
      const bucket = byKey.get(date);
      const tokens = bucket
        ? bucket.inputTokens + bucket.outputTokens + bucket.cacheReadTokens + bucket.cacheWriteTokens
        : 0;
      data.push({ value: [date, tokens], calls: bucket?.calls ?? 0, cost: bucket?.costTotal ?? 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
    const max = Math.max(1, ...data.map((item) => item.value[1]));
    return {
      animation: false,
      tooltip: {
        formatter: ((p: unknown): string => {
          const pp = p as { data?: { value?: [string, number]; calls?: number; cost?: number } };
          const [date, tokens] = pp.data?.value ?? ["", 0];
          return (
            `${date}<br/>${t("Token count")}: ${fmtNum(tokens)}<br/>` +
            `${t("Calls")}: ${pp.data?.calls ?? 0} (${t("Total cost")}: ${formatCost(pp.data?.cost ?? 0)})`
          );
        }) as never,
        backgroundColor: theme.tooltipBg,
        borderColor: theme.axis,
        textStyle: { color: theme.text, fontSize: 11 },
      },
      visualMap: {
        min: 0,
        max,
        calculable: false,
        orient: "horizontal",
        left: "center",
        bottom: -8,
        itemWidth: 10,
        itemHeight: 90,
        textStyle: { color: theme.text, fontSize: 10 },
        inRange: { color: [theme.emptyCell, theme.accent] },
      },
      calendar: {
        range: [dayKey(from), dayKey(now)],
        top: 38,
        left: 30,
        right: 12,
        cellSize: [12, 16],
        splitLine: { show: false },
        itemStyle: { color: theme.emptyCell, borderWidth: 2, borderColor: theme.tooltipBg },
        yearLabel: { show: false },
        monthLabel: { color: theme.text, fontSize: 10 },
        dayLabel: { color: theme.text, fontSize: 9 },
      },
      series: [{ type: "heatmap", coordinateSystem: "calendar", data }],
    };
  }, [buckets, formatCost, t, theme]);
  return <EchartsChart option={option} height={190} ariaLabel={t("Token heatmap")} />;
}

function CostOverTimeChart({ range, buckets }: { range: Range; buckets: SummaryBucket[] }) {
  const { t } = useI18n();
  const theme = useChartTheme();
  const series = useMemo(() => padTimeBuckets(range, buckets), [range, buckets]);
  const option = useMemo<echarts.EChartsCoreOption>(() => {
    const xs = series.map((p) => (range === "today" ? fmtHour(p.ts) : fmtMonthDay(p.ts)));
    const costs = series.map((p) => +p.b.costTotal.toFixed(4));
    const calls = series.map((p) => p.b.calls);
    const tokens = series.map((p) => p.b.inputTokens + p.b.outputTokens + p.b.cacheReadTokens + p.b.cacheWriteTokens);
    return {
      animation: false,
      grid: { left: 24, right: 24, top: 18, bottom: 22 },
      tooltip: {
        trigger: "axis",
        backgroundColor: theme.tooltipBg,
        borderColor: theme.axis,
        textStyle: { color: theme.text, fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: xs,
        axisLine: { lineStyle: { color: theme.axis } },
        axisLabel: {
          color: theme.text,
          fontSize: 10,
          fontFamily: "var(--font-mono)",
          interval: range === "today" ? 2 : "auto",
        },
      },
      yAxis: [
        {
          type: "value",
          name: "",
          axisLabel: { show: false },
          splitLine: { lineStyle: { color: theme.axis, type: "dashed", opacity: 0.4 } },
        },
        {
          type: "value",
          name: "",
          axisLabel: { show: false },
          splitLine: { show: false },
        },
        {
          type: "value",
          name: "",
          position: "right",
          offset: 36,
          axisLabel: { show: false },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: t("Cost"),
          type: "line",
          data: costs,
          smooth: true,
          symbol: "circle",
          symbolSize: 4,
          lineStyle: { width: 2 },
          areaStyle: { opacity: 0.18 },
          color: PALETTE[0],
        },
        {
          name: t("Calls"),
          type: "bar",
          yAxisIndex: 1,
          data: calls,
          barWidth: "40%",
          itemStyle: { color: PALETTE[1], opacity: 0.55 },
        },
        {
          name: t("Token count"),
          type: "line",
          yAxisIndex: 2,
          data: tokens,
          smooth: true,
          symbol: "circle",
          symbolSize: 4,
          lineStyle: { width: 2 },
          color: PALETTE[2],
        },
      ],
    };
  }, [series, theme, t, range]);
  return <EchartsChart option={option} height={220} ariaLabel={t("Trend")} />;
}

const bucketTokens = (b: SummaryBucket): number =>
  b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens;

function CostMetricToggle({
  metric,
  onChange,
}: {
  metric: TokenCategoryMetric;
  onChange: (m: TokenCategoryMetric) => void;
}) {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", gap: 4 }}>
      <MetricChip active={metric === "cost"} onClick={() => onChange("cost")} label={t("Cost")} />
      <MetricChip active={metric === "tokens"} onClick={() => onChange("tokens")} label={t("Token count")} />
    </div>
  );
}

function MetricChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        fontSize: 10,
        fontWeight: 600,
        padding: "2px 8px",
        borderRadius: "var(--radius-xs)",
        border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
        background: active ? "var(--bg-selected)" : "transparent",
        color: active ? "var(--accent)" : "var(--text-muted)",
        cursor: "pointer",
        fontFamily: "var(--font-mono)",
        transition: "all var(--dur-fast) var(--ease-standard)",
      }}
    >
      {label}
    </button>
  );
}

function CostByCategoryChart({
  buckets,
  totalCost,
  metric,
  labelKey,
  unknownLabel,
}: {
  buckets: SummaryBucket[];
  totalCost: number;
  metric: TokenCategoryMetric;
  labelKey: (b: SummaryBucket) => string;
  unknownLabel: string;
}) {
  const { t, locale } = useI18n();
  const theme = useChartTheme();
  const { formatCost } = useFormatCurrency();
  const totalTokens = useMemo(() => buckets.reduce((s, b) => s + bucketTokens(b), 0), [buckets]);
  const option = useMemo<echarts.EChartsCoreOption>(() => {
    if (buckets.length === 0) {
      return emptyDonut(
        theme,
        metric === "cost" ? formatCost(totalCost) : fmtNum(0, locale),
        metric === "cost" ? t("Total cost") : t("Total tokens"),
      );
    }
    const top = buckets.slice(0, 6);
    const rest = buckets.slice(6);
    const restCost = rest.reduce((s, b) => s + b.costTotal, 0);
    const restTokens = rest.reduce((s, b) => s + bucketTokens(b), 0);
    const data = top.map((b, i) => ({
      name: shortLabel(labelKey(b)),
      value: metric === "cost" ? +b.costTotal.toFixed(4) : bucketTokens(b),
      cost: b.costTotal,
      tokens: bucketTokens(b),
      itemStyle: { color: paletteColor(i) },
    }));
    if (rest.length > 0) {
      data.push({
        name: unknownLabel,
        value: metric === "cost" ? +restCost.toFixed(4) : restTokens,
        cost: restCost,
        tokens: restTokens,
        itemStyle: { color: "#888" },
      });
    }
    return {
      animation: false,
      tooltip: {
        trigger: "item",
        backgroundColor: theme.tooltipBg,
        borderColor: theme.axis,
        textStyle: { color: theme.text, fontSize: 11 },
        formatter: ((p: unknown): string => {
          const pp = p as {
            marker?: string;
            name?: string;
            value?: number;
            percent?: number;
            data?: { cost?: number; tokens?: number };
          };
          const costLine = `${t("Total cost")}: ${formatCost(pp.data?.cost ?? 0)}`;
          const tokenLine = `${t("Token count")}: ${fmtNum(pp.data?.tokens ?? 0, locale)}`;
          const primary = metric === "cost" ? costLine : tokenLine;
          const secondary = metric === "cost" ? tokenLine : costLine;
          return `${pp.marker ?? ""} ${pp.name ?? ""}<br/>${primary} (${pp.percent ?? 0}%)<br/><span style="opacity:0.7">${secondary}</span>`;
        }) as never,
      },
      legend: {
        type: "scroll",
        orient: "vertical",
        left: 4,
        top: 4,
        textStyle: { color: theme.text, fontSize: 10 },
        itemWidth: 10,
        itemHeight: 10,
        formatter: (name: string) => truncate(name, 22),
      },
      series: [
        {
          type: "pie",
          radius: ["52%", "78%"],
          center: ["70%", "58%"],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: theme.tooltipBg, borderWidth: 2 },
          label: { show: false },
          labelLine: { show: false },
          data,
        },
      ],
      graphic: [
        {
          type: "text",
          left: "4%",
          top: "86%",
          style: {
            text:
              metric === "cost"
                ? `${t("Total cost")}: ${formatCost(totalCost)}`
                : `${t("Total tokens")}: ${fmtNum(totalTokens, locale)}`,
            fill: theme.text,
            fontSize: 11,
            fontWeight: 600,
            fontFamily: "var(--font-mono)",
            textAlign: "left",
          },
        },
      ],
    };
  }, [buckets, totalCost, totalTokens, metric, theme, labelKey, t, unknownLabel, formatCost, locale]);
  return <EchartsChart option={option} height={260} ariaLabel={t("Cost by category")} />;
}

function shortLabel(s: string, max = 32): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + "…";
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}

function emptyDonut(
  theme: ReturnType<typeof useChartTheme>,
  valueText: string,
  labelText: string,
): echarts.EChartsCoreOption {
  return {
    animation: false,
    series: [
      {
        type: "pie",
        radius: ["52%", "78%"],
        center: ["38%", "50%"],
        itemStyle: { color: theme.axis },
        label: { show: false },
        data: [{ name: "—", value: 1 }],
      },
    ],
    graphic: [
      {
        type: "text",
        left: "38%",
        top: "46%",
        style: {
          text: valueText,
          fill: theme.text,
          fontSize: 14,
          fontWeight: 600,
          fontFamily: "var(--font-mono)",
          textAlign: "center",
        },
      },
      {
        type: "text",
        left: "38%",
        top: "60%",
        style: { text: labelText, fill: theme.text, fontSize: 10, textAlign: "center" },
      },
    ],
  };
}
