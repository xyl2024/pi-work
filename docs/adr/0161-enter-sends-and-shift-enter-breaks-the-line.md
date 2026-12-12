# 输入框里 Enter 发送，Shift+Enter 换行

输入框的回车曾经要求带修饰键：`⌘/Ctrl+Enter` 发送或插话，`⌘/Ctrl+Shift+Enter` 排队，裸 Enter 只换行。代码里还留着一个从未被任何入口传进来的 `enterToSend` 开关，默认 `false`，只活在测试里。

**我们决定**：裸 Enter 就是发送 / 插话，Shift+Enter 换行；`⌘/Ctrl+Enter` 仍按发送 / 插话处理（肌肉记忆不必改），`⌘/Ctrl+Shift+Enter` 仍是排队。`enterToSend` 开关删掉——发送键位没有第二档，留着它就是留一条没人走的分支。

## Considered Options

- **保留 `enterToSend` 开关，由设置项决定。** 键位是每天几百次的动作，多一个设置就多一个「我这边为什么不灵」的来源；两种键位并存还要在占位文案里讲清楚当前是哪一种。
- **只认裸 Enter，连修饰键也不认。** 会让用惯 `⌘/Ctrl+Enter` 的人按下去变成换行，把一次发送变成一次静默失败。

## Consequences

- 占位文案改成讲 Enter 与 Shift+Enter，插话模式下只说 `Enter 插话 · ⌘/Ctrl+Shift+Enter 排队`。
- 输入法组合中的 Enter 照旧不触发发送（`isComposing`），换行与发送的分界与输入法无关。
