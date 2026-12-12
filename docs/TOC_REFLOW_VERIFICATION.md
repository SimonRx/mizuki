# TOC 回流相关变更考古与手动验证指南

> 适用仓库：Mizuki（Astro 7.1.3 + Swup + Svelte）
>
> 分析基准：当前 HEAD `1c4d76d`（2026-10-21）
>
> 本文同时覆盖“TOC 回流”的两层常见含义：
>
> - **A. 目录自动跟随（follow-scroll）**：页面滚动时，目录高亮跟随，并在活动项超出目录容器可视区时把目录自身滚回可见位置。用户口头常称“目录回流 / 回跟”。
> - **B. 强制回流（forced reflow）治理**：消除滚动、切页、目录重建过程中“写 DOM → 立刻读布局”导致的同步 Layout（强制回流）。
>
> 二者共用同一批代码路径，因此放在同一份文档中验证。若只关心其中一层，可直接跳读第 2 章（历史变更）与第 5 章对应用例。

---

## 0. 结论摘要

1. 与“TOC 回流”直接相关的核心提交只有 3 个，且全部由 `SimonRx` 在 2026-10-16 至 2026-10-17 完成：
   - `16d28c9` `perf(toc): 目录高亮读写分离与差量更新`
   - `add9840` `perf(swup): 压缩切页一次性页面级重算（C −58%）`（其中仅 `SidebarTOC.astro` 部分属于 TOC 回流）
   - `c28ce07` `perf(toc): MobileTOC 滚动期读写分离，消除 offsetTop 强制回流`
2. 在此之前的 `13c872f`、`3c84df2`、`ac8ea06`、`56bf903`、`d47b62a` 属于“目录自动跟随/布局”功能演进，是本次回流治理的前置条件，但不是回流治理本身。
3. 当前实现的关键事实：
   - `MobileTOC` 是唯一做到“滚动期零布局读取”的实现（`offsetTop` 一次性缓存 + `scrollY` + `rAF` + `activeId` guard）。
   - `FloatingTOC`、`SidebarTOC`、`CardTOC` 仍会在滚动/观察回调中读取 `getBoundingClientRect()`，但已改为“先批量读、再统一写”，目标是消除**写后立刻读**造成的强制回流，而不是消除所有布局读取。
   - `SidebarTOC` 在当前文章页被布局规则隐藏（`html[data-layout-variant="post"] #toc-wrapper { display:none }`），且在 banner 壁纸模式下带 `toc-hide`；验证时必须先临时强制显示。
   - `CardTOC` 同时存在移动端/平板/桌面三份实例（同一 `id="card-toc"`），全局选择器会把隐藏实例一并统计，验证时必须先筛选“可见实例”。
4. 验证应以**机制断言**为主（读取次数、重建次数、class 写入差量、调用栈），绝对耗时仅作参考。浏览器版本、CPU 调度、扩展都会显著影响绝对 ms。

---

## 1. 检索范围与方法

### 1.1 检索命令

```powershell
# 提交标题/正文中带 TOC 的提交
git log --all --oneline -i --grep="toc"

# 提交正文中带“回流 / reflow / 读写分离”的提交
git log --all --oneline --grep="回流"
git log --all --oneline -i --grep="reflow"
git log --all --oneline --grep="读写分离"

# 触碰 TOC 相关路径的提交
git log --all --format="%h %ad %s" --date=short -- `
  src/components/features/toc `
  src/utils/tocManager.ts `
  src/styles/toc.css `
  src/components/widgets/card-toc
```

### 1.2 范围界定

| 类别 | 提交 | 是否纳入本文 | 原因 |
| --- | --- | --- | --- |
| 核心回流治理 | `16d28c9`、`add9840`（TOC 部分）、`c28ce07` | 是 | 直接改变 TOC 的读写时序、重建策略与滚动计算 |
| 自动跟随/布局前置 | `13c872f`、`3c84df2`、`ac8ea06`、`56bf903`、`d47b62a` | 是（作为演进背景） | 决定“跟随滚动”是否成立，是回流验证的功能前提 |
| TOC 性能杂项 | `4fe648d` | 仅辨析 | 改的是 Swup 监听去重与浮窗动画，不是 TOC 回流 |
| 项目级回流治理 | `8a42f47`、`615b91b`、`d5563db`、`1d9f42a` | 否 | 未触碰 TOC 文件，属于全局 CSS/动画/打字机等 |
| 更早的 TOC 功能提交 | `7cadf1b`、`bac2e90`、`29c511e`、`8fabbc0`、`6fccd0d` | 否 | 目录基础能力、深度、移动端关闭等，与回流无关 |

### 1.3 版本演进时间线

```text
2025-09-21  29c511e / 7cadf1b / bac2e90   TOC 基础能力与指示器定位修正
2025-10-16  13c872f                      TOC 容器 overflow:auto + scroll-behavior:smooth（自动滚动的前提）
2025-11-19  4fe648d                      优化 TOC 性能（Swup 监听去重、浮窗动画；非回流）
2026-03-21  3c84df2                      TOC init 定时器合并、DOM 查询缓存（减少重复初始化）
2026-03-22  ac8ea06                      滚动容器改用 #toc-inner-wrapper，活动项自动滚动真正生效
2026-04-12  56bf903                      目录滚动边界钳制 + 24px 死区，消除抖动
2026-08-10  d47b62a                      目录层级统一、文章页只保留 CardTOC 常驻
2026-10-13  8a42f47                      项目级：移除无效 GPU 提示与强制回流（不含 TOC 文件）
2026-10-16  615b91b / d5563db           项目级：消除重排/重算放大器、打字机结构变更
2026-10-16  16d28c9                      ★ 三套 TOC 读写分离 + 差量更新 + 签名 Dirty Check
2026-10-17  add9840                      ★ SidebarTOC 切页 Dirty Check（TOC 部分 +19 行）
2026-10-17  c28ce07                      ★ MobileTOC 滚动期零读取 + rAF 合并 + activeId guard
2026-10-19~21                            后续提交均为 banner / 字体 / 图片，无 TOC 回流改动
```

---

## 2. 核心提交逐条拆解

### 2.1 `16d28c9` — 目录高亮读写分离与差量更新

| 项 | 内容 |
| --- | --- |
| 提交 | `16d28c94a0f765a457be815af76456f794bdf567` |
| 时间 | 2026-10-16 20:16:13 +0800 |
| 作者 | SimonRx `<2691195327@qq.com>` |
| 父提交 | `d5563db` |
| 变更 | 4 个文件，+248 / −97 |
| 文件 | `src/components/features/toc/FloatingTOC.astro`、`src/components/features/toc/SidebarTOC.astro`、`src/styles/toc.css`、`src/utils/tocManager.ts` |

#### 2.1.1 解决的问题

改造前，三套目录在滚动/重建时存在三类回流放大：

1. **写后立刻读**：先 `classList.add/remove`，再对同一个/其他元素 `getBoundingClientRect()`，浏览器必须立刻完成样式与布局计算，形成强制同步 Layout。
2. **每次滚动全量写**：`SidebarTOC` / `TOCManager` 对每个目录项逐个 `add/remove("visible")`，即使状态没变也写。
3. **无变化也重建**：`FloatingTOC` 的 `MutationObserver` 每次回调都 `generateTOC()`，全量 `innerHTML` 重建，造成大面积失效与重排。

#### 2.1.2 FloatingTOC 的改动

文件：[FloatingTOC.astro](../src/components/features/toc/FloatingTOC.astro)

- `MutationObserver` 回调增加 **150ms 防抖**，合并同一批 DOM 变更（`L241-L259`）。
- 新增**标题集合签名**与**目录内容容器身份**双重 Dirty Check（`L296-L340`）：
  - 签名由每个标题的 `id + tagName + 归零文本` 拼接，使用不可打印分隔符 `\u0000` / `\u0001`，避免拼接歧义。
  - 签名相同且 `signatureContentEl === this.state.content` 时直接返回，不重建目录、不读取标题 rect。
- 内容容器缺失、标题为空时重置签名，保证后续容器/标题出现时必然重建（`L300-L323`）。
- `updateActiveHeading()` 改为**批量读 → 批量写**（`L261-L294`）：
  - 一次读取 `content.getBoundingClientRect()` 与所有 `.floating-toc-item` 的 `getBoundingClientRect()`。
  - 用 `classList.toggle("active", index === activeIndex)` 统一更新。
  - 活动项超出面板时才 `scrollIntoView({ block: "nearest" })`。
- `reinit()` 断开 observer、清除防抖定时器、重置签名与容器引用，强制下一次重建（`L434-L456`）。
- 注意：`findActiveHeadingIndex()` 内部仍会逐标题读取 `getBoundingClientRect()`；本提交解决的是“写后读交错”与“无变化重建”，**不是** FloatingTOC 的零读取。

