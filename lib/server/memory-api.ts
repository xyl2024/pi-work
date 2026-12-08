import { NextResponse } from "next/server";
import { readConfig } from "./config";

export function memoryDisabled(): NextResponse | null {
  if (readConfig().memory.enabled === true) return null;
  return NextResponse.json({ error: "Memory is not enabled" }, { status: 404 });
}
