import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";
import type { LiveAppendSystemPrompt } from "./prompt-segment";

export type ResourceLoaderOptions = ConstructorParameters<typeof DefaultResourceLoader>[0];

export class SandboxAwareResourceLoader extends DefaultResourceLoader {
  constructor(
    options: ResourceLoaderOptions,
    private readonly appendPrompt: LiveAppendSystemPrompt,
  ) {
    super({
      ...options,
      appendSystemPromptOverride: (baseAppend) => appendPrompt.withBaseAppend(baseAppend),
    });
  }

  override getAppendSystemPrompt(): string[] {
    return this.appendPrompt.render();
  }
}
