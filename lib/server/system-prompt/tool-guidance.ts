import {
  ASK_USER_QUESTIONS_TOOL_GUIDELINES,
  ASK_USER_QUESTIONS_TOOL_NAME,
} from "../../shared/ask-user-questions-tool-types";
import { PI_WORK_UI_TOOL_GUIDELINES, PI_WORK_UI_TOOL_NAME } from "../../shared/pi-work-ui-tool-types";
import { SUBAGENT_TOOL_NAME } from "../../shared/subagent";
import { subagentToolGuidelines } from "../subagent-tool";

export interface ToolGuidanceProfile {
  name: string;
  description: string;
}

export interface ToolGuidanceOptions {
  subagentProfiles?: readonly ToolGuidanceProfile[];
  visualReplies: boolean;
}

export function toolAppendedGuidelines(name: string, options: ToolGuidanceOptions): readonly string[] {
  if (name === ASK_USER_QUESTIONS_TOOL_NAME) return ASK_USER_QUESTIONS_TOOL_GUIDELINES;
  if (name === SUBAGENT_TOOL_NAME) return subagentToolGuidelines(options.subagentProfiles);
  if (name === PI_WORK_UI_TOOL_NAME) return options.visualReplies ? PI_WORK_UI_TOOL_GUIDELINES : [];
  return [];
}
