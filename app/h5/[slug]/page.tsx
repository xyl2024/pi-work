import { H5ChatPage } from "@/components/h5/H5ChatPage";
import { H5Providers } from "@/components/h5/H5Providers";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readConfig } from "@/lib/server/config";
import { basenameOf } from "@/lib/shared/cwd-basename";

export const dynamic = "force-dynamic";

export default async function H5Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  const projectName = resolved
    ? readConfig().cwd_aliases[resolved.cwd] ?? basenameOf(resolved.cwd)
    : "";

  return (
    <H5Providers>
      <H5ChatPage slug={slug} projectName={projectName} />
    </H5Providers>
  );
}
