# ADR-0163: 圆角只有 token 层的一套档位

## 状态

Accepted

## 背景

`app/globals.css` 早就有 `--radius-xs/sm/md/lg/xl/pill` 六档，DESIGN 也写着「圆角只在 token 层定义」。但组件层没跟上：约 85 处写死了数字，而且分布不是随机的——`components/settings/models-config` 一家占 40 处（输入框 5px、卡片 7px、按钮 6px），`subagent-config` 另起一套 6/8/10/12，`scheduler` 与 `channels` 再来 4/6/8。同一个设置页里，相邻两行的圆角差 1~2px，读起来像没对齐而不是有意的层次。

同类问题还有四种写法在表达同一个意思：胶囊有 `var(--radius-pill)`、`999`、`999px`；正圆有 `"50%"`、`height / 2`、`999`；`--panel-radius: 16px` 与 `--radius-lg: 16px` 同值同义两个名字；Tailwind 的 `rounded-md`（6px）与 `rounded`（4px）绕开 token 直接落值。

## 决策

- **组件只引用 token。** `border-radius: var(--radius-*)` 或 `borderRadius: "var(--radius-*)"`，`0` 与 `inherit` 照旧。禁止 `Npx`、禁止裸数字、禁止 `50%`、禁止 `rounded-*` 的默认档位；需要 token 值的 utility 写成 `rounded-[var(--radius-sm)]`。
- **孤儿值向就近档位收，不新增档位。** 4 / 4.5 / 5 / 3 / 2 → `xs`；6 / 7 / 8 / 10 → `sm`；12 → `md`；999 → `pill`；`50%` → `circle`。10px 归 `sm` 不归 `md`：它落点的元素是图标网格项、设置卡片、列表行，抬到 12 会让卡片突然显圆，而降到 8 与同一屏的输入框对齐。
- **状态小方块也跟着收。** 8×8 的圆点、legacy 渲染里的微型条本来是 2 / 3px，统一为 `xs`。它们读的是「有彩色标记」，不是「圆角多少」。
- **胶囊与正圆各有一个来源。** `height / 2` 与 2px 宽竖条（会话拖拽指示）都改 `var(--radius-pill)`：pill 会被浏览器夹到短边一半，与 `height / 2` 等价而不必手算。正圆新增 `--radius-circle: 50%`。
- **`--panel-radius` 只剩一个用法，但值独立。** 它曾经是 `--radius-lg` 的别名（同为 16px），现在只给最外层浮动卡片（侧栏、聊天区、右侧按钮列、右侧面板、终端、会话标签页栏）用，值收到 12px：16px 夹在 10px 内边距与 8px 间隙之间显得过圆，外层该比里面的内容卡片方一档。它与 `--radius-md` 值撞车不是重复——那条管内容卡片与菜单，这条管外壳，调外壳不该带动内容。几何上它仍与 padding / gap 锁在一起，见 ADR-0041。
- **守卫由测试承担。** `tests/unit/radius-tokens.test.ts` 扫 `app/`、`components/`、`lib/`、`hooks/`：token 名列表与顺序、外壳容器与边缘控件必须用 `--panel-radius`、且它必须比 `--radius-lg` 更方，组件里的字面量圆角、非 token 的 `rounded-*` 一律红。

## 后果

- 视觉上唯一可见的变化是「1~2px 的差」被抹平：`models-config` 的 5px 输入框变 4px，7px 卡片变 8px，`subagent-config` 的圆角整体抬到 8/12。
- 最外层浮动卡片的圆角从 16px 收到 12px，并且不再跟 `--radius-lg` 联动：调对话框的圆角不会顺带把外壳一起改圆。贴近外壳的按钮与标签跟它同步，因此 24~26px 高的标签圆角半径接近边长一半，看起来比原来更像胶囊——这是「标签与外壳对齐」的代价，嫌圆就把标签退回 `--radius-sm`。
- 想加一个新圆角档位，必须先进 `app/globals.css` 的 token 段并同步守卫里的名字列表——「顺手写个 6px」这条路被堵死。
- 守卫扫的是源码文本，所以 CSS-in-TS 的模板字符串与 `.module.css` 一视同仁；导出的 PNG 卡片圆角改成从 `getComputedStyle` 读 `--radius-md`，不再带自己的字面量。
