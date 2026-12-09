"use client";

import { createContext } from "react";
import type { ShellLayoutMode } from "@/lib/shared/shell-layout";

export const ShellModeContext = createContext<ShellLayoutMode>("wide");
