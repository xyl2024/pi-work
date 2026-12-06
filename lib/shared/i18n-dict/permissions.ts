export const permissions = {
  "A call needs a wider sandbox": "这次调用需要更宽的沙箱",
  "Allow {mode} for this call only": "本次允许 {mode}(仅此一次)",
  "Allow {mode} for this session": "本会话都允许 {mode}",
  "This session runs at this mode from now on, without asking again.":
    "此后本会话都按这一档执行，不再询问。",
  "Reason: {reason}": "理由:{reason}",
  "Agent wants to run this now:": "Agent 想现在就执行:",
  "Allow once": "允许一次",
  "Deny": "拒绝",
  "Permission denied": "已拒绝",
  "Awaiting command approval": "等待确认命令执行",
  "Failed to send the permission decision": "权限决定发送失败",

  "Failed to change sandbox mode": "切换沙箱模式失败",
  "Sandbox mode": "沙箱模式",
  "Switch to": "切换到",
  "Read-only": "只读",
  "Write this project": "可写当前项目",
  "This session can write anywhere.": "本会话可以写到任何位置。",
  "This session can read but not write.": "本会话可以读，但不会写。",
  "No sandbox on this device: commands do not run in this mode.": "此设备上没有沙箱，这一档的命令无法执行。",
  "Partial enforcement: writes outside this project can still get through.":
    "部分强制：在当前项目之外写入仍可能成功。",
  "Sandbox": "沙箱",
  "The layer that confines commands on this device, and what it does not keep out.":
    "本设备用来限制命令的那一层，以及它没有拦住的部分。",
  "Approval": "审批",
  "Ask before approving": "批准前先询问",
  "Never ask": "不询问",
  "Full access": "完全访问",
} as const;
