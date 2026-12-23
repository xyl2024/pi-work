"use client";

import { useRef, type ReactNode } from "react";
import { Download } from "lucide-react";
import { useI18n } from "@/hooks/useI18n";
import { saveBlob } from "@/lib/client/blob-download";
import { tableToCsv, tableToTsv, type MarkdownTableRows } from "@/lib/shared/markdown-table";
import { CopyIconButton } from "@/components/ui/CopyIconButton";
import { Tooltip } from "@/components/ui/Tooltip";

const CSV_FILE_NAME = "table.csv";

function readRows(table: HTMLTableElement | null): MarkdownTableRows {
  if (!table) return [];
  return Array.from(table.rows).map((row) => Array.from(row.cells).map(cellText));
}

function cellText(cell: HTMLTableCellElement): string {
  const text = (cell.textContent ?? "").replace(/\s+/g, " ").trim();
  if (text !== "") return text;
  return Array.from(cell.querySelectorAll("img[alt]"))
    .map((image) => image.getAttribute("alt") ?? "")
    .join(" ")
    .trim();
}

export interface MarkdownTableProps {
  children?: ReactNode;
}

export function MarkdownTable({ children }: MarkdownTableProps) {
  const { t } = useI18n();
  const tableRef = useRef<HTMLTableElement>(null);

  const exportCsv = () => {
    const csv = `\ufeff${tableToCsv(readRows(tableRef.current))}`;
    saveBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), CSV_FILE_NAME);
  };

  return (
    <div className="markdown-table">
      <div className="markdown-table__toolbar">
        <CopyIconButton text={() => tableToTsv(readRows(tableRef.current))} />
        <Tooltip content={t("Export CSV")}>
          <button type="button" className="icon-action" aria-label={t("Export CSV")} onClick={exportCsv}>
            <Download size={12} aria-hidden />
          </button>
        </Tooltip>
      </div>
      <div className="markdown-table-scroll" data-scroll-inset>
        <table ref={tableRef}>{children}</table>
      </div>
    </div>
  );
}
