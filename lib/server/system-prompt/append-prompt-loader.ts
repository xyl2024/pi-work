import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";
import {
  assembleSystemPromptSegments,
  type RenderedSystemPromptSegment,
  type SystemPromptSessionContext,
} from "./segments";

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

  getRenderedSegments(): RenderedSystemPromptSegment[] {
    return assembleSystemPromptSegments({ ...this.session(), baseAppend: this.baseAppend, force: false });
  }

  override getAppendSystemPrompt(): string[] {
    return this.getRenderedSegments().map((segment) => segment.text);
  }

  private renderWithBaseAppend(baseAppend: string[]): string[] {
    this.baseAppend = baseAppend;
    return this.getAppendSystemPrompt();
  }
}
