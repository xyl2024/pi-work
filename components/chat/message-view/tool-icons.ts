import { Blocks, Globe, MessageCircleQuestion, PartyPopper, Search, Wrench, Bot, FilePen, FilePlus, FileText, Terminal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ToolIconName } from "@/lib/shared/tool-call-display";

export const TOOL_ICON_MAP: Record<ToolIconName, LucideIcon> = {
  terminal: Terminal,
  "file-text": FileText,
  "file-pen": FilePen,
  "file-plus": FilePlus,
  search: Search,
  globe: Globe,
  bot: Bot,
  wrench: Wrench,
  "party-popper": PartyPopper,
  "message-circle-question": MessageCircleQuestion,
  blocks: Blocks,
};
