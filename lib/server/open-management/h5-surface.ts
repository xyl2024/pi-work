import { deriveH5Surface } from "@/lib/shared/h5-surface";
import type { H5Surface } from "@/lib/shared/h5-surface";
import { resolveH5ChannelBySlug } from "../open-api/credentials";

export function h5SurfaceOf(slug: string): H5Surface | null {
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return null;
  return deriveH5Surface(resolved.config);
}
