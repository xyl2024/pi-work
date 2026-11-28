export type MainViewRowOf<T> = (row: T) => readonly string[];

export function matchesMainViewQuery(query: string, fields: readonly string[]): boolean {
  if (query === "") return true;
  return fields.some((field) => field.toLowerCase().includes(query));
}

export function filterMainViewRows<T>(
  rows: readonly T[],
  query: string,
  fieldsOf: MainViewRowOf<T>,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...rows];
  return rows.filter((row) => matchesMainViewQuery(needle, fieldsOf(row)));
}