#### 2.1.3 SidebarTOC 的改动

文件：[SidebarTOC.astro](../src/components/features/toc/SidebarTOC.astro)

- 移除对 `calculateActiveIndicatorPosition` 的依赖；改为内联批量读取（`L89-L134`）。
- 新增两个状态：
  - `appliedMask: boolean[]`：上一次已应用的逐项 `visible` 状态。
  - `hasActiveClass: boolean`：容器级高亮开关的当前状态。
- `toggleActiveHeading()` 分三段：
  1. **读取阶段**：一次读取 `tocEl`、`tocEntries[min]`、`tocEntries[max]` 的 rect；`top` 用“内容坐标”（含 `tocEl.scrollTop`）。
  2. **写入阶段（差量）**：只对 `desired !== appliedMask[i]` 的条目写 `classList`；集合不变时零写入。
  3. **写入阶段（指示器）**：只切换一次容器类 `has-active`；位置写 `transform: translateY(top)`，高度写动态 `height`。
- 不再使用 `scaleY`：`scaleY` 会非均匀拉伸 `2px dashed` 边框与圆角，导致竖边变粗、圆角变椭圆；改用 `translateY + height`。
- 指示器不再内联 `opacity`；显隐由 `table-of-contents.has-active #active-indicator { opacity:1 }` 驱动。
- 目录重建后重置 `appliedMask`、`hasActiveClass`，并移除 `has-active`（`L361-L369`）。

#### 2.1.4 TOCManager（CardTOC）的改动

文件：[tocManager.ts](../src/utils/tocManager.ts)

- 新增 `visibleMask: boolean[] | null` 与 `hasActiveClass`（`L31-L34`）。
- `updateActiveState()` 重构为“一次读、一次算、一次写”（`L274-L330`）。
  - 读取所有标题 rect、目录内容 rect、指示器、所有目录项 rect，全部存入数组后再改 DOM。
  - `getVisibleHeadingIds()` 改为接收预先读取好的 `{ id, rect }[]`，比较过程中不再读 rect。
  - 用 `desiredVisible` 布尔掩码表达目标集合，再与 `visibleMask` 差量合并。
  - 容器类 `.toc-content.toc-has-active` 只在状态变化时切换一次。
- `updateActiveIndicator()` 改为接收掩码与已缓存 rect（`L332-L373`）：
  - 从掩码中取首个/末个可见项，不依赖“activeItems 数组”。
  - 位置写 `translateY`，高度写动态 `height`；无活动项时由容器类隐藏，不写样式。
- `scrollToActiveItem()` 同样先批量读（容器 rect、目标 rect、`offsetTop`、高度），再 `scrollTo`（`L375-L413`）。
- 指示器 HTML 移除内联 `opacity`（`L213-L215`）。
- 目录内容重建后 `visibleMask = null`（`L220-L230`）。

#### 2.1.5 样式改动

