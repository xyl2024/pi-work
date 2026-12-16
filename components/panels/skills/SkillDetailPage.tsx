"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useI18n } from "@/hooks/useI18n";
import { MARKDOWN_COMPONENTS } from "@/components/chat/message-view/utils";
import { MarkdownRuntimeProvider } from "@/components/chat/message-view/context";
import { getParentDirPath } from "@/lib/shared/file-paths";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { IconButton } from "@/components/ui/IconButton";
import { DownloadIcon } from "@/components/ui/icons";
import { shortenPath } from "@/lib/client/paths";
import { errorMessage } from "@/lib/shared/error-message";
import { groupSkillFiles, stripFrontmatter } from "@/lib/shared/skill-files";
import { skillGroup, type SkillDetailData } from "@/lib/shared/skills";
import { downloadSkillZip, fetchSkillDetail } from "@/lib/client/skills-io";
import { toggleSkillInvocation, useSkillsPanel } from "@/lib/client/skills-panel";
import { SkillFileRow } from "./SkillFileRow";
import { ManualCallBadge } from "./ManualCallBadge";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { Tooltip } from "@/components/ui/Tooltip";

export function SkillDetailPage({ filePath, onBack }: { filePath: string; onBack?: () => void }) {
  const { t } = useI18n();
  const { view } = useSkillsPanel();
  const { cwd, skills, toggleBusy } = view;
  const skill = skills.find((candidate) => candidate.filePath === filePath) ?? null;

  const [detail, setDetail] = useState<SkillDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setLoading(true);
    setLoadError(null);
    setExpandedFiles(new Set());
    setToggleError(null);
    setExportError(null);
    fetchSkillDetail(filePath)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filePath]);

  const fileGroups = useMemo(() => (detail ? groupSkillFiles(detail.files) : []), [detail]);
  const totalFiles = detail?.files.filter((file) => !file.isDirectory).length ?? 0;
  const skillBody = detail ? stripFrontmatter(detail.content) : null;

  const toggleFile = useCallback((relativePath: string) => {
    setExpandedFiles((previous) => {
      const next = new Set(previous);
      if (next.has(relativePath)) next.delete(relativePath);
      else next.add(relativePath);
      return next;
    });
  }, []);

  const toggleLoading = toggleBusy.includes(filePath);

  const handleToggle = useCallback(
    async (nextEnabled: boolean) => {
      setToggleError(null);
      const result = await toggleSkillInvocation(filePath, !nextEnabled);
      if (!result.ok && result.error) setToggleError(result.error);
    },
    [filePath],
  );

  const handleExport = useCallback(async () => {
    if (cwd === null || exportBusy) return;
    setExportError(null);
    setExportBusy(true);
    try {
      await downloadSkillZip(cwd, filePath);
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setExportBusy(false);
    }
  }, [cwd, exportBusy, filePath]);

  const toggleNode = skill ? (
    <ToggleSwitch
      on={!skill.disableModelInvocation}
      disabled={toggleLoading}
      onChange={(next) => void handleToggle(next)}
      label={skill.disableModelInvocation ? t("Enable") : t("Disable")}
    />
  ) : null;

  const actionsNode =
    skill === null ? null : (
      <>
        {toggleNode}
        <IconButton
          label={t("Export skill")}
          size="xs"
          icon={<DownloadIcon width={14} height={14} aria-hidden="true" />}
          disabled={cwd === null || exportBusy}
          onClick={() => void handleExport()}
        />
      </>
    );

  const description = detail?.meta.description ?? skill?.description ?? null;

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
      <MainViewDetailHeader
        title={skill?.name ?? filePath}
        mono
        onBack={onBack ?? null}
        badge={skill?.disableModelInvocation === true ? <ManualCallBadge /> : null}
        actions={actionsNode}
        meta={
          skill !== null ? (
            <>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 5px",
                  borderRadius: "var(--radius-xs)",
                  flexShrink: 0,
                  background: skillGroup(skill) === "project" ? "rgba(99,102,241,0.12)" : "rgba(120,120,120,0.12)",
                  color: skillGroup(skill) === "project" ? "rgba(99,102,241,0.8)" : "var(--text-dim)",
                }}
              >
                {t(skillGroup(skill))}
              </span>
              <Tooltip content={skill.filePath}>
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {shortenPath(skill.filePath)}
                </span>
              </Tooltip>
            </>
          ) : null
        }
      />

      <div data-scroll-side style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 12px 18px" }}>
        {toggleError && (
          <div style={{ marginBottom: 12, fontSize: 12, color: "var(--error)", wordBreak: "break-word" }}>
            {toggleError}
          </div>
        )}

        {exportError && (
          <div style={{ marginBottom: 12, fontSize: 12, color: "var(--error)", wordBreak: "break-word" }}>
            {exportError}
          </div>
        )}

        {loading ? (
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Loading...")}</div>
        ) : loadError ? (
          <div style={{ fontSize: 12, color: "var(--error)", wordBreak: "break-word" }}>{loadError}</div>
        ) : (
          <>
            {description !== null && (
              <p
                style={{
                  margin: "0 0 14px",
                  fontSize: 12.5,
                  lineHeight: 1.6,
                  color: "var(--text-muted)",
                }}
              >
                {description}
              </p>
            )}

            {skillBody != null && (
              <div className="markdown-body" style={{ fontSize: 13, lineHeight: 1.7, color: "var(--text)" }}>
                <MarkdownRuntimeProvider value={{ baseDir: getParentDirPath(filePath) }}>
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                    {skillBody}
                  </ReactMarkdown>
                </MarkdownRuntimeProvider>
              </div>
            )}

            <section style={{ marginTop: 20 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: "var(--text-dim)",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                  }}
                >
                  {t("Source files")}
                </span>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{totalFiles}</span>
              </div>

              {fileGroups.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("No files")}</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {fileGroups.map((group) => (
                    <div key={group.key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <span style={{ fontSize: 11, color: "var(--text-dim)", fontWeight: 500 }}>{group.label}</span>
                      <div
                        style={{
                          border: "1px solid var(--border)",
                          borderRadius: "var(--radius-sm)",
                          overflow: "hidden",
                          background: "var(--bg)",
                        }}
                      >
                        {group.files.map((file) => (
                          <SkillFileRow
                            key={file.relativePath}
                            file={file}
                            skillFilePath={filePath}
                            expanded={expandedFiles.has(file.relativePath)}
                            onToggle={() => toggleFile(file.relativePath)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
