import { H5Providers } from "@/components/h5/H5Providers";
import { H5Shell } from "@/components/h5/H5Shell";
import { H5Unavailable } from "@/components/h5/H5Unavailable";
import { h5SurfaceOf } from "@/lib/server/open-management/h5-surface";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readConfig } from "@/lib/server/config";
import { basenameOf } from "@/lib/shared/cwd-basename";

export const dynamic = "force-dynamic";

export default async function H5Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  const surface = h5SurfaceOf(slug);
  if (!resolved || !surface) return <H5Unavailable />;
  const projectName = readConfig().cwd_aliases[resolved.cwd] ?? basenameOf(resolved.cwd);

  return (
    <H5Providers>
      <H5Shell
        slug={slug}
        cwd={resolved.cwd}
        projectName={projectName}
        surface={surface}
      />
    </H5Providers>
  );
}
