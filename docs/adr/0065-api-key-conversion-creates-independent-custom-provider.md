# 0065. API 密钥模型转换为独立命名的自定义 provider

日期：2026-11-28

## 背景

模型配置面板支持把「API 密钥接入」的 provider 转换为自定义模型。pi 的
`applyModelsJson`（provider-composer）对与内置目录同名的 provider 只做
「按 model id 替换或追加」，没有排除或删除内置模型的机制。若转换条目沿用
内置 provider id，从条目里删除模型后，内置目录中的同名模型依然出现在可选
列表里（有接口测试 `models-config-convert.test.ts` 锁定）。

## 决策

1. 转换生成**独立命名**的 provider（`{id}-custom`，重名时递增后缀，避让
   `models.json` 已有条目与内置 provider id），不再沿用原 id 覆盖合并。
   删除、修改模型因此只作用于该条目，保存后即刻生效。
2. API key 由**服务端**在转换时从凭据存储（auth.json / models.json 内联）
   读出并写入新条目，不下发浏览器；客户端全程不接触密钥。
3. 转换前在面板里用表单确认模型清单（默认全选，可取消勾选），确认即写
   `models.json`；不走草稿 + 保存栏（转换是服务端原子操作，密钥不能进
   客户端草稿状态）。

## 后果

- 原内置 provider（凭 auth.json 密钥）与其模型仍然独立存在，不受转换影响；
  不想再直接用它可以在面板删除该 API key 连接。
- `withConvertedProvider` 为纯函数（`lib/shared/models-config-draft.ts`），
  服务端路由只负责从 runtime 取 baseUrl/headers/模型与密钥。
