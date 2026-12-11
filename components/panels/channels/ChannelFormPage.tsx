"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { fetchRecentCwds } from "@/lib/client/channels-io";
import { ChannelWorkspacePicker } from "./ChannelWorkspacePicker";
import {
  createChannelInStore,
  discardChannelForm,
  setChannelWorkspaceDraft,
  setChannelsNameDraft,
  useChannelsPanel,
} from "@/lib/client/channels-panel";

export function ChannelFormPage() {
  const { t } = useI18n();
  const toast = useToast();
  const { view } = useChannelsPanel();
  const { nameDraft, workspaceDraft, busy } = view;
  const [recentCwds, setRecentCwds] = useState<string[]>([]);

  useEffect(() => {
    void fetchRecentCwds().then(setRecentCwds);
  }, []);

  async function create() {
    const result = await createChannelInStore();
    if (!result.ok) toast.show({ kind: "error", message: t("channels.operationFailed") });
  }

  const canCreate = !busy && nameDraft.trim().length > 0;

  return (
    <div
      style={{
        height: "100%",
        minHeight: 0,
        overflowY: "auto",
        padding: 24,
        display: "flex",
        flexDirection: "column",
        gap: 18,
      }}
    >
      <div style={{ width: "100%", maxWidth: 560, display: "flex", flexDirection: "column", gap: 8 }}>
        <label style={{ fontSize: 12, color: "var(--text-muted)" }} htmlFor="channel-name">
          {t("channels.channelName")}
        </label>
        <input
          id="channel-name"
          value={nameDraft}
          onChange={(e) => setChannelsNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && canCreate) void create();
          }}
          autoFocus
          maxLength={50}
          style={{
            padding: "7px 10px",
            fontSize: 13,
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            background: "var(--bg)",
            color: "var(--text)",
            fontFamily: "inherit",
          }}
        />
      </div>

      <div style={{ width: "100%", maxWidth: 560, display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("channels.workspace")}</span>
        <ChannelWorkspacePicker value={workspaceDraft} options={recentCwds} onPick={setChannelWorkspaceDraft} />
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          onClick={() => void create()}
          disabled={!canCreate}
          style={{
            padding: "7px 16px",
            background: "var(--accent)",
            color: "#fff",
            border: "none",
            borderRadius: "var(--radius-sm)",
            fontSize: 13,
            fontWeight: 600,
            fontFamily: "inherit",
            cursor: canCreate ? "pointer" : "not-allowed",
            opacity: canCreate ? 1 : 0.6,
          }}
        >
          {busy ? t("channels.creating") : t("Create")}
        </button>
        <button
          type="button"
          onClick={discardChannelForm}
          disabled={busy}
          style={{
            padding: "7px 16px",
            background: "transparent",
            color: "var(--text-muted)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            fontSize: 13,
            fontFamily: "inherit",
            cursor: busy ? "not-allowed" : "pointer",
          }}
        >
          {t("channels.discard")}
        </button>
      </div>
    </div>
  );
}
