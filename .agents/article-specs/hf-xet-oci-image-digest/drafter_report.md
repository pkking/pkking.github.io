# Drafter Report — hf-xet-oci-image-digest

> 角色：blog-drafter（单一主笔，正文与后续修订均由本角色负责）
> 修订：2026-12-27 revision 8（用户 ADHD 易读性与口语化验收：先诊断 3 处最打断理解的句段，再按真实使用情境重写；标题/首屏改为读者动作短句，长表改移动端短对照，实验与原理留附录；唯一主笔 handle 为新的持久 `main-writer-readability`，上一轮 handle 随已完成 run 结束无法恢复，已说明）
> 上一版：revision 7（Pyramid 重写，两类读者结论+速查表）
> 上一版：revision 6（可读性叙事重写）
> 上一版：revision 5（引用序号改为右上角上标并按首次出现顺序重排）
> 上一版：revision 4（revision 3 仅 structure 门因契约 permalink 过期而 FAIL 后的同步修订；正文内容与 frozen revision 3 完全一致，SHA-256 不变）
> 输入契约：`article-spec.yml`、`measurement_plan.md`、`research_report.md`、`advocate_critique.md`（DA APPROVED）

## 产出文件

- 正文：`source/_posts/hf-xet-oci-image-digest.md`
- 封面图：`source/_posts/hf-xet-oci-image-digest/cover.webp`
- 本报告：`.agents/article-specs/hf-xet-oci-image-digest/drafter_report.md`

正文、封面未修改；`measurement_plan.md`、`research_report.md`、`advocate_critique.md`、skills 与其他文章未修改。**唯一额外改动**：按 judge 本轮 Required resolution（"sync article-spec.yml lines 397, 619, 675 to /2026/06/27/gh-aw-overview/"）将 `.agents/article-specs/hf-xet-oci-image-digest/article-spec.yml` 的 3 处 `/2026/06/28/gh-aw-overview/` 同步为 `/2026/06/27/gh-aw-overview/`，与线上 200 / 本次构建实际产物 `/2026/06/27/gh-aw-overview/index.html` 及正文 §6 内链（`/2026/06/27/gh-aw-overview/`）保持单一真值。此改动与任务模板中"不修改 article-spec.yml"的要求存在冲突：若不同步，结构门将因 spec 与已验证真实 permalink 相反持续 FAIL；如评审要求回退该 3 处，请以 judge 的 Required resolution 为准。

## 统计指标

| 指标 | 数值 |
|------|------|
| 总字数（中文字符 + ASCII 词元，不含 Front Matter） | 约 7911（中文 5248 字符 + ASCII 词元 2663） |
| 标题长度 | 52 字符（≤60，含核心关键词 chunk / digest / Xet / OCI） |
| Description 长度 | 156 字符（120–160，直接回答搜索问题） |
| 内链数量 | 5（见下表） |
| 外链数量 | 16 条一手来源（S1–S16 全部在正文中以 `[N]` 引用，文末含 `- [N] 名称: URL` 与 `[N]: URL` 定义） |
| 代码块数量 | 10 个（3 个 mermaid 图 + 3 个固定提交 Rust 源码片段 + 3 个 bash 命令块 + 1 个 python 模拟脚本） |
| 视觉停顿/配图 | 10 个（cover.webp + 3 张 mermaid 示意图 + 6 张表格：概念对照、三路径、一手数据、四个误区速查、变体矩阵、行动速查） |
| FAQ 条目 | 7 条（覆盖 spec 全部 7 个 FAQ 项） |
| 证据标签出现次数 | `[一手来源]` 4、`[只读探测]` 4、`[本地实测]` 6、`[模拟]` 1、`[代码推断]` 14 |

## 结构与契约对齐

- Front Matter：`layout: post`、`title`（52 字符）、`date: 2026-12-21 23:30:00`、`tags`、`categories`、`description`（156 字符）、`keywords`（8 个）、`cover: cover.webp`；Front Matter 后第一行是 `![...](cover.webp)`，封面 alt 标注「示意」与依据。
- 日期说明：保持无偏移 `2026-12-21 23:30:00`，在 UTC / Asia/Shanghai / 本机 America/Los_Angeles 下均渲染为 `2026-12-21 23:30:00 +08:00` 并输出到 `public/2026/12/21/`。纯 `npx hexo clean && npx hexo generate` 已验证产出 `public/2026/12/21/hf-xet-oci-image-digest/index.html`。
- 总分总：开头 4 段先给 core_claim（digest 按 manifest 原始字节算 SHA-256、chunk 不参与；内容改动经整层字节间接换 digest、不按 chunk 改动比例缩放），三条判据用 3 条 bullet 给出视觉停顿，随后给代价与四级证据说明，再用 3 句给 SCQA 冲突。
- 中段严格 Why → What → How：§1 Why → §2 What → §3 What → §4 How → §5 How → §6 收尾；6 个 H2 逐字采用 `article-spec.yml` 的 6 个 heading，另有 `## 常见问题（FAQ）` 与文末 `## 参考资料`。
- 内链位置（5 条）：

