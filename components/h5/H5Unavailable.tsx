"use client";

import { useI18n } from "@/hooks/useI18n";
import { H5StateNotice } from "@/components/h5/H5StateNotice";

export function H5Unavailable() {
  const { t } = useI18n();
  return (
    <H5StateNotice
      title={t("This link is unavailable")}
      detail={t("Ask for a new link from whoever shared it.")}
    />
  );
}
