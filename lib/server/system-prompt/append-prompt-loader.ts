import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";
import { renderAppendSystemPrompt, type SystemPromptSessionContext } from "./segments";

export type ResourceLoaderOptions = ConstructorParameters<typeof DefaultResourceLoader>[0];

export class LiveAppendResourceLoader extends DefaultResourceLoader {
  private baseAppend: string[] = [];

  constructor(
    options: ResourceLoaderOptions,
    private readonly session: () => SystemPromptSessionContext,
  ) {
    super({
      ...options,
      appendSystemPromptOverride: (baseAppend) => this.renderWithBaseAppend(baseAppend),
    });
  }

  override getAppendSystemPrompt(): string[] {
    return renderAppendSystemPrompt(this.session(), this.baseAppend);
  }

  private renderWithBaseAppend(baseAppend: string[]): string[] {
    this.baseAppend = baseAppend;
    return this.getAppendSystemPrompt();
  }
}
