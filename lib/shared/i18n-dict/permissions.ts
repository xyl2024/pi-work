export const permissions = {
  "Permission required": "需要确认",
  "Rule: {name}": "规则:{name}",
  "Agent wants to run a potentially dangerous command:": "Agent 想执行一条可能危险的命令:",
  "Allow once": "允许一次",
  "Deny": "拒绝",
  "Permission denied": "已拒绝",
  "Permission timed out": "确认超时,已拒绝",
  "Awaiting command approval": "等待确认命令执行",
  "Failed to send the permission decision": "权限决定发送失败",

  "Confirm dangerous commands": "确认危险命令",
  "This session is in full access": "本会话处于完全访问",
  "Failed to change sandbox mode": "切换沙箱模式失败",
  "Sandbox mode": "沙箱模式",
  "Switch to": "切换到",
  "Read-only": "只读",
  "Write this project": "可写当前项目",
  "This session can write anywhere and never asks.": "本会话可以写到任何位置,也不再询问。",
  "This session can read but not write.": "本会话可以读，但不会写。",
  "No sandbox on this device: commands do not run in this mode.": "此设备上没有沙箱，这一档的命令无法执行。",
  "Partial enforcement: writes outside this project can still get through.":
    "部分强制：在当前项目之外写入仍可能成功。",
  "Sandbox": "沙箱",
  "The layer that confines commands on this device, and what it does not keep out.":
    "本设备用来限制命令的那一层，以及它没有拦住的部分。",
  "Dangerous commands": "危险命令",
  "Auto-deny": "自动拒绝",
  "Full access": "完全访问",
  "Full access by default": "默认开启完全访问",
  "New sessions start in full access: dangerous commands run without asking. Self-protection still blocks commands that would kill the Pi Work server.":
    "新会话默认使用完全访问:危险命令不再询问,直接执行;自保护仍会拦下会杀掉 Pi Work 服务进程的命令。",
} as const;
