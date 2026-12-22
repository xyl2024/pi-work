# ADR-0186: 删除钉钉连接与钉钉聊天能力

Accepted。取代 ADR-0145、ADR-0146。

## 背景

Pi Work 曾提供「钉钉连接」主视图与三个钉钉平台能力（找人找群、读消息、发消息），经本机 `dws` CLI 维护登录态与执行聊天操作。现在决定去掉这整套功能，只保留基础镜像里的 `dws` CLI 与技能目录。

## 决策

- 删除钉钉主视图、`/api/dingtalk/*` 路由、面板与客户端状态、服务端 `dws` 调用与登录/profile/status 模块，以及对应文案和图标。
- 平台能力注册表移除 `find_dingtalk_target`、`read_dingtalk_messages`、`send_dingtalk_message` 及其系统提示词说明与纪律。
- 删除相关单元测试；术语表与升级指南去掉钉钉连接的条目。
- 不动 `Dockerfile`、`docker-base-images/node24-dws/` 与入口脚本中为镜像播种 `dws` 技能目录的部分。

## 后果

- 导航与命令面板不再有「钉钉连接」，agent 也不再声明任何钉钉工具。
- `dws` 自带凭据仍在用户机器上，Pi Work 不再读写它们；需要清理时由用户自行用 `dws` 登出。
- 旧会话记录里的钉钉工具调用仍按原样显示为历史记录，但不再能执行。
