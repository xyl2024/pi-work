import {
  Blocks,
  CircleStop,
  Globe,
  Hourglass,
  LayoutDashboard,
  List,
  MessageCircleQuestion,
  PartyPopper,
  Puzzle,
  Search,
  Bot,
  FilePen,
  FilePlus,
  FileText,
  SquareTerminal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ToolIconName } from "@/lib/shared/tool-call-display";

export const TOOL_ICON_MAP: Record<ToolIconName, LucideIcon> = {
  "square-terminal": SquareTerminal,
  "file-text": FileText,
  "file-pen": FilePen,
  "file-plus": FilePlus,
  search: Search,
  globe: Globe,
  bot: Bot,
  puzzle: Puzzle,
  "party-popper": PartyPopper,
  "message-circle-question": MessageCircleQuestion,
  hourglass: Hourglass,
  "circle-stop": CircleStop,
  list: List,
  "layout-dashboard": LayoutDashboard,
  blocks: Blocks,
};
