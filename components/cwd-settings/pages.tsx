"use client";

import type { ReactNode } from "react";
import type { SessionInfo, Workspace } from "@/lib/shared/types";
import type { CwdSettingsSectionId } from "./registry";
import { AliasSection } from "./sections/AliasSection";
import { IconSection } from "./sections/IconSection";
import { MemorySection } from "./sections/MemorySection";
import { SessionsSection } from "./sections/SessionsSection";
import { ToolsSection } from "./sections/ToolsSection";

export interface CwdSettingsPageContext {
  cwd: string;
  workspace: Workspace;
  onSelectSession: (session: SessionInfo) => void;
}

export type CwdSettingsPageRenderer = (context: CwdSettingsPageContext) => ReactNode;

export const CWD_SETTINGS_PAGES = {
  sessions: ({ cwd, workspace, onSelectSession }) => (
    <SessionsSection cwd={cwd} workspace={workspace} onSelectSession={onSelectSession} />
  ),
  tools: ({ cwd }) => <ToolsSection cwd={cwd} />,
  alias: ({ cwd }) => <AliasSection cwd={cwd} />,
  icon: ({ cwd }) => <IconSection cwd={cwd} />,
  memory: ({ cwd }) => <MemorySection cwd={cwd} />,
} satisfies Record<CwdSettingsSectionId, CwdSettingsPageRenderer>;
