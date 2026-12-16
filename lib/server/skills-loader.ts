import { DefaultResourceLoader, getAgentDir } from "@earendil-works/pi-coding-agent";
import { loadPiWorkSkills } from "./pi-work-skills";

export async function loadCwdSkills(cwd: string) {
  const loader = new DefaultResourceLoader({
    cwd,
    agentDir: getAgentDir(),
    noExtensions: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
  });
  await loader.reload();
  const { skills, diagnostics } = loader.getSkills();
  return { skills: [...skills, ...loadPiWorkSkills().skills], diagnostics };
}
