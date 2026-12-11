"use client";

import { Tooltip } from "../ui/Tooltip";
import { ClockIcon, SteerIcon } from "../ui/icons";
import { useI18n } from "@/hooks/useI18n";
import styles from "./SendModeActions.module.css";

export function SendModeActions({
  enabled,
  onSteer,
  onQueue,
}: {
  enabled: boolean;
  onSteer?: () => void;
  onQueue: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className={styles.row}>
      {onSteer && (
        <Tooltip content={t("Interrupt the running agent and inject this message")}>
          <button type="button" className={`${styles.action} ${styles.steer}`} onClick={onSteer} disabled={!enabled}>
            <SteerIcon size={13} />
            {t("Steer")}
          </button>
        </Tooltip>
      )}
      <Tooltip content={t("Queue this message after the agent finishes")}>
        <button type="button" className={`${styles.action} ${styles.queue}`} onClick={onQueue} disabled={!enabled}>
          <ClockIcon size={13} />
          {t("Follow-up")}
        </button>
      </Tooltip>
    </div>
  );
}
