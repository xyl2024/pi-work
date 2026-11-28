export type H5BlockageKind =
  | "session_ended"
  | "session_in_use"
  | "session_not_found"
  | "session_unavailable";

export type H5BlockageExit = "back_to_list" | "retry";

export interface H5Blockage {
  kind: H5BlockageKind;
  exits: H5BlockageExit[];
}

export interface H5BlockageInput {
  ended: boolean;
  bindError: string | null;
}

export type H5NoticeKind = "queue_full" | "busy" | "permission_stale" | "connection_lost";

export type H5PresenceStatus = "checking" | "active" | "busy" | "unavailable";

export const H5_BLOCKAGE_KINDS: readonly H5BlockageKind[] = [
  "session_ended",
  "session_in_use",
  "session_not_found",
  "session_unavailable",
];

export const H5_NOTICE_KINDS: readonly H5NoticeKind[] = [
  "queue_full",
  "busy",
  "permission_stale",
  "connection_lost",
];

const BLOCKAGE_EXITS: Record<H5BlockageKind, H5BlockageExit[]> = {
  session_ended: ["back_to_list"],
  session_in_use: ["back_to_list"],
  session_not_found: ["back_to_list"],
  session_unavailable: ["retry", "back_to_list"],
};

const BLOCKAGE_BY_BIND_ERROR: Record<string, H5BlockageKind> = {
  session_in_use: "session_in_use",
  session_not_found: "session_not_found",
};

const NOTICE_BY_ERROR: Record<string, H5NoticeKind> = {
  queue_full: "queue_full",
  busy: "busy",
};

function blockage(kind: H5BlockageKind): H5Blockage {
  return { kind, exits: [...BLOCKAGE_EXITS[kind]] };
}

export function h5BlockageOf(input: H5BlockageInput): H5Blockage | null {
  if (input.ended) return blockage("session_ended");
  if (!input.bindError) return null;
  return blockage(BLOCKAGE_BY_BIND_ERROR[input.bindError] ?? "session_unavailable");
}

export function h5NoticeOfError(error: string | null): H5NoticeKind | null {
  if (!error) return null;
  return NOTICE_BY_ERROR[error] ?? null;
}

export function h5PresenceFromRegister(ok: boolean, errorCode: string | null): H5PresenceStatus {
  if (ok) return "active";
  return errorCode === "busy" ? "busy" : "unavailable";
}

export function h5BlockageCopy(kind: H5BlockageKind): { title: string; detail: string } {
  switch (kind) {
    case "session_ended":
      return {
        title: "The session has ended",
        detail: "Pick another session from the list to keep chatting.",
      };
    case "session_in_use":
      return {
        title: "This session is open in another page",
        detail: "Close that page first, or pick another session from the list.",
      };
    case "session_not_found":
      return {
        title: "This session no longer exists",
        detail: "Pick another session from the list to keep chatting.",
      };
    case "session_unavailable":
      return {
        title: "This session did not open",
        detail: "Try again, or pick another session from the list.",
      };
  }
}

export function h5NoticeCopy(kind: H5NoticeKind): string {
  switch (kind) {
    case "queue_full":
      return "The reply queue is full. Wait for the current answer to finish.";
    case "busy":
      return "Too many pages are open right now. Try again in a moment.";
    case "permission_stale":
      return "This confirmation is no longer valid. The command was not run.";
    case "connection_lost":
      return "The connection dropped. The pending command was denied.";
  }
}
