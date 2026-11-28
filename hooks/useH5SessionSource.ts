"use client";

import { useEffect, useMemo } from "react";
import {
  createH5HttpSessionPort,
  createH5SessionSource,
  type H5SessionSource,
} from "@/lib/client/h5-session-source";
import type { H5Surface } from "@/lib/shared/h5-surface";

export interface UseH5SessionSourceOptions {
  slug: string;
  instanceId: string;
  surface: H5Surface;
}

export function useH5SessionSource({
  slug,
  instanceId,
  surface,
}: UseH5SessionSourceOptions): H5SessionSource {
  const source = useMemo(
    () => createH5SessionSource(createH5HttpSessionPort({ slug, instanceId, surface })),
    [slug, instanceId, surface],
  );

  useEffect(() => {
    void source.initialize();
    return () => source.dispose();
  }, [source]);

  return source;
}