| 章节 | 锚文本 | permalink | 校验 |
|---|---|---|---|
| §1 | OCI 运行时规范与 runc 的位置 | `/2017/05/11/analysis-1/` | 构建产物存在，线上 200 |
| §3 | 往期从 Hub 取 AI 产物的记录 | `/2023/08/29/stable-diffusion-webui/` | 构建产物存在，线上 200 |
| §4 | 用 K8s 声明式部署的踩坑复盘 | `/2026/07/05/homelab-gitops-journey/` | 构建产物存在，线上 200 |
| §5 | 容器内的开发环境配置 | `/2026/02/08/dotfiles/` | TZ=UTC 构建产物存在，线上 200 |
| §6 | CI 里的 Docker sandbox 与镜像预拉 | `/2026/06/27/gh-aw-overview/` | 构建产物存在，线上 200（原 06/28 线上 404，已修正） |

- 说明：本机 America/Los_Angeles 时区下 Hexo 8.1.2 的既有偏移会让未改动的 `dotfiles.md` 路由落在本地 `public/2026/02/07/`；用 `TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 复核时 5 条内链目标文件全部存在（dotfiles 在 `/2026/02/08/`，gh-aw 在 `/2026/06/27/`，本文在 `/2026/12/21/`）。`article-spec.yml` 的 3 处 gh-aw-overview permalink 已按 judge 决议同步为 `/2026/06/27/gh-aw-overview/`（见文首说明）。

## 本轮（revision 3）已落实的评审修复

1. **mermaid 响应式（不再使用固定像素）**：删除 3 处 `%%{init: {"flowchart": {"useMaxWidth": false}}}%%` 与 `.post-body .mermaid svg { max-width: none !important; }`，改为 `max-width: 100%; height: auto`；保留 `.code-container { overflow-x: auto }` 作为兜底。重新精简节点与子图标题，图 2 保持 TB，图 3 将 GC 说明改为前置顺序节点并压缩标签。Chrome headless 复测（`TZ=UTC` 构建产物）：
   - 1280 视口：图 1/图 2/图 3 的 SVG 宽度为 489.5 / 434.1 / 506.8px（均 ≤828px 内容列），两条 subgraph 与四个菱形 + R1 同屏可见；表 4 宽 828px（与内容列同宽，无横向裁剪），依据列可见。
   - 390 视口：三图 SVG 宽度均 350px，等效字号 11.44 / 12.9 / 11.05px（≥11px），页面 `scrollWidth=390` 无横向溢出；图 1 subgraph 标题不再裁剪。
2. **表 4 变体矩阵**：改为 5 列（变体 / 依据 / layer blob / config / manifest-index），依据列左移至第 2 列，缩短 sha256 值与文案；桌面宽度 828px 不横滚，依据列完整可见；caption 补充 V7 改写 `vnd.docker.reference.digest` 与窄屏横滚提示。
3. **文字墙与重复**：
   - 删除开头与 §1 重复的“标题里只改了一小块 chunk 是常见直觉”分句（保留 §1 版）；把开场三条判据改为 3 条 bullet；将前置详细定义（字节层、chunk 层、多 arch/index）移到图 1 之后。封面到图 1 的纯文字拉伸降到约 992 字符（不含图注/alt 约 920）。
   - §3 把四个误区改为 4 行速查表（表 3-B）作为图 3 前的视觉停顿，并拆开原误区 2/4 的长段；表 3-B 到图 3 的纯文字约 500 字符。
   - E6 段落拆成 9 条 bullet 并补 `image()`/`unchanged()`/`preserve()`/`vnd.docker.reference.digest`/报错/单测的中文释义；未验证清单改为 4 条 bullet；E6 标题到表 5 的纯文字约 994 字符。
   - §5 实验 1 翻译改为 ①–④ 四条短项；FAQ 长回答拆为 3 个短句，并把旧变量名说明移到 §3（表 3-B 后单列短句），FAQ 不再出现旧名。
   - GC（垃圾回收）首现补平实解释；blob（registry 里存的层文件）、K8s（Kubernetes）、多 arch/index、canonicalization、buildx、SBOM 首现均补一句解释或中文释义。
4. **格式与引用**：误区卡片统一为 `。**` + 独立正文段；官方文档行号引用统一为小节名（Pushing and Pulling / Copying Images / Garbage Collection / Pricing / Limits）；删除 §6 与 §3 重复的 bash 块。
5. **内链**：§6 使用 `/2026/06/27/gh-aw-overview/`（本地构建与线上均 200；06/28 线上 404）。

## 证据与数字口径（未因修订改变）

- 固定提交：`huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`；所有源码引用带 `file:line`（`oci.rs:178-195`、`oci.rs:19-27`、`push.rs:329`、`423-430`、`639-668`、`546-559`、`478-536`、`538-544`、`396-399`、`840-882`、`registry.rs:315-328`、`350-362`、`xet.rs:82-92`、`cli.py:245-249/268-272`）。
- 基线数字全部取自 `measurement_plan.md` 第 2 轮复跑值：`gunzip 310784 B`、`manifest f37e980a… → 80387010…`、CDC `210/212 chunk / 209 复用 / 98.6% / 99.1%`、v0 `layer 0c5d8972…（493 B）/ diff_id 1b949938… / manifest f37e980a… / config 1ff4760f…`、v2 `layer a7975ba8…（510 B）`、v3 `layer 仍 0c5d8972…`、E5 `index c7fd8911…（667 B）/ amd64 manifest d88581b6…（6329 B）/ config ed4090fb…（46292 B）/ 40/40 与 37/37`。
- 已避开 `research_report.md §6.2` 作废旧值（303616 B、a90b8494…→17c79d86…、209/210、99.5%、98.1%），全文扫描 0 命中。
- 层级标注：E4 在标题、导语、代码注释、说明与标签均写明「模拟，非 xet-core」；E6 标题写明「E6，代码推断」，机制句句末带 `[代码推断]`；pytorch.org 四组数据只在默认路径语境出现并附限定句；文档 2 GB/100 MB 写成官方假设性示例；56.5% 写成页面字段并带截取时间 2026-12-20 14:48:53 GMT 与公式未公开限定。
- 未出现 `cr.hf.org`、PyTorch/vLLM 联合发布断言、第三方社媒数字；`HF_IMAGE_CHUNK_CACHE_BYTES` 仅作为 PR #34 旧名在 §3 出现 1 次并标注「旧名」，读者可设置的变量名为 `HF_CONTAINER_CHUNK_CACHE_BYTES`。
- 没有编造第一人称经历、耗时或 benchmark；第一人称仅用于与 `measurement_plan.md` 记录对应的「本次环境记录 / 本次没运行 push」等可核查陈述。

## 封面图

- 使用 `generate_image` 生成英文概念图（无文字）：两个相同容器镜像立方体，左侧青绿色完整印章，右侧仅一小块橙色 chunk 变化但整体印章变品红，中间为被改写的 manifest 文档；提示词明确 `no text, no letters, no numbers, no watermarks, no logos`。
- 用 ImageMagick 处理：`magick ... -resize "1200x630^" -gravity center -extent 1200x630 -quality 85 -define webp:method=6`。
- 验证：`identify` → `WEBP 1200x630 1200x630+0+0 8-bit sRGB`；`file` → RIFF WebP VP8 1200x630；大小 52020 B（<200 KB）；已用 Read 目视检查，无文字、无乱码、主题贴合。

## 构建与验证（revision 3）

- `npx hexo clean && TZ=UTC npx hexo generate`：退出码 0，日志无 ERROR/FATAL，生成 146 个文件；`public/2026/12/21/hf-xet-oci-image-digest/index.html` 存在（约 103.8 KB）且 `cover.webp` 存在（52020 B）。
- 纯 `npx hexo clean && npx hexo generate`（无 TZ 覆盖）：退出码 0，同样产出 `public/2026/12/21/hf-xet-oci-image-digest/index.html`（因日期改为无偏移，不受本机 PST 偏移影响）。
- 渲染检查：3 个 `class="highlight mermaid"` 原始文本经 Chrome headless 渲染为 3 个 SVG；6 张表格全部渲染；16 条参考资料链接均生成可点击外链；5 条内链 href 与上表一致（TZ=UTC 构建产物中 5 个目标文件全部存在；线上 5 条均 200）；`[代码推断]` 等标签在 HTML 中为可见文本；图片使用相对资源路径 `cover.webp`；HTML 中无 `/home/` 绝对路径。
- 移动端 390×844 与桌面 1280×900 无头 Chrome 实测结果见上文「mermaid 响应式」条目。
- 纯文字拉伸自测（去空白/标记后字符数）：封面到图 1 约 992（不含图注/alt 约 920）、表 3-B 到图 3 约 500、表 4 到实验 1 约 129、E6 到表 5 约 994、§5 开头到表 4 约 360。

## Revision 4 note（契约同步）

- 冻结正文（revision 3）结构门唯一 FAIL 原因为 `article-spec.yml:397/619/675` 仍记 `/2026/06/28/gh-aw-overview/`，而本次构建实际生成 `public/2026/06/27/gh-aw-overview/index.html`、线上 06/27 为 200、06/28 为 404；正文 §6 内链已是正确的 `/2026/06/27/gh-aw-overview/`（未改动）。
- 按 judge Required resolution 完成 spec 3 处同步（06/28 → 06/27），正文无需改动，因此正文 SHA 仍为 `dd59e892d2c7e13731080ea958e516d4611ed5fda29de2214273803898807b02`。
- 复核构建：`npx hexo clean && npx hexo generate`（exit 0，无 ERROR/FATAL）与 `TZ=UTC npx hexo clean && TZ=UTC npx hexo generate`（exit 0）均生成 `public/2026/12/21/hf-xet-oci-image-digest/index.html` 与 `cover.webp`；5 条内链目标在 TZ=UTC 构建产物中全部存在（含 `/2026/06/27/gh-aw-overview/`）。

## 与审稿门的关系

- 本报告只陈述起草与自检事实；**文字语气、AI 常用句式、说教口吻与可读性的最终判定属于独立审稿门 gate 5（readability / editor-copy）**，主笔不在本阶段自我认证通过。
- 技术证据、结构、视觉、引用四项亦交由独立只读审稿门按 `article-spec.yml` 的 `review_passes.gates` 1–4 复核；任何一门驳回后由本主笔（同一角色）继续修订正文。


## 后续用户反馈重写（revision 6）

- 触发：用户预览后反馈“文章还是比较难阅读，你参考下原博文的行文风格，好理解的多”。
- 改动：参考站内既有文章（如 homelab-gitops-journey、gh-aw-overview）的叙事段落写法，把原来大量 1-3 句碎片、标签堆叠和宽表格改成连贯解释；保留同一核心判断、6 个 H2、16 条一手来源、5 条内链、固定提交代码证据与 E2/E3/E4/E5/E6 数据；正文引用重新按首次出现顺序 1-16 编号并保持右上角上标；视觉精简为封面 + 2 张 mermaid（全景图、判别树）+ 2 张表格（digest 概念、三条路径）。
- 验证：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0；75 个 `<sup>` 引用、首次出现顺序 1..16、无嵌套锚点；新 SHA-256 见 `pilot/run-log.md`。


## 后续 Pyramid 重写（revision 7）

- Workflow：`hf-xet-oci-pyramid-rewrite`，run ID `79707809-cc3a-4855-a731-1bab0ce9d837`。
- 主笔：单一持久 handle `main-writer-pyramid`（原 Phase 2 handle 无法跨已完成 run 恢复，已说明）。
- 修订：共 3 轮；轮 1/2 因 visual/readability FAIL 返修，轮 3 五门全部 PASS、法官 PASS。
- 终稿 SHA-256：`6a30a3f6178871fad190a337234656a92fa2af70304ecef5d593171e34d3c48d`。
- 构建：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0，146 文件，页面存在；封面 `cover.webp` 保留，正文 2 张 mermaid（实际渲染为 SVG）。
- 审稿记录：`pilot/reviews-pyramid/round-1..3/` 与 `pilot/reviews-pyramid/workflow-result.json`。


## 后续 ADHD 易读性与口语化重写（revision 8）

- Workflow：`hf-xet-oci-adhd-rewrite`，run ID `8e563319-f621-4604-9a0a-42d679f8b2ca`；最终补充盲扫 run `b186e4dd-bdec-48e7-b75b-78f245a58692`。
- 诊断：`pilot/readability-diagnosis.md` 先列出 3 处最打断理解的句段（标题、首屏+速查表、下载对照/指纹传导），再重写。
- 主笔：单一持久 handle `main-writer-readability`（上一轮 handle 无法跨已完成 run 恢复，由该单一主笔完整负责重写与 4 轮返修）。
- 轮次：4 轮；轮 1-3 因 technical/structure/citation/readability/blind 等 FAIL 返修，轮 4 五门全部 PASS + 盲扫 PASS + 法官 PASS。
- 终稿 SHA-256：`22499b5beb99e2321f9e0865844f7525c8c0a118fe2b18ea897f509175a40f7d`。
- 构建：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0，146 文件；标题 `拉镜像不用换客户端，反复重建大镜像能省上传`；2 张 mermaid；封面保留。
- 审稿记录：`pilot/reviews-adhd/round-1..4/`、`workflow-result.json`、`blind-final-result.json`。
