declare global {
  var __piSchemaOwnership: "owner" | "reader" | undefined;
}

export function claimSchemaOwnership(): void {
  globalThis.__piSchemaOwnership = "owner";
}

export function declineSchemaOwnership(): void {
  globalThis.__piSchemaOwnership = "reader";
}

export function ownsSchemaMigrations(): boolean {
  return globalThis.__piSchemaOwnership !== "reader";
}
