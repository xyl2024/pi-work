"use client";

import { useI18n } from "@/hooks/useI18n";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { TrashIcon } from "@/components/ui/icons";
import { Field, SecretTextInput, TextArea, TextInput } from "@/components/settings/controls";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewDangerIconButton } from "@/components/main-view/MainViewDangerIconButton";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewGhostButton, MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import {
  deleteMcpServerEntry,
  discardMcpForm,
  saveMcpForm,
  startMcpEdit,
  updateMcpForm,
  useMcpPanel,
} from "@/lib/client/mcp-panel";

export function McpFormPage({ onBack }: { onBack?: () => void }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const { view } = useMcpPanel();
  const { form, creating, editingId, saving, saveError } = view;
  if (form === null) return null;

  const server = editingId !== null ? view.servers.find((entry) => entry.id === editingId) : undefined;
  const dirty = form !== view.formBaseline;
  const title = creating ? t("New server") : server !== undefined ? server.name : "";

  const remove = async () => {
    if (server === undefined) return;
    const ok = await confirm({
      title: t('Delete "{name}"', { name: server.name }),
      description: t("The server entry will be removed from mcp.json."),
      destructive: true,
    });
    if (!ok) return;
    await deleteMcpServerEntry(server.id);
  };

  return (
    <MainViewContainer>
      <MainViewDetailHeader
        title={title}
        mono={!creating}
        onBack={onBack}
        actions={
          creating ? null : (
            <MainViewDangerIconButton
              label={t("Delete")}
              icon={<TrashIcon width={12} height={12} />}
              disabled={saving}
              onClick={() => void remove()}
            />
          )
        }
      />
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
        <Field label={t("Name")}>
          <TextInput value={form.name} onChange={(name) => updateMcpForm({ name })} placeholder="deepwiki" />
        </Field>
        <Field label={t("URL")} hint={t("Streamable HTTP endpoint of the MCP server")}>
          <TextInput value={form.url} onChange={(url) => updateMcpForm({ url })} mono placeholder="https://mcp.example.com/mcp" />
        </Field>
        <Field label={t("Bearer token")} hint={t("Sent as the Authorization header when set")}>
          <SecretTextInput
            value={form.bearerToken}
            onChange={(bearerToken) => updateMcpForm({ bearerToken })}
            mono
            placeholder="token"
          />
        </Field>
        <Field label={t("Headers")} hint={t('One per line, "Key: value"')}>
          <TextArea
            value={form.headersText}
            onChange={(headersText) => updateMcpForm({ headersText })}
            mono
            placeholder={"X-API-Key: secret"}
          />
        </Field>
      </div>
      <MainViewSaveBar
        state={{ dirty, saving, saveError, blocked: false }}
        onRetry={() => void saveMcpForm()}
        actions={
          <>
            <MainViewGhostButton
              onClick={() => {
                discardMcpForm();
                if (server !== undefined) startMcpEdit(server.id);
                else onBack?.();
              }}
              disabled={saving}
            >
              {t("Cancel")}
            </MainViewGhostButton>
            <MainViewPrimaryButton onClick={() => void saveMcpForm()} disabled={saving}>
              {saving ? t("Saving...") : editingId !== null ? t("Save changes") : t("Add server")}
            </MainViewPrimaryButton>
          </>
        }
      />
    </MainViewContainer>
  );
}
