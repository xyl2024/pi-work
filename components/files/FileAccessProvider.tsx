"use client";

import { createContext, useContext, type ReactNode } from "react";
import { DESKTOP_FILE_ACCESS, type FileAccess } from "@/lib/client/file-access";

const FileAccessContext = createContext<FileAccess>(DESKTOP_FILE_ACCESS);

export function FileAccessProvider({
  access,
  children,
}: {
  access: FileAccess;
  children: ReactNode;
}) {
  return <FileAccessContext.Provider value={access}>{children}</FileAccessContext.Provider>;
}

export function useFileAccess(): FileAccess {
  return useContext(FileAccessContext);
}