文件：[toc.css](../src/styles/toc.css#L123-L147)

- `.toc-active-indicator`：`top:0`、`opacity:0`、过渡从 `top` 改为 `transform`，高度仍用 `height`。
- 新增 `.toc-content.toc-has-active .toc-active-indicator { opacity:1 }`，把“逐元素写 opacity”改为“容器一次 class 切换”。

#### 2.1.6 预期效果与验收语义

- 滚动时不再出现“写 class 后立刻读 rect”的读写交错。
- 活动集合不变时目录项 class 写入次数为 0。
- 指示器位置/高度仍正确，且虚线边框与圆角不失真。
- 标题集合不变时 FloatingTOC 不再全量重建。
- **不是**“所有 TOC 零布局读取”；Sidebar/Floating/Card 仍需要读取 rect 来计算高亮与指示器。

---

### 2.2 `add9840` — 压缩切页一次性页面级重算（仅 SidebarTOC 部分）

| 项 | 内容 |
| --- | --- |
| 提交 | `add9840820109038f9ebd6f0570e765978f6fa62` |
| 时间 | 2026-10-17 15:25:28 +0800 |
| 作者 | SimonRx `<2691195327@qq.com>` |
| 父提交 | `52f96d6` |
| 全量变更 | 4 个文件，+120 / −42 |
| TOC 变更 | `src/components/features/toc/SidebarTOC.astro`，+19 行 |
| 同提交非 TOC 内容 | 浮动控件可见性下放、Banner `applyInitialKB` 去强制 reflow、`updatePageOverlay` rAF 合并 |

#### 2.2.1 解决的问题

`SidebarTOC` 实例在 Swup 切页时会被 `handleTOCReinit()` 反复调用 `init()` → `regenerateTOC()`。即使两页标题完全相同，也会 `innerHTML = ...` 全量重建，导致切页瞬间整段目录的结构失效、样式重算与 Layout。

#### 2.2.2 改动逻辑

文件：[SidebarTOC.astro](../src/components/features/toc/SidebarTOC.astro#L283-L370)

- 新增 `lastHeadingSignature: string | null`（`L53-L54`）。
- 签名：`id + \u0000 + h{level} + \u0000 + 归一化文本`，条目之间 `\u0001`。
- Dirty Check 条件：
  - `this.dataset.loaded === "true"`（证明当前容器已持有生成内容、容器身份未变）
  - 且 `lastHeadingSignature === signature`
  - 满足则直接 `return`，不重写 `innerHTML`。
- 非文章页、标题为空时重置签名，保证下一次必然重建。
- 重建成功后记录签名并重置差量缓存。

#### 2.2.3 与 Swup 的调用关系

文件：[swup-hooks.ts](../src/scripts/core/swup-hooks.ts#L332-L354)

- `content:replace` → `handleTOCReinit()`。
- 若存在 `#toc-wrapper`，则延迟 `ANIMATION_CONFIG.tocReadyDelay` 调用 `toc.init()` 与 `window.mobileTOCInit()`。
- `toc.init()` 内部先 `regenerateTOC()`，再重新查询 anchor、绑定点击、重新 observe。Dirty Check 只跳过 `innerHTML` 重建，不跳过 observer 重建。

#### 2.2.4 预期效果与验收语义

- 同一页面重复 `init()`（标题未变）时，`#toc` 下不产生 `childList` 变更。
- 切页到标题不同的文章时，仍必须重建一次，目录条目数与新文章一致。
- 标题相同时“不重建”是设计行为，不应误判为“切页后目录没更新”。

---

### 2.3 `c28ce07` — MobileTOC 滚动期读写分离，消除 offsetTop 强制回流

| 项 | 内容 |
| --- | --- |
| 提交 | `c28ce07cc9f3039d728bf35df9fbc0328da02a02` |
| 时间 | 2026-10-17 22:04:07 +0800 |
| 作者 | SimonRx `<2691195327@qq.com>` |
| 父提交 | `301b645` |
| 变更 | 2 个文件，+59 / −33 |
| 文件 | `src/components/features/toc/MobileTOC.svelte`、`src/components/features/toc/hooks/useMobileTOC.ts` |

#### 2.3.1 解决的问题

改造前，`MobileTOC` 的 `scroll` 回调每次都会：

1. `document.querySelectorAll("h1, h2, ..., h6")` 全量查询；
2. 对每个标题读取 `offsetTop`；
3. 无条件写响应式 `activeId`。

`offsetTop` 是布局属性，读取会强制浏览器完成待处理的布局；滚动期间每个事件都读 N 次，形成持续强制回流。

#### 2.3.2 改动逻辑

文件：[MobileTOC.svelte](../src/components/features/toc/MobileTOC.svelte#L28-L105)

- 新增三个非响应式状态：
  - `headingPositions: { id, top }[] | null`：标题位置缓存。
  - `lastActiveId: string`：上次写出的高亮 id。
  - `rafPending: boolean`：同一帧只调度一次。
- `cacheHeadings()`（`L57-L69`）：
  - 一次性 `querySelectorAll` 并读取 `offsetTop - 100`。
  - `offsetTop` 相对 `offsetParent`，滚动过程中不变，因此只需在初始化/切页后重建。
- `updateActiveHeading()`（`L75-L93`）：
  - 缓存不存在时懒加载；
  - 滚动期只读 `window.scrollY` 与内存数组；
  - `currentActiveId !== lastActiveId` 才写 Svelte 状态。
- `onScroll()`（`L98-L105`）：`requestAnimationFrame` 合并，`passive: true`。
- `init()`（`L202-L227`）：切页后置空 `headingPositions` 与 `lastActiveId`，下次滚动 lazy 重建。
- 删除 `useMobileTOC.ts` 中无人调用的 `updateActiveHeading()` 死代码（−21 行）。

#### 2.3.3 预期效果与验收语义

- 缓存建立后，滚动期间 `MobileTOC` 对 `offsetTop` / `getBoundingClientRect` / `querySelectorAll` 的调用次数为 **0**。
- 每帧最多一次高亮计算；`activeId` 未变化时不产生组件更新。
- `IntersectionObserver` 仍会独立写 `activeId`（`L107-L133`），因此“滚动路径零读取”不等于“整个组件只依赖滚动路径”。
- 切页后首次滚动会触发一次缓存重建（允许读取）。

---

## 3. 功能侧前置提交（自动跟随滚动）

这些提交不是“回流治理”，但决定了目录跟随/自动滚动是否存在，验证功能性时不可忽略。

### 3.1 `13c872f` — 让目录容器可滚动

| 项 | 内容 |
| --- | --- |
| 时间 | 2025-10-16 22:45:49 +0800 |
| 作者 | misaka10843 |
| 变更 | `src/components/widget/TOC.astro`，+15 / −1 |

- 为 `table-of-contents#toc` 增加 `max-height:100%; overflow:auto; scroll-behavior:smooth`。
- 这是后续 `scrollTo({ behavior:"smooth" })` 能生效的 CSS 前提。

### 3.2 `3c84df2` — TOC 初始化合并定时器

| 项 | 内容 |
| --- | --- |
| 时间 | 2026-03-21 22:06:36 +0800 |
| 作者 | matsuzaka-yuki |
| 变更 | `src/scripts/core/swup-hooks.ts` 等，+80 / −33 |

- 桌面 TOC 与移动 TOC 原本各起一个 `setTimeout`，合并为一个定时器。
- 新增 Swup 元素查询缓存 `getCachedElement()`，`content:replace` 时清空。
- 目标是减少切页瞬间的重复初始化与 DOM 查询。

### 3.3 `ac8ea06` — 修复右侧 TOC 无法滚动 / 活动项自动滚动失效

| 项 | 内容 |
| --- | --- |
| 时间 | 2026-03-22 01:52:04 +0800 |
| 作者 | 我叫石头鱼 |
| 变更 | `SidebarTOC.astro` + `MainGridLayout.astro`，+204 / −120（TOC 部分约 +3 / −2） |

- 新增 `scrollContainer`，优先取 `#toc-inner-wrapper`，否则退回目录元素自身。
- `tocHeight` 与 `scrollTo` 都改用真正的滚动容器，解决“目录本身不滚动，外层容器才滚动”的问题。
- 没有这个修复，`scrollToActiveHeading()` 的自动跟随不会真正生效。

### 3.4 `56bf903` — 目录滚动边界与平滑度

| 项 | 内容 |
| --- | --- |
| 时间 | 2026-04-12 04:26:10 +0800 |
| 作者 | alisa22580 |
| 变更 | `SidebarTOC.astro` 等，+22 / −2 |

- 计算 `maxTop = scrollHeight - clientHeight` 并钳制 `top`，避免越界。
- 增加 24px 死区：目标位移小于一个行高时不触发滚动，减少 active 更新抖动。
- 验收时“目录不滚动”可能是 24px 死区生效，不一定是故障。

### 3.5 `d47b62a` — 目录层级与布局统一

| 项 | 内容 |
| --- | --- |
| 时间 | 2026-08-10 11:48:14 +0800 |
| 作者 | Dawn6666666 |
| 变更 | `CardTOC.astro`、`MainGridLayout.astro`、`layout-responsive.css`、`variables.styl`、`tests/layout-regressions.test.mjs`，+43 / −5 |

- 文章页保留左侧 `CardTOC` 作为唯一常驻主目录。
- 用 `html[data-layout-variant="post"] #toc-wrapper { display:none }` 隐藏正文外侧的第二套桌面目录。
- `CardTOC` 改为读取 `siteConfig.toc.depth`，消除硬编码三级目录。
- `--toc-width` 用 `clamp(0rem, ..., 22rem)` 限制外置目录宽度。
- 回归测试见 [layout-regressions.test.mjs](../tests/layout-regressions.test.mjs#L474-L486)。

### 3.6 `4fe648d` — 名为“优化 toc 性能”，但不属于回流治理

| 项 | 内容 |
| --- | --- |
| 时间 | 2025-11-19 21:33:24 +0800 |
| 作者 | matsuzakayuki |
| 变更 | `MobileTOC.svelte`、`theme-optimizer.js`、`panel-manager.ts`，+109 / −90 |

- MobileTOC 只保留 `page:view` 监听，避免与 `content:replace` / `animation:in:end` 重复初始化。
- panel-manager 在主题切换期间跳过动画，但仍保留 `panel.offsetHeight` 强制重排。
- 该提交改善的是监听器重复注册与主题切换体验，不是 TOC 滚动回流；不要把它计入“回流治理”。

---

## 4. 当前实现快照

### 4.1 组件矩阵

| 组件 | 入口/位置 | 显示条件 | 高亮数据源 | 目录自身跟随 | 回流治理状态 |
| --- | --- | --- | --- | --- | --- |
| `CardTOC` | 左侧栏 sticky 组件，`sidebarConfig.components.left` | 文章页 + 对应断点侧栏可见 | `IntersectionObserver` + 标题 rect | 是，`scrollToActiveItem()`，100ms 防抖 | 批量读 + 掩码差量 + 容器类 |
| `FloatingTOC` | 右下浮动控件，`toc.floating` | `toc.enable && toc.floating`，有标题时按钮去 `hide` | 滚动位置 + 标题 rect | 是，仅面板打开时，`scrollIntoView` | 150ms 防抖 + 签名 Dirty Check + 批量读写 |
| `MobileTOC` | 导航栏，`toc.mobileTop`，`client:only` | `<lg`（按钮带 `lg:hidden!`） | `IntersectionObserver` + 滚动缓存 | 否（仅高亮） | 零读取滚动 + rAF + guard |
| `SidebarTOC` | 右侧外置目录 `#toc-wrapper` | `toc.desktopSidebar` 且 `≥xl`；文章页被 CSS 隐藏 | `IntersectionObserver` + 容器 rect | 是，`#toc-inner-wrapper.scrollTop`，100ms 节流 + 24px 死区 | 批量读写 + 掩码差量 + 签名 Dirty Check |

### 4.2 关键选择器

| 用途 | 选择器 |
| --- | --- |
| 文章内容容器 | `#post-container` |
| 正文 Markdown 容器 | `.custom-md` / `.prose` / `.markdown-content` |
| CardTOC 根/内容/指示器 | `[data-card-toc-root]` / `[data-card-toc-content]` / `[data-card-toc-indicator]` |
| CardTOC 条目/可见态/容器高亮 | `a.toc-item` / `.toc-item.visible` / `.toc-content.toc-has-active` |
| 浮动 TOC | `#floating-toc-btn` / `#floating-toc-panel` / `#floating-toc-content` / `.floating-toc-item` |
| 移动 TOC | `#mobile-toc-switch` / `#mobile-toc-panel` / `#mobile-toc-panel .toc-item` |
| 侧栏 TOC | `#toc-wrapper` / `#toc-inner-wrapper` / `table-of-contents#toc` / `#active-indicator` |
| 侧栏 TOC 容器高亮 | `table-of-contents.has-active` |

### 4.3 一个重要事实：三份 CardTOC 实例

`SidebarColumn` 会为 mobile / tablet / desktop 三个断点各渲染一组 sticky 组件，`CardTOC` 默认位于 `sticky`，因此同一页面可能同时存在 3 个 `[data-card-toc-root]`，且 `WidgetLayout` 的 `id="card-toc"` 重复。

验证时必须使用“可见实例”：

```js
const visibleRoot = [...document.querySelectorAll("[data-card-toc-root]")]
  .find((el) => el.getClientRects().length > 0);
```

否则你会把隐藏实例的条目一起计数，得到 24、36 之类的“异常”数字。

### 4.4 另一个事实：SidebarTOC 在文章页默认不可见

- [layout-responsive.css](../src/styles/layout-responsive.css#L13-L18) 在 `html[data-layout-variant="post"]` 下隐藏 `#toc-wrapper`。
- 当前 `wallpaperMode.defaultMode` 为 `banner`，`#toc-wrapper` 还会带 `toc-hide`（`opacity:0; pointer-events:none`，见 [main.css](../src/styles/main.css#L353-L356)）。
- 因此正常打开文章页时看不到右侧 TOC 是**预期行为**；验证 SidebarTOC 需要临时强制显示（见 5.2 V6）。

### 4.5 残留观察

- [useTocScroll.ts](../src/components/features/toc/hooks/useTocScroll.ts#L86-L99) 的 `calculateActiveIndicatorPosition()` 与 `scrollActiveIntoView()` 在 16d28c9 后已无调用方，仅作为导出残留；不影响运行，但验证时不要以它们为参考。
- `FloatingTOC` 仍每 50ms（节流）读取标题与链接 rect；`MobileTOC` 是唯一严格零读取的实现。
- `MobileTOC` 同时存在 `IntersectionObserver` 与滚动缓存两条高亮路径；两者最终都写 `activeId`，验收时以最终 DOM 高亮为准。
- `MobileTOC` 的 `headingPositions` 只在初始化/切页时失效；字体替换、懒加载图片改变上方布局、横竖屏切换后，缓存的 `offsetTop` 可能过期，表现为高亮偏移。此时重新调用 `window.mobileTOCInit()` 或刷新页面即可恢复；这不是回流 bug，而是缓存失效策略的已知边界。
- `CardTOC.astro` 中的 `swup:contentReplaced` 监听不会触发：Swup 4 派发的 DOM 事件名是 `swup:content:replace`。实际切页重建依赖 `@swup/astro` 派发的 `astro:after-swap` / `astro:page-load`。验证时不要以 `swup:contentReplaced` 是否触发作为判据。

---

## 5. 手动验证指南

### 5.1 前置准备

#### 5.1.1 环境

| 项 | 要求/建议 |
| --- | --- |
| 操作系统 | Windows PowerShell（本文命令按 PowerShell 编写） |
| Node | ≥ 22（本机实测 `v24.16.0`） |
| 包管理器 | `pnpm`（仓库 `preinstall` 强制 `only-allow pnpm`；本机 `11.5.3`） |
| 浏览器 | Chrome / Edge 最新稳定版；建议无痕窗口并禁用扩展 |
| 屏幕 | 至少能设置 1440×900 与 390×844 两种视口 |
| 网络 | 本地开发无需外网；若配置了第三方挂件/评论，建议只验证 TOC 相关区域 |

#### 5.1.2 安装与启动

```powershell
# 在仓库根目录
pnpm install

# 开发模式（首次编译约 20~30 秒）
pnpm dev --port 4321
```

看到以下输出即就绪：

```text
astro  v7.1.3 ready in ...
┃ Local    http://localhost:4321/
```

生产模式（可选，用于排除 dev HMR 干扰）：

```powershell
pnpm build
pnpm preview --port 4321
```

注意：

- `pnpm build` 会执行字体子集、Astro build、pagefind 与字体校验，耗时明显更长，并可能改写 `public/fonts/*` 与 `src/styles/fonts.css`；验证后不要把这些构建产物误提交。
- 当前工作区可能存在字体构建产物改动（`git status` 可见），与 TOC 验证无关。
- 若 `.env` 未设置 `CONTENT_REPO_URL`，`predev` 会提示“使用本地内容”，属正常。

#### 5.1.3 测试页面

| 页面 | URL | 用途 |
| --- | --- | --- |
| Markdown 教程 | `http://localhost:4321/posts/markdown-tutorial/` | 主测试页。长文、44 个带 id 标题，适合高亮/跟随/指示器 |
| MDX 指南 | `http://localhost:4321/posts/content-pipeline-fixture/` | SPA 切页对比。13 个标题，与主测试页标题集合不同 |
| 加密文章（可选） | `http://localhost:4321/posts/encrypted-post/` | 解密后 `password:decrypted` 触发 CardTOC 重建 |
| 首页 | `http://localhost:4321/` | 移动端 TOC 面板应显示文章列表，而不是目录 |

本机在 `markdown-tutorial` 上实测：

- `#post-container` 内带 id 标题总数：44。
- 默认 `toc.depth = 2` 时，目录条目约 12 条（以实际层级过滤结果为准）。
- 页面总高度约 26445px（1440 宽附近会变化）。

条目数不要硬编码，统一用下面的公式核对：

```js
const headings = [...document.querySelectorAll("#post-container h1[id], #post-container h2[id], #post-container h3[id], #post-container h4[id], #post-container h5[id], #post-container h6[id]")];
const levels = headings.map((h) => Number(h.tagName[1]));
const min = Math.min(...levels);
const depth = window.siteConfig?.toc?.depth ?? 3;
const expected = headings.filter((h) => Number(h.tagName[1]) < min + depth).length;
console.log({ total: headings.length, min, depth, expected });
```

#### 5.1.4 配置基线

文件：[siteConfig.ts](../src/config/siteConfig.ts#L195-L202)

```ts
toc: {
  enable: true,
  mobileTop: true,
  desktopSidebar: true,
  floating: true,
  depth: 2,
  useJapaneseBadge: false,
}
```

- `depth` 会影响条目数；验证 CardTOC/SidebarTOC 的“目录自身跟随”时，建议临时改为 `3`，让目录高度超过容器（默认 `CardTOC` 的 `.toc-scroll-container` 为 `max-height:50vh`）。
- 修改 `src/config/siteConfig.ts` 后，建议停止并重启 `pnpm dev`，避免 HMR 只更新部分模块。
- 若启用了内容仓库配置覆盖，确认实际生效的是 `src/config/siteConfig.ts` 还是覆盖后的配置；可在控制台查看 `window.siteConfig.toc`（`ConfigCarrier` 会输出 `TOC Config:`）。
- 测试完成后恢复原配置。

#### 5.1.5 视口与断点

| 视口 | 预期可见目录 |
| --- | --- |
| 1440×900 | 左侧 `CardTOC`；右侧 `SidebarTOC` 被 `data-layout-variant="post"` 隐藏；浮动 TOC 按钮可见 |
| 1920×1080 | 左侧 `CardTOC`；外置目录宽度受 `clamp(..., 22rem)` 限制；文章页右侧仍隐藏 |
| 1024×768 | `<1280`，右侧外置目录不显示；`MobileTOC` 在 `≥1024` 时被 `lg:hidden!` 隐藏；观察断点边界 |
| 390×844 | 导航栏 `MobileTOC` 按钮；`CardTOC` 可能在移动端侧栏组内出现；浮动控件仍可见 |

#### 5.1.6 验证前的清洁动作

1. 使用无痕窗口，只保留一个标签页。
2. 关闭 “Disable cache” 之外的实验性选项；需要冷启动对比时再开。
3. 确认控制台没有旧错误；每次切页后清空控制台再记录。
4. 记录当前 `git rev-parse --short HEAD`，确保验证对象与文档一致。

```powershell
git rev-parse --short HEAD
git status --short
```

> **工作区提醒**：截至本文生成时，工作区存在未提交的“长距离锚点落点校正”（`alignAnchorAfterScroll`，涉及 `navigation-utils.ts`、`swup-hooks.ts` 与四处 `scrollToHeading` 调用点）、`scroll-margin-top: 5rem` 以及字体构建产物。本文的历史分析基于 HEAD `1c4d76d`；这些本地改动不属于 TOC 回流治理，但会延长点击目录后的平滑滚动稳定时间，并可能使 hash 不更新。判定时以最终落点、高亮和目录跟随为准，不要以 hash 或固定毫秒数作为通过条件。若需要严格复现 HEAD 行为，请使用干净的 `1c4d76d` 检出或 5.4 节的独立工作树。

---

### 5.2 验证用例

建议先做“快速冒烟”（V1、V2、V3、V5、V7、V8），再做完整回归（V4、V6、V9）。

#### V1 — 首屏渲染与条目完整性（桌面）

**步骤**

1. 1440×900 打开 `/posts/markdown-tutorial/`，等待 1.5s。
2. 执行：

```js
const root = [...document.querySelectorAll("[data-card-toc-root]")]
  .find((el) => el.getClientRects().length > 0);
const items = [...root.querySelectorAll("a.toc-item")];
console.log({
  visibleRoot: !!root,
  count: items.length,
  texts: items.slice(0, 5).map((a) => a.textContent.trim()),
});
```

3. 检查浮动 TOC：

```js
const btn = document.getElementById("floating-toc-btn");
console.log({
  exists: !!btn,
  hidden: btn?.classList.contains("hide"),
  items: document.querySelectorAll("#floating-toc-content .floating-toc-item").length,
});
```

**预期**

- 可见 `CardTOC` 存在，条目数等于 5.1.3 公式计算值；条目文本顺序与文章标题顺序一致。
- 一级标题显示数字/假名 badge，二级显示方点，三级显示小方点；`depth=2` 时没有三级条目。
- 文章页右侧 `#toc-wrapper` 不可见（`display:none`），这是 `d47b62a` 的设计。
- 浮动 TOC 按钮存在且不带 `hide`；面板初始不显示（无 `show`），内部条目数与 CardTOC 一致。
- 控制台无 TOC 相关异常。

**失败判定**

- 条目为 0、条目数与公式不符、顺序错乱。
- 同时出现两套可见常驻目录（左侧 CardTOC + 右侧 SidebarTOC）。
- 浮动按钮带 `hide` 但页面有标题。
- 出现 `Uncaught` 或组件重复注册错误。

**排查**

- 先确认 `#post-container` 与带 id 标题数量。
- 确认 `window.siteConfig.toc` 的 `depth`。
- 确认不是把三个隐藏 CardTOC 实例一起计数。
- 检查是否在非 `/posts/` 路径（`extractHeadings` 依赖 `#post-container`）。

---

#### V2 — CardTOC 高亮与指示器（功能正确性）

**步骤**

1. 1440×900 打开主测试页。
2. 依次滚动到 25%、50%、90% 位置，每次等待 300ms。
3. 每个位置执行：

```js
const root = [...document.querySelectorAll("[data-card-toc-root]")]
  .find((el) => el.getClientRects().length > 0);
const content = root.querySelector("[data-card-toc-content]");
const indicator = root.querySelector("[data-card-toc-indicator]");
const visible = [...content.querySelectorAll("a.toc-item")].filter((a) => a.classList.contains("visible"));

const first = visible[0];
const last = visible[visible.length - 1];
const contentRect = content.getBoundingClientRect();
console.log({
  visibleCount: visible.length,
  hasActiveClass: content.classList.contains("toc-has-active"),
  indicatorOpacity: getComputedStyle(indicator).opacity,
  transform: indicator.style.transform,
  height: indicator.style.height,
  expectedTop: first ? first.getBoundingClientRect().top - contentRect.top : null,
  expectedHeight: first && last ? last.getBoundingClientRect().bottom - first.getBoundingClientRect().top : null,
});
```

**预期**

- `visible` 条目数量可以为 0~N；有活动项时集合应连续。
- `visibleCount > 0` ⇔ `toc-has-active` 存在 ⇔ 指示器 `opacity` 过渡到 1。
- `indicator.style.transform` 为 `translateY(xpx)`；`height` 为 `ypx`，与 `expectedTop` / `expectedHeight` 误差 ≤ 1px（等待过渡结束后）。
- `visibleCount === 0` 时容器无 `toc-has-active`，指示器不显示。

**失败判定**

- 有可见条目但 `toc-has-active` 缺失，或指示器仍 `opacity:0`。
- `transform` 仍为 `none`、`height` 仍为 `auto`（且已排除隐藏实例）。
- 高亮集合不连续（跨过中间多个条目）。
- 指示器高度明显不等于首末可见项跨度（> 2px）。

**排查**

- 确认取到的是可见实例；隐藏实例的 rect 高度为 0，`updateActiveIndicator()` 会提前返回。
- 确认页面已完成入场动画（TOC 初始化有 300ms 兜底）。
- 若使用 `contain: layout` 或 `content-visibility` 的浏览器版本有差异，先等待一帧再读取。

---

#### V3 — CardTOC 目录自身跟随（“回流/回跟”）

**前置**

- 将 `toc.depth` 临时改为 `3` 并重启，或把视口高度降到 700 左右，使目录条目总高度超过 `.toc-scroll-container` 的 `max-height:50vh`。
- 确认目录容器确实可滚动：

```js
const root = [...document.querySelectorAll("[data-card-toc-root]")]
  .find((el) => el.getClientRects().length > 0);
const scroller = root.querySelector(".toc-scroll-container");
console.log({
  clientHeight: scroller.clientHeight,
  scrollHeight: scroller.scrollHeight,
  scrollable: scroller.scrollHeight > scroller.clientHeight + 1,
});
```

**步骤**

1. 记录 `scroller.scrollTop`。
2. 用鼠标滚轮或 `PageDown` 把页面滚到文章 60%~80% 区域，等待 300ms。
3. 再次读取 `scroller.scrollTop`，并检查首个 `visible` 条目是否在容器可视区内。
4. 点击一个靠后的目录条目，等待平滑滚动结束（约 800ms；若工作区启用了未提交的锚点校正逻辑，最多等待 8s 或等到 `scrollend`），检查页面落点、目标 `visible`、容器 `scrollTop`；hash 是否变化不作为通过条件。

**预期**

- 页面滚动导致活动项落到目录容器可视区外时，`scroller.scrollTop` 发生变化，首个可见条目回到容器内（`scrollToActiveItem` 将其滚到中间附近）。
- 若活动项一直在容器内，`scrollTop` 可以不变；这不是失败。
- 点击条目后页面滚动到对应标题（顶部偏移约 80px，受 `scroll-margin-top` 与站点锚点校正影响可略有差异），目标条目获得 `visible`。TOC 点击通常被 `preventDefault`，hash 可能不变，不作为判定条件。
- 目录自身滚动使用平滑行为，无跳变。

**失败判定**

- 页面已滚到很靠后、活动项明显在容器外，`scrollTop` 仍为 0 或不变。
- `scrollTop` 越界（超过 `scrollHeight - clientHeight`）。
- 点击条目后页面未滚动、目标未高亮（hash 未变不算失败）。
- 出现明显往复抖动（通常是 24px 死区逻辑被绕过或 IntersectionObserver 反复触发）。

**排查**

- 确认 `scrollable: true`；目录不够长时不会触发跟随。
- 确认用可见实例的 `.toc-scroll-container`。
- 确认 `TOCManager.setupObserver()` 已运行（`init()` 在 `DOMContentLoaded`/Swup 事件后 100ms 再次执行）。
- 点击后若立即再次滚动页面，`scrollToActiveItem` 的 100ms 定时器可能被后续更新覆盖，等待稳定后再判定。

---

#### V4 — FloatingTOC 打开、高亮、跟随

**步骤**

1. 1440×900 打开主测试页，确认 `#floating-toc-btn` 存在且无 `hide`。
2. 用真实点击或 `document.getElementById("floating-toc-btn").click()` 打开面板。
   - 不要只用 `window.toggleFloatingTOC()`，它只切换 class，不会同步实例的 `state.isOpen`，会导致后续跟随判断失效。
3. 检查面板与条目：

```js
const panel = document.getElementById("floating-toc-panel");
const items = [...document.querySelectorAll("#floating-toc-content .floating-toc-item")];
console.log({
  show: panel.classList.contains("show"),
  visibility: getComputedStyle(panel).visibility,
  count: items.length,
  active: items.filter((a) => a.classList.contains("active")).map((a) => a.textContent.trim()),
});
```

4. 页面滚动到 50%、90%，每次等待 300ms，观察 `.active` 与面板 `scrollTop`。
5. 按 `Escape` 或点击面板外关闭；再次滚动，观察面板 `scrollTop` 是否变化。

**预期**

- 点击后面板获得 `show`，`visibility:visible`，条目数与 CardTOC 一致。
- 任意时刻**恰好一个** `.floating-toc-item.active`（`findActiveHeadingIndex` 返回单个索引）。
- 面板打开且活动项超出面板可视区时，`#floating-toc-content.scrollTop` 变化；面板关闭时不跟随。
- 点击条目：面板关闭，页面滚动到标题（偏移 80px）；hash 是否变化不作为判定条件。
- `Escape` 与点击外部均可关闭。

**失败判定**

- 点击后无 `show` / 仍 `visibility:hidden`。
- 多个或零个 `.active`。
- 面板打开时活动项在可视区外但 `scrollTop` 不变。
- 关闭后仍发生面板滚动（说明 `state.isOpen` 与实际 class 状态不一致）。
- 点击条目后未关闭或未滚动。

**排查**

- 若按钮被浮动控件折叠逻辑遮挡，先检查 `.floating-control-item[data-control-key="toc"]` 是否有 `is-collapsed`。
- 若用 `window.toggleFloatingTOC()` 打开后跟随失效，这是预期差异；改用 `btn.click()`。
- 检查 `#floating-toc-content` 是否真的可滚动（`scrollHeight > clientHeight`）。
- 检查 `#floating-toc-content` 是否被 Swup 替换后未重新绑定；`reinit()` 会重新取元素。

---

#### V5 — MobileTOC 滚动高亮与移动端交互

**步骤**

1. 视口设为 390×844，打开主测试页。
2. 确认导航栏按钮：

```js
const btn = document.getElementById("mobile-toc-switch");
console.log({
  exists: !!btn,
  display: btn ? getComputedStyle(btn).display : null,
  viewport: window.innerWidth,
});
```

3. 打开面板，检查条目数与标题：

```js
const panel = document.getElementById("mobile-toc-panel");
console.log({
  show: !panel.classList.contains("float-panel-closed"),
  count: panel.querySelectorAll(".toc-item").length,
  first: panel.querySelector(".toc-item")?.textContent.trim(),
});
```

4. 保持面板打开，页面滚动到 30%、60%、90%，每次等待 300ms，统计 `.toc-item.active`。
5. 点击一个条目；返回首页 `/` 再打开面板，检查是否显示文章列表。

**预期**

- `390` 宽下按钮可见；`≥1024` 宽时按钮被 `lg:hidden!` 隐藏。
- 文章页面板条目数与层级过滤结果一致；任意时刻恰好一个 `.toc-item.active`。
- 高亮阈值：`scrollY >= heading.offsetTop - 100` 时切换（首个满足条件的标题）。
- `MobileTOC` 不自动滚动面板（无 `scrollToActiveItem`），需要用户手动滚动目录；这是当前设计，不是失败。
- 点击条目：面板关闭，页面滚动到标题；hash 是否变化不作为判定条件。
- 首页面板显示文章列表（`.post-item`），不显示目录条目。

**失败判定**

- 按钮存在但被 `display:none` 覆盖（非 `≥1024` 的预期情况）。
- 面板条目为 0 或与深度配置不符。
- 滚动后无 active、多个 active、active 明显错位。
- 首页仍显示目录条目，或文章页显示文章列表。
- 点击后页面未滚动 / 面板未关闭。

**排查**

- 确认 `window.siteConfig.toc.mobileTop === true`，且 `toc.enable === true`。
- `MobileTOC` 是 `client:only="svelte"`；JS 未水合时不会有面板。
- 切页后等待 `page:view` + 200ms；首次滚动会 lazy 建立缓存。
- 若切页后 active 错位，调用 `window.mobileTOCInit()` 再滚动一次，观察是否恢复（用于区分“缓存未重建”与“选择器错误”）。

---

#### V6 — SidebarTOC 强制显示后的高亮与跟随

**前置说明**

文章页默认隐藏 `#toc-wrapper`，且 banner 壁纸模式下带 `toc-hide`。本用例通过 DevTools 临时解除，不修改仓库文件。

**步骤**

1. 1440×900 打开主测试页，等待 1.5s。
2. 在控制台执行：

```js
document.documentElement.dataset.layoutVariant = "default";
document.querySelector("#toc-wrapper")?.classList.remove("toc-hide");
```

3. 等待 300ms，检查：

```js
const toc = document.querySelector("table-of-contents#toc");
const indicator = toc?.querySelector("#active-indicator");
console.log({
  wrapperDisplay: getComputedStyle(document.querySelector("#toc-wrapper")).display,
  anchors: toc?.querySelectorAll('a[href^="#"]').length,
  hasActive: toc?.classList.contains("has-active"),
  transform: indicator?.style.transform,
  height: indicator?.style.height,
});
```

4. 滚动到 50%、90%，观察 `has-active`、指示器、以及 `#toc-inner-wrapper.scrollTop`。
5. 点击一个靠后的目录条目，检查是否抑制自动跟随直到目标区块进入视口。

**预期**

- `#toc-wrapper` 变为可见（`display:block`），目录锚点数与深度过滤结果一致。
- 有活动项时 `table-of-contents.has-active` 存在，指示器 `translateY` + `height` 有值，`opacity` 过渡到 1。
- 活动项超出 `#toc-inner-wrapper` 可视区时，容器 `scrollTop` 变化；位移 <24px 时不滚动（死区）。
- 点击条目后，`anchorNavTarget` 被设置，自动跟随暂停；目标区块进入视口后恢复。
- 指示器虚线边框与圆角不被拉伸（`translateY + height` 的结果）。

**失败判定**

- 强制显示后仍无锚点（说明初始化时 `extractHeadings()` 失败）。
- `has-active` 存在但指示器无 `transform` / `height`。
- 活动项在容器外且 `#toc-inner-wrapper.scrollTop` 不变。
- 点击后自动跟随立刻把目录抢回旧位置（`anchorNavTarget` 逻辑失效）。
- 指示器边框明显失真（若误用了 `scaleY`）。

**排查**

- 确认视口 ≥1280；`#toc-wrapper` 的 `hidden xl:block` 需要 `xl`。
- 确认 `#toc-wrapper` 同时移除了 `toc-hide` 与 `data-layout-variant="post"` 的隐藏规则。
- 确认 `table-of-contents` 的 `init()` 已执行；若目录为空，检查 `#post-container` 标题与 `regenerateTOC()` 的重试（3×120ms）。
- 若 `#toc-inner-wrapper` 不可滚动，说明目录条目不足；临时把 `depth` 改为 `3`。

---

#### V7 — SPA 切页、重建与 Dirty Check

**步骤 A：切页必须更新**

1. 打开主测试页，记录可见 `CardTOC` 条目数与首条文本。
2. 点击导航栏/文章中的一个站内文章链接，切到 `/posts/content-pipeline-fixture/`。
3. 等待 500ms，重新读取可见 `CardTOC` 条目数与首条文本。
4. 再切回主测试页，重复读取。

**预期**

- 每次切页后条目数、首条文本与当前页面标题集合一致。
- 不出现上一页残留条目、重复条目或空目录。
- `table-of-contents#toc` 仍在 DOM 中；`#floating-toc-content` 重新生成。

**步骤 B：同一标题集合重复 init 不得重建（SidebarTOC）**

```js
const toc = document.querySelector("table-of-contents#toc");
let childListCount = 0;
const mo = new MutationObserver((muts) => {
  childListCount += muts.filter((m) => m.type === "childList").length;
});
mo.observe(toc, { childList: true, subtree: true });

toc.init();
await new Promise((r) => setTimeout(r, 400));
const first = childListCount;
childListCount = 0;
toc.init();
await new Promise((r) => setTimeout(r, 400));
const second = childListCount;
mo.disconnect();
console.log({ first, second }); // 同一标题集合、同一容器：第二次应为 0
```

**预期**

- `second === 0`；若 `first` 也为 0，说明页面加载后签名已一致，同样是 Dirty Check 生效。
- 追加一个真实标题后再 `init()`，应产生 `childList` 变更（证明不是“永久跳过”）：

```js
const probe = document.createElement("h2");
probe.id = "toc-probe-heading";
probe.textContent = "TOC Probe Heading";
document.querySelector("#post-container").appendChild(probe);

childListCount = 0;
toc.init();
await new Promise((r) => setTimeout(r, 400));
console.log("after adding heading:", childListCount); // 应 > 0
console.log("probe in toc:", !!toc.querySelector('a[href="#toc-probe-heading"]'));

probe.remove();
toc.init();
```

**步骤 C：FloatingTOC 非标题变更不得重建**

```js
const content = document.getElementById("floating-toc-content");
let count = 0;
const mo = new MutationObserver((muts) => (count += muts.length));
mo.observe(content, { childList: true });

const probe = document.createElement("div");
probe.textContent = "non-heading mutation";
document.querySelector("#post-container").appendChild(probe);
await new Promise((r) => setTimeout(r, 400));
console.log("after non-heading mutation:", count); // 应为 0

probe.remove();
mo.disconnect();
```

**预期**

- 非标题 DOM 变更（且标题集合未变）在 150ms 防抖后触发 `generateTOC()`，但签名相同 → 直接返回，`#floating-toc-content` 无 `childList` 变更。
- 追加真实标题后，等待 400ms，`#floating-toc-content` 应出现新条目。

**失败判定**

- 切页后条目仍为上一页数量/文本。
- 同一标题集合 `init()` 第二次仍产生大量 `childList` 变更。
- 非标题变更导致 FloatingTOC 全量重建。
- 追加标题后目录仍不更新（Dirty Check 误判）。

**排查**

- 确认当前确实在文章页，`#post-container` 存在。
- 确认切页是由 Swup 完成（`window.swup` 存在），而不是整页刷新；整页刷新本来就会重建。
- 确认 `dataset.loaded === "true"`；若为 `false`，Dirty Check 不会跳过。
- FloatingTOC 的 observer 监听的是 `#post-container` 的 `childList + subtree`；只改 class/style 不会触发。

---

#### V8 — 回流治理的机制验证

本用例用于证明“有效”，不以绝对耗时为唯一标准。

##### V8.1 DevTools Performance 录制

1. 打开 DevTools → Performance。
2. CPU 选择 **4× slowdown**；关闭不必要的扩展；不要同时开 React/Vue DevTools。
3. 点击 Record，等待 1s，从文章顶部滚动到底部（滚轮或 `PageDown`），持续约 10~15s，停止。
4. 在 Main 轨道中：
   - 搜索 `scroll` / `Event: scroll`，查看其 Call Tree。
   - 查看是否存在 `Layout` 任务被 scroll 回调**同步**触发。
   - 查看 Console 中是否有 `[Violation] 'scroll' handler took ...` 或 `Forced reflow while executing JavaScript ...`。
5. 对 CardTOC/SidebarTOC，`IntersectionObserver` 回调可能异步触发 `Layout`，这是允许的；关键是**不要在 scroll 事件处理栈内**出现“写后读”导致的同步 Layout。

**预期**

- `MobileTOC.onScroll` 的调用栈中不出现布局读取/`Layout` 任务。
- `CardTOC`/`SidebarTOC` 的回调栈中，读取 rect 与写 class/style 分段出现；不应出现“写 class 后立刻读 rect”的模式。
- 无 `[Violation]` 级 scroll 强制回流告警（该告警并非所有 Chrome 版本都输出，缺失不能单独作为通过依据）。

**失败判定**

- scroll 处理栈内出现 `Layout` / `Forced reflow`。
- 控制台明确报告 forced reflow，且调用栈指向 TOC 文件。
- 每个滚动事件都触发全量 class 写入（见 V8.3）。

##### V8.2 MobileTOC 零读取探针

在控制台执行（开发模式，保留源码栈）：

```js
(() => {
  const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop");
  const hits = [];

  Object.defineProperty(HTMLElement.prototype, "offsetTop", {
    configurable: true,
    get() {
      const stack = new Error().stack || "";
      if (stack.includes("MobileTOC")) {
        hits.push(stack.split("\n").slice(1, 3).join(" | "));
      }
      return desc.get.call(this);
    },
  });

  window.__mobileTocProbe = {
    reset: () => (hits.length = 0),
    count: () => hits.length,
    hits,
    restore: () => Object.defineProperty(HTMLElement.prototype, "offsetTop", desc),
  };
})();
```

步骤：

1. 等待页面初始化完成（≥1.5s）。
2. `__mobileTocProbe.reset()`。
3. 在 390 宽下滚动页面 5~10s。
4. `__mobileTocProbe.count()`。
5. 调用 `__mobileTocProbe.restore()` 恢复。

**预期**

- 缓存已建立后，滚动期间计数为 **0**。
- 调用 `window.mobileTOCInit()` 后立即计数会 >0（缓存重建），这是允许的。

**失败判定**

- 滚动期间计数持续增长（说明 `offsetTop` 仍在 scroll 回调中被读取）。
- 检查 `hits` 栈是否指向 `MobileTOC.svelte` 的 `cacheHeadings`。

**注意**

- 该探针会显著增加开销；只用于计数，不要在同一轮做耗时对比。
- 生产构建可能压缩函数名，栈中不再包含 `MobileTOC`；请在 `pnpm dev` 下验证。

##### V8.3 class 写入差量探针

```js
(() => {
  const originals = {};
  const counts = { add: 0, remove: 0, toggle: 0 };

  for (const method of ["add", "remove", "toggle"]) {
    originals[method] = DOMTokenList.prototype[method];
    DOMTokenList.prototype[method] = function (...args) {
      if (args.includes("visible")) {
        counts[method] += 1;
      }
      return originals[method].apply(this, args);
    };
  }

  window.__tocClassProbe = {
    reset: () => {
      counts.add = 0;
      counts.remove = 0;
      counts.toggle = 0;
    },
    counts,
    restore: () => {
      for (const method of Object.keys(originals)) {
        DOMTokenList.prototype[method] = originals[method];
      }
    },
  };
})();
```

步骤：

1. 在活动集合不变的情况下滚动 1~2px（或用 `window.scrollTo` 微调后回到原位）。
2. 读取 `__tocClassProbe.counts`。
3. 再滚动跨越一个标题，读取 counts。

**预期**

- 微调且活动集合不变时，`add/remove/toggle("visible")` 次数为 0（差量生效）。
- 跨越一个标题时，只有变化项产生写入，数量应为“进入/离开”的条数，而不是全部条目数。
- `tocManager` 使用的是 `classList.toggle("visible")`；SidebarTOC 使用 add/remove。两者都应遵守差量。

**失败判定**

- 微调时每次滚动都产生 N 次写入。
- 跨越一个标题时写入次数等于全部目录项数。

##### V8.4 SidebarTOC 重建次数探针

见 V7 步骤 B。核心断言：同一标题集合、同一容器，第二次 `init()` 的 `childList` 变更数为 0。

##### V8.5 FloatingTOC 重建次数探针

见 V7 步骤 C。核心断言：非标题变更后 400ms，`#floating-toc-content` 的 `childList` 变更数为 0。

##### V8.6 性能结论的记录模板

| 场景 | 旧行为（父提交） | 当前行为（HEAD） | 判定 |
| --- | --- | --- | --- |
| MobileTOC 滚动 `offsetTop` 读取 | 每个 scroll 事件 × N 标题 | 0（缓存后） | 通过/失败 |
| SidebarTOC 同标题重复 init | 每次全量 innerHTML | 第二次 0 次 childList | 通过/失败 |
| FloatingTOC 非标题变更 | 每次防抖后全量重建 | 0 次 childList | 通过/失败 |
| CardTOC 活动集合不变 | 每项 add/remove | 0 次 visible 写入 | 通过/失败 |
| scroll 栈内强制 Layout | 有 | 无（或仅异步 IO） | 通过/失败 |

---

#### V9 — 状态、主题与边界回归

**步骤**

1. **暗色模式**：切换主题，检查 CardTOC/Floating/Mobile 的高亮颜色、指示器边框与文字对比度；指示器仍应包裹活动项。
2. **壁纸模式**：
   - `banner`：`#toc-wrapper` 带 `toc-hide`，右侧目录不可见；CardTOC/浮动/移动端不受影响。
   - `fullscreen`：右侧 `#toc-wrapper` 可能可见（仍需 `data-layout-variant` 非 post 才显示；文章页仍按布局规则隐藏）。
3. **断点切换**：390 ↔ 1024 ↔ 1440，确认对应 TOC 类型出现/隐藏；`MobileTOC` 在 `≥1024` 隐藏；右侧外置目录在 `≥1280` 才具备显示条件。
4. **短文章/空目录**：打开标题很少或没有标题的页面，目录应为空态或隐藏；不应残留上一个页面的条目。
5. **加密文章**：打开 `/posts/encrypted-post/`，输入正确密码，解密后 `password:decrypted` 触发 CardTOC 重建；目录应与解密后的标题一致。
6. **快速滚动/后台标签**：快速滚动到底部再回到顶部，等待 1s，高亮应稳定收敛；后台切回后不应卡在旧位置（移动端可能依赖下一次滚动重建缓存）。
7. **点击目录项后立刻滚动**：确认 `anchorNavTarget`/`scrollToActiveItem` 不会与用户滚动打架。

**预期**

- 所有状态切换后，高亮与指示器仍正确，无残留、无重复、无空目录。
- 加密文章解密后目录出现且条目正确。
- 断点切换后只显示当前断点应显示的 TOC 类型。
- 快速滚动后最终 active 与当前视口一致。

**失败判定**

- 暗色下高亮不可见/颜色反转错误。
- banner 模式下右侧目录仍可交互（`toc-hide` 失效）。
- 解密后目录为空或仍是旧标题。
- 快速滚动后 active 长时间停在旧值。
- 点击后目录自动跟随抢滚动。

---

### 5.3 常见问题排查表

| 现象 | 可能原因 | 快速确认 | 处理 |
| --- | --- | --- | --- |
| 文章页完全没有目录 | `toc.enable=false`；非 `/posts/` 路径；`#post-container` 不存在；标题无 id | `window.siteConfig.toc`；`document.querySelector("#post-container")`；统计 `h1[id]...` | 打开配置；确认路由；检查 Markdown 标题渲染 |
| 左侧 CardTOC 不出现 | 侧栏组件配置未包含 `card-toc`；当前断点侧栏隐藏；`sidebarConfig` 被覆盖 | `sidebarConfig.components.left`；`#sidebar` 的 `--sidebar-*-display` | 恢复默认 left 配置；切换断点；检查内容仓库覆盖 |
| 右侧 SidebarTOC 不可见 | 文章页 `data-layout-variant="post"` 隐藏；banner 模式 `toc-hide`；视口 <1280 | `getComputedStyle(#toc-wrapper).display`；`classList.contains("toc-hide")` | 按 V6 临时强制显示；切换壁纸模式 |
| 浮动 TOC 按钮消失 | 无标题导致 `hide`；浮动控件折叠逻辑；`toc.floating=false` | 按钮 class 是否含 `hide`；`.floating-control-item[data-control-key="toc"]` 是否 `is-collapsed` | 确认标题存在；检查配置；滚动/展开浮动控件 |
| 移动端按钮消失 | `toc.mobileTop=false`；视口 ≥1024（`lg:hidden!`） | `window.innerWidth`；按钮 `display` | 调整配置/视口 |
| 指示器不显示 | 无活动项；隐藏实例 rect 为 0；容器类未切换 | 可见实例的 `.visible` 数量；`toc-has-active` / `has-active` | 确认可见实例；等待 IO/初始化；检查容器类 |
| 指示器位置/高度不对 | 读取了隐藏实例；过渡未结束；容器滚动坐标未计入 | 是否用 `getClientRects().length>0` 筛选；等待 300ms | 重新取可见实例；检查 `translateY + scrollTop` |
| 目录不自动跟随 | 目录未溢出；24px 死区；`anchorNavTarget` 抑制；Floating 面板未打开 | `.toc-scroll-container` 是否可滚；`scrollTop`；面板 `show` | 增大 `depth`/降低视口；等待；用真实点击打开面板 |
| 目录跟随抖动 | 24px 死区被绕过；IO 反复触发；平滑滚动被新更新打断 | 记录 `scrollTop` 变化频率 | 保持死区；减少同时滚动；检查第三方滚动库 |
| 切页后目录不变 | 标题集合相同，Dirty Check 跳过（预期）；或 Swup 未触发 | 比较切页前后标题签名；`window.swup` | 若标题不同仍不变，检查 `handleTOCReinit` 与 `dataset.loaded` |
| 切页后目录残留旧条目 | CardTOC 管理器未清理；新页面初始化失败；多实例 | 可见实例条目；`astro:after-swap` / `astro:page-load` / `swup:content:replace` 是否触发 | 等待 100ms；检查 @swup/astro 事件链；重载 |
| 条目数比预期多 | 统计了多个隐藏 CardTOC 实例；深度配置不是 2 | 可见实例筛选；`data-depth` | 只统计可见实例；核对 `depth` |
| 条目数比预期少 | Markdown 标题无 id；`toc.depth` 过滤；初始化早于标题渲染 | 标题统计；`extractHeadings` 重试 | 等待 300ms；检查标题层级 |
| 切页后 active 错位 | MobileTOC 缓存未重建；Sidebar observer 未重绑 | 调用 `mobileTOCInit()`；检查 `toc.init()` | 等待 `page:view` + 200ms；重新 init |
| MobileTOC 高亮整体偏移 | 字体替换/图片懒加载/横竖屏切换后 `offsetTop` 缓存过期 | 刷新后是否恢复；`headingPositions` 是否在 init 后重建 | 调用 `window.mobileTOCInit()` 或刷新；这属于缓存失效边界 |
| 点击目录项不滚动 | 目标 id 不存在；hash 编码问题；事件被拦截 | `document.getElementById(id)`；hash 是否 encode | 修正 id；检查 `decodeURIComponent`；排查覆盖层 |
| 控制台 `Forced reflow` 告警 | 写后读交错；第三方脚本；旧缓存 | Performance 调用栈 | 用 V8 探针定位；清理缓存/重启 dev |
| 性能数据波动大 | 浏览器版本、CPU、扩展、后台标签 | 多轮重复；固定 4× CPU | 以机制断言为准；不要比较绝对 ms |
| 生产预览字体闪烁/样式差异 | 缓存策略、字体子集、构建产物 | 对比 dev 与 preview | 使用 `pnpm preview`；不要用 `astro preview` 直接对比 |
| 配置改了不生效 | HMR 部分更新；内容仓库覆盖；浏览器缓存 | `window.siteConfig.toc`；重启 dev | 重启 `pnpm dev`；检查覆盖配置；硬刷新 |

---

### 5.4 可选：与父提交做 A/B 机制对比

若需要证明“优化确实有效”，最稳妥的是与父提交对比机制计数，而不是比较绝对毫秒。

```powershell
# 在仓库根目录执行；会在上级目录创建独立工作树
git worktree add ..\mizuki-toc-before-16d 16d28c9^
git worktree add ..\mizuki-toc-before-c28 c28ce07^
```

分别在每个工作树中：

```powershell
pnpm install
pnpm dev --port 4322   # 或 4323
```

对比项：

| 对比 | 旧提交行为 | 当前行为 |
| --- | --- | --- |
| MobileTOC 滚动 `offsetTop` 读取 | 每个 scroll 事件读取全部标题 | 缓存后 0 |
| SidebarTOC 重复 init | 每次都 `innerHTML` 重建 | 同标题第二次 0 次 childList |
| CardTOC/SidebarTOC 活动集合不变 | 全量 add/remove | 0 次写入 |
| FloatingTOC 非标题变更 | 每次防抖后全量重建 | 0 次 childList |

清理：

```powershell
git worktree remove ..\mizuki-toc-before-16d
git worktree remove ..\mizuki-toc-before-c28
```

注意：两个工作树都需要独立安装依赖，磁盘与时间成本较高；若只做一次验收，优先使用第 5.2 节的机制探针与 `git show` 静态比对。

---

### 5.5 回归检查清单

完成验证后逐项勾选：

- [ ] 文章页可见 `CardTOC`，条目数 = 层级过滤公式结果，顺序正确。
- [ ] 文章页没有可见的第二套常驻目录（右侧 `#toc-wrapper` 按设计隐藏）。
- [ ] `CardTOC` 滚动高亮连续，`toc-has-active` 与指示器 `translateY/height` 正确。
- [ ] 目录溢出时 `CardTOC` 自身跟随滚动；不溢出时允许不滚动。
- [ ] `FloatingTOC` 能打开/关闭，恰好一个 active，打开时跟随，关闭时不跟随。
- [ ] `MobileTOC` 在 390 宽可用，恰好一个 active，首页显示文章列表。
- [ ] 强制显示后的 `SidebarTOC` 有 `has-active`、指示器正确、容器跟随、24px 死区存在。
- [ ] Swup 切页到不同标题文章后，目录条目与当前文章一致。
- [ ] 同一标题集合重复 `init()`，`#toc` 无 childList 变更。
- [ ] 非标题 DOM 变更不导致 `FloatingTOC` 重建；真实标题变更会重建。
- [ ] MobileTOC 滚动期 `offsetTop` 探针计数为 0（缓存后）。
- [ ] CardTOC 活动集合不变时 `visible` 写入为 0。
- [ ] Performance 录制中 scroll 栈内无同步 Layout / Forced reflow。
- [ ] 暗色、壁纸模式、断点切换、加密文章、短文章均无异常。
- [ ] 测试后恢复 `siteConfig`、`data-layout-variant`、临时显示的 `toc-hide` 与探针。

---

## 6. 参考代码索引

| 主题 | 位置 |
| --- | --- |
| FloatingTOC 防抖/签名/批量读写 | [FloatingTOC.astro](../src/components/features/toc/FloatingTOC.astro#L209-L294) |
| FloatingTOC 重建与重置 | [FloatingTOC.astro](../src/components/features/toc/FloatingTOC.astro#L296-L381)、[L434-L456](../src/components/features/toc/FloatingTOC.astro#L434-L456) |
| SidebarTOC 差量/指示器 | [SidebarTOC.astro](../src/components/features/toc/SidebarTOC.astro#L49-L134) |
| SidebarTOC 跟随滚动 | [SidebarTOC.astro](../src/components/features/toc/SidebarTOC.astro#L136-L177) |
| SidebarTOC Dirty Check | [SidebarTOC.astro](../src/components/features/toc/SidebarTOC.astro#L283-L370) |
| SidebarTOC 指示器 CSS | [SidebarTOC.astro](../src/components/features/toc/SidebarTOC.astro#L399-L415) |
| CardTOC 管理器 | [tocManager.ts](../src/utils/tocManager.ts#L274-L413) |
| CardTOC 初始化/重建监听 | [CardTOC.astro](../src/components/widgets/card-toc/CardTOC.astro#L69-L152) |
| MobileTOC 缓存/rAF/guard | [MobileTOC.svelte](../src/components/features/toc/MobileTOC.svelte#L28-L105) |
| MobileTOC 切页重置 | [MobileTOC.svelte](../src/components/features/toc/MobileTOC.svelte#L202-L253) |
| TOC 共享指示器样式 | [toc.css](../src/styles/toc.css#L123-L147) |
| Swup TOC 重初始化 | [swup-hooks.ts](../src/scripts/core/swup-hooks.ts#L332-L354) |
| 文章页隐藏外置目录 | [layout-responsive.css](../src/styles/layout-responsive.css#L13-L18) |
| `toc-hide` | [main.css](../src/styles/main.css#L353-L356) |
| TOC 配置类型 | [config.ts](../src/types/config.ts#L160-L167) |
| TOC 默认配置 | [siteConfig.ts](../src/config/siteConfig.ts#L195-L202) |
| 窗口 TOC 配置注入 | [ConfigCarrier.astro](../src/components/misc/ConfigCarrier.astro#L38-L53) |
| 布局回归测试 | [layout-regressions.test.mjs](../tests/layout-regressions.test.mjs#L474-L486) |
