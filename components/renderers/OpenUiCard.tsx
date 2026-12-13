"use client";

import { useCallback, useEffect, useState } from "react";
import type { OpenUIError, ParseResult, RendererProps } from "@openuidev/react-lang";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "@/components/ui/Tooltip";
import { PiWorkUiImageBaseProvider } from "@/lib/shared/pi-work-ui-catalog/custom/image-base";

type OpenUiRenderer = typeof import("@openuidev/react-lang").Renderer;
type OpenUiLibrary = typeof import("@/lib/shared/pi-work-ui-catalog/library").piWorkUiRenderLibrary;

interface OpenUiRuntime {
  Renderer: OpenUiRenderer;
  library: OpenUiLibrary;
}

export type OpenUiActionEvent = Parameters<NonNullable<RendererProps["onAction"]>>[0];

export interface OpenUiCardProps {
  program: string;
  cwd?: string | null;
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
      import("@/lib/shared/pi-work-ui-catalog/library"),
    ]).then(
      ([renderer, library]) => ({ Renderer: renderer.Renderer, library: library.piWorkUiRenderLibrary }),
      (error: unknown) => {
        runtimePromise = null;
        throw error;
      },
    );
  }
  return runtimePromise;
}

type OpenUiRuntimeState = { status: "loading" } | { status: "failed" } | { status: "ready"; runtime: OpenUiRuntime };

export function OpenUiCard(props: OpenUiCardProps) {
  const state = useOpenUiRuntime();
  if (state.status === "failed") return <OpenUiCardFailure />;
  if (state.status === "loading") return <OpenUiCardSkeleton />;
  return <OpenUiCardView runtime={state.runtime} {...props} />;
}

function useOpenUiRuntime(): OpenUiRuntimeState {
  const [state, setState] = useState<OpenUiRuntimeState>({ status: "loading" });

  useEffect(() => {
    let mounted = true;
    loadOpenUiRuntime().then(
      (runtime) => {
        if (mounted) setState({ status: "ready", runtime });
      },
      () => {
        if (mounted) setState({ status: "failed" });
      },
    );
    return () => {
      mounted = false;
    };
  }, []);

  return state;
}

function OpenUiCardView({
  runtime,
  program,
  cwd,
  isStreaming,
  disabled,
  initialState,
  onAction,
  onStateUpdate,
  onRenderError,
}: OpenUiCardProps & { runtime: OpenUiRuntime }) {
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
    >
      <div className="pi-work-card__tools" data-open={sourceOpen ? "true" : undefined}>
        <Tooltip content={t("View source")}>
          <button
            type="button"
            className="pi-work-card__source-trigger"
            aria-expanded={sourceOpen}
            aria-label={t("View source")}
            onClick={() => setSourceOpen((open) => !open)}
          >
            {"</>"}
          </button>
        </Tooltip>
      </div>
      <div hidden={!drawn}>
        <PiWorkUiImageBaseProvider value={cwd ?? null}>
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
        </PiWorkUiImageBaseProvider>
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
    <div data-openui-card-state="skeleton" aria-busy="true" className="pi-work-card__skeleton">
      <div className="pi-work-card__skeleton-line" data-shape="title" />
      <div className="pi-work-card__skeleton-line" />
      <div className="pi-work-card__skeleton-line" data-shape="short" />
    </div>
  );
}

function OpenUiCardFailure() {
  const { t } = useI18n();
  return (
    <p data-openui-card-state="failed" className="pi-work-card__failure">
      {t("This card could not be displayed")}
    </p>
  );
}
