const exitAfterMs = Number(process.env.FIXTURE_EXIT_AFTER_MS ?? "");
const exitCode = Number(process.env.FIXTURE_EXIT_CODE ?? "0");

const protocolOut = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, callback) => process.stderr.write(chunk, callback);

function write(frame) {
  protocolOut(`${JSON.stringify(frame)}\n`);
}

const sessionId = "fixture-session";

function snapshot() {
  return {
    sessionId,
    sessionFile: "/tmp/fixture-session.jsonl",
    toolSelection: "all",
    permissionMode: "confirm",
    isBackgroundSession: false,
    model: null,
    source: "user",
    isAlive: true,
    isRunning: false,
    isCompacting: false,
    systemPrompt: "fixture prompt",
  };
}

function emit(event, isRunning) {
  write({ type: "event", sessionId, event, state: { isRunning, isCompacting: false } });
}

function runTurn() {
  const user = { role: "user", content: [{ type: "text", text: "hello" }] };
  const assistant = { role: "assistant", content: [{ type: "text", text: "hi" }] };
  emit({ type: "agent_start" }, true);
  console.log("a library logs while the turn streams");
  emit({ type: "turn_start" }, true);
  emit({ type: "message_start", message: user }, true);
  emit({ type: "message_end", message: user }, true);
  emit({ type: "message_start", message: assistant }, true);
  console.log("a library logs again mid-turn");
  emit({ type: "message_update", message: assistant }, true);
  emit({ type: "message_end", message: assistant }, true);
  emit({ type: "agent_end", messages: [assistant], willRetry: false }, true);
  console.log("a library logs as the turn settles");
  emit({ type: "agent_settled" }, false);
}

function handle(raw) {
  let frame;
  try {
    frame = JSON.parse(raw);
  } catch {
    return;
  }
  if (!frame || frame.type !== "command") return;
  const kind = frame.command?.kind;
  if (kind === "ping") {
    write({ type: "response", id: frame.id, ok: true, result: { pid: process.pid, execArgv: process.execArgv } });
    return;
  }
  if (kind === "open_session") {
    write({ type: "response", id: frame.id, ok: true, result: snapshot() });
    return;
  }
  if (kind === "send" && frame.command.command?.type === "prompt") {
    write({ type: "response", id: frame.id, ok: true, result: null });
    runTurn();
    return;
  }
  write({ type: "response", id: frame.id, ok: true, result: { handled: kind ?? null } });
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
  protocolOut("this line is not a protocol frame\n");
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
