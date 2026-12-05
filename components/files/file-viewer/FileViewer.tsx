"use client";

import { AudioViewer } from "./AudioViewer";
import { ImageViewer } from "./ImageViewer";
import { MarkdownViewer } from "./MarkdownViewer";
import { MonacoViewer } from "./MonacoViewer";
import { PdfViewer } from "./PdfViewer";
import { VideoViewer } from "./VideoViewer";
import {
  isAudioPath,
  isImagePath,
  isMarkdownPath,
  isPdfPath,
  isVideoPath,
  type FileViewerProps,
} from "./utils";

export function FileViewer({ filePath, cwd, rightPanelState, line, revealKey }: FileViewerProps) {
  if (isImagePath(filePath)) {
    return <ImageViewer filePath={filePath} />;
  }
  if (isVideoPath(filePath)) {
    return <VideoViewer filePath={filePath} />;
  }
  if (isAudioPath(filePath)) {
    return <AudioViewer filePath={filePath} />;
  }
  if (isPdfPath(filePath)) {
    return <PdfViewer filePath={filePath} />;
  }
  if (isMarkdownPath(filePath)) {
    return <MarkdownViewer filePath={filePath} line={line} revealKey={revealKey} rightPanelState={rightPanelState} />;
  }
  return <MonacoViewer filePath={filePath} line={line} revealKey={revealKey} cwd={cwd} rightPanelState={rightPanelState} />;
}
