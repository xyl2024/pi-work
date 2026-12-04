export interface TextSink {
  write(chunk: string, callback?: () => void): unknown;
}

export interface StdoutGuardStreams {
  stdout: TextSink;
  stderr: TextSink;
}

export interface StdoutGuard {
  writeProtocol(chunk: string, flushed?: () => void): void;
}

export function installStdoutGuard(streams: StdoutGuardStreams): StdoutGuard {
  const originalWrite = streams.stdout.write.bind(streams.stdout);
  const { stderr } = streams;
  streams.stdout.write = (chunk: string, callback?: () => void): unknown => stderr.write(chunk, callback);
  return {
    writeProtocol(chunk, flushed) {
      originalWrite(chunk, flushed);
    },
  };
}
