export type MarkdownTableRows = string[][];

export function tableToTsv(rows: MarkdownTableRows): string {
  return rows.map((cells) => cells.map(tsvCell).join("\t")).join("\n");
}

export function tableToCsv(rows: MarkdownTableRows): string {
  return rows.map((cells) => cells.map(csvCell).join(",")).join("\r\n");
}

function tsvCell(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
