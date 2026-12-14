# ADR-0168: 背景图存数据目录、磨砂强度一杆联动

Date: 2026-12

## 状态

Accepted。遵循 ADR-0041 的四层底色语义与 DESIGN.md「一处定义」。

## 背景

给 Pi Work 加「设置背景图 + 磨砂质感」的能力。要求：不过分影响阅读、不喧宾夺主。需要决定图片存哪、设置项进不进 `config.yaml`、用户能调什么。

## 决策

### 图片存数据目录，config 存引用

上传的图片本体（客户端下采样到 ≤2560px 宽、转 webp 后上传）存 `PI_WORK_DATA_DIR/wallpapers/<uuid>.webp`，`config.yaml` 里的 `wallpaper` 键只存 `{ images, active, intensity }`：`images` 是 id 列表（上限 12 张），`active` 是当前生效的那张，`null` 表示无图。服务端经 `/api/wallpaper`（GET 按 `?id=` 出字节、POST 收上传并返回新 id、DELETE 按 `?id=` 删图并重算 `active`）读写。

- base64 塞进 config 会把这份被 YAML 解析、被设置面板 diff、被全量读写的文本文件拖垮，校验器也得背二进制；
- localStorage 放不下且有 5MB 上限，还放弃跨设备同步；
- config 引用 + 数据目录文件与 DeepSeek 密钥（`deepseek/api-key`）同一模式：重的东西不进 YAML。

持久化进 config 而不学主题走 localStorage：主题入 localStorage 是为了首屏防闪，背景图是后加载的装饰层，没有时序压力，没理由放弃跨设备同步。

### 磨砂只有一个强度值，其余联动推导

设置里只暴露「磨砂强度」一根 0–100 的滑杆，模糊半径、压暗/提亮、面板透明度全部由它按当前主题联动推导（具体数值住 `lib/client/wallpaper-tokens.ts`）：图层模糊随强度线性加深，暗色主题往图上叠黑、亮色主题叠白，四层底色在有图时换成随强度降低不透明度的半透明版本，但设下限保住 token-contrast 测试。

不暴露三个滑杆：把调色师的活儿甩给用户；不零滑杆：同一张图在暗色主题要压暗、亮色主题要提亮，固定参数顾不了两头。

### 只有工作区容器透，弹窗与浮层不透明

四层底色里能透的只有新增的一对语义 token：`--surface-workspace`（聊天卡片、右面板、终端面板，无图时等于 `--bg`）与 `--surface-rail`（侧栏、右侧按钮列，无图时等于 `--bg-panel`）。五处容器改吃这对 token，其余一概不动。

`--bg` / `--bg-panel` / `--bg-elevated` 保持不透明：切换模型、切换 cwd、设置弹窗这些浮层的容器底就在这三者里（多数弹窗用的是 `--bg-panel`，与侧栏同源），把它们也调透明就等于让弹窗变成玻璃，正对着正文看得见背景，读不下去。这也是不直接就地改 `--bg-panel` 的原因——同一个 token 上压着两种相反的诉求。

外壳面 `--bg-app` 在有图时置为 `transparent`：它铺满整个视口（`ShellLayout` 的根 div），不透明就等于把背景层整个挡住——负 `z-index` 的图层画在它下面，页面上一点都看不见。清掉它之后，侧栏与卡片之间的空隙露出的是已经模糊、压暗过的图。

漂在容器之上的小控件（终端重命名输入框、关闭按钮）继续用 `--bg`，读作玻璃上的一小块纸。

### 背景是独立 fixed 层，不随滚动

背景层固定铺满视口（`cover`），滚动零重绘。面板透出的是已被模糊、压暗的图，浮层（`--bg-elevated` 一族）再叠 `backdrop-filter` 兜住它盖在清晰正文上的场合。

## Considered options

- **服务端用 sharp 处理图片**：为一个下采样引一个原生依赖；客户端 canvas 一行 `toBlob("image/webp")` 就够，处理后的 blob 上传。
- **URL / 本地路径作为图片来源**：跨域与文件有效期不可控，Web UI 场景下用户填不出有效的本地路径。
- **按强度分档预设（轻/中/重）**：等价于滑杆但更不精确，没有额外价值。

## Consequences

- `PiWorkConfig` 多一个 `wallpaper` 键，进 `SETTINGS_OWNED_KEYS` 白名单与设置 API 校验。
- 数据目录多一个 `wallpapers/` 目录，每张图一个 `<uuid>.webp`；删除即删文件。多机同时改背景没有合并语义，最后写入者胜。
- 删除当前生效的那张时 `active` 落到剩余列表的第一张；一张不剩就回到无图状态。
- 有图时 `html/body` 与外壳面 `--bg-app` 透明、两个容器 token 换半透明值，全部由 `html[data-wallpaper]` 上的规则切换；无图时一切回到现状。
