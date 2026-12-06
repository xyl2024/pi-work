"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import type { OpenUIError, ParseResult, RendererProps } from "@openuidev/react-lang";
import { useI18n } from "@/hooks/useI18n";

type OpenUiRenderer = typeof import("@openuidev/react-lang").Renderer;
type OpenUiLibrary = typeof import("@openuidev/react-ui/genui-lib").openuiLibrary;

interface OpenUiRuntime {
  Renderer: OpenUiRenderer;
  library: OpenUiLibrary;
}

export type OpenUiActionEvent = Parameters<NonNullable<RendererProps["onAction"]>>[0];

export interface OpenUiCardProps {
  program: string;
  isStreaming?: boolean;
  disabled?: boolean;
  initialState?: Record<string, unknown>;
  onAction?: (event: OpenUiActionEvent) => void;
  onStateUpdate?: (state: Record<string, unknown>) => void;
  onRenderError?: (errors: OpenUIError[]) => void;
}

let runtimePromise: Promise<OpenUiRuntime> | null = null;

function loadOpenUiRuntime(): Promise<OpenUiRuntime> {
  if (!runtimePromise) {
    runtimePromise = Promise.all([
      import("@openuidev/react-lang"),
      import("@openuidev/react-ui/genui-lib"),
    ]).then(([renderer, library]) => ({ Renderer: renderer.Renderer, library: library.openuiLibrary }));
  }
  return runtimePromise;
}

const cardStyle: CSSProperties = { margin: "8px 0", minWidth: 0 };

const skeletonStyle: CSSProperties = { display: "grid", gap: 8, padding: "12px 14px" };

const skeletonBarStyle: CSSProperties = { height: 28, borderRadius: "var(--radius-sm)", background: "var(--bg-subtle)" };

export function OpenUiCard(props: OpenUiCardProps) {
  const runtime = useOpenUiRuntime();
  if (!runtime) return <OpenUiCardSkeleton />;
  return <OpenUiCardView runtime={runtime} {...props} />;
}

function useOpenUiRuntime(): OpenUiRuntime | null {
  const [runtime, setRuntime] = useState<OpenUiRuntime | null>(null);

  useEffect(() => {
    let mounted = true;
    loadOpenUiRuntime().then(
      (loaded) => {
        if (mounted) setRuntime(loaded);
      },
      () => {},
    );
    return () => {
      mounted = false;
    };
  }, []);

  return runtime;
}

function OpenUiCardView({ runtime, program, isStreaming, disabled, initialState, onAction, onStateUpdate, onRenderError }: OpenUiCardProps & { runtime: OpenUiRuntime }) {
  const { t } = useI18n();
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const { Renderer, library } = runtime;

  const reportErrors = useCallback(
    (errors: OpenUIError[]) => {
      if (isStreaming) return;
      setFailed(errors.length > 0);
      onRenderError?.(errors);
    },
    [isStreaming, onRenderError],
  );

  const trackParse = useCallback((result: ParseResult | null) => {
    setDrawn(result?.root !== null && result?.root !== undefined);
  }, []);

  return (
    <div
      data-openui-card=""
      data-openui-card-disabled={disabled ? "" : undefined}
      inert={disabled ? true : undefined}
      className="pi-work-card"
      style={cardStyle}
    >
      <div className="pi-work-card__tools" data-open={sourceOpen ? "true" : undefined}>
        <button
          type="button"
          className="pi-work-card__source-trigger"
          aria-expanded={sourceOpen}
          aria-label={t("View source")}
          title={t("View source")}
          onClick={() => setSourceOpen((open) => !open)}
        >
          {"</>"}
        </button>
      </div>
      <div hidden={!drawn}>
        <Renderer
          response={program}
          library={library}
          isStreaming={isStreaming}
          initialState={initialState}
          onAction={onAction}
          onStateUpdate={onStateUpdate}
          onError={reportErrors}
          onParseResult={trackParse}
        />
      </div>
      {drawn ? null : failed ? (
        <p className="pi-work-card__failure">{t("This card could not be displayed")}</p>
      ) : (
        <OpenUiCardSkeleton />
      )}
      {sourceOpen ? (
        <pre data-openui-card-source="" className="pi-work-card__source">
          {program}
        </pre>
      ) : null}
    </div>
  );
}

function OpenUiCardSkeleton() {
  return (
    <div data-openui-card-state="skeleton" aria-busy="true" style={skeletonStyle}>
      <div style={{ ...skeletonBarStyle, height: 10, width: "40%" }} />
      <div style={skeletonBarStyle} />
      <div style={{ ...skeletonBarStyle, width: "70%" }} />
    </div>
  );
}
