const exitAfterMs = Number(process.env.FIXTURE_EXIT_AFTER_MS ?? "");
const exitCode = Number(process.env.FIXTURE_EXIT_CODE ?? "0");

function write(frame) {
  process.stdout.write(`${JSON.stringify(frame)}\n`);
}

function handle(raw) {
  let frame;
  try {
    frame = JSON.parse(raw);
  } catch {
    return;
  }
  if (!frame || frame.type !== "command") return;
  if (frame.command?.kind === "ping") {
    write({ type: "response", id: frame.id, ok: true, result: { pid: process.pid, execArgv: process.execArgv } });
    return;
  }
  write({ type: "response", id: frame.id, ok: true, result: { handled: frame.command?.kind ?? null } });
}

let buffer = "";

function push(chunk) {
  buffer += chunk;
  let index = buffer.indexOf("\n");
  while (index !== -1) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (line.length > 0) handle(line);
    index = buffer.indexOf("\n");
  }
}

if (process.env.FIXTURE_NOISE === "1") {
  process.stdout.write("this line is not a protocol frame\n");
}

write({ type: "host_status", status: "ready", at: Date.now() });

process.stdin.on("data", (chunk) => push(chunk.toString("utf8")));
process.stdin.on("end", () => {
  if (buffer.length > 0) handle(buffer);
  process.exit(exitCode);
});
process.stdin.resume();

if (Number.isFinite(exitAfterMs) && exitAfterMs > 0) {
  setTimeout(() => process.exit(exitCode), exitAfterMs);
}
