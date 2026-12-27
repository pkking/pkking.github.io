# Pyramid 重写任务简报（更新版：面向两类镜像用户）

## 授权与范围

- 用户授权按金字塔原理对 PR #56 当前中文文章做**结构调整与重写**，不是合入授权。
- **用户补充覆盖上一条“以 digest 为首屏主题”的建议**：文章面向**拉取/部署镜像的人**与**构建/发布镜像的人**；核心是 cr.hf.co 能带来什么价值、什么情况下值得试；原理仅用于解释收益为何成立或不成立。
- 沿用 `blog-writer` / `blog-drafter` 与上一轮独立编辑团队；由一位主笔完整负责正文与所有返修，其他审稿人只读。
- 不改 slug、不改封面 `cover.webp`、不新建定期任务、不部署、不合入、不对外公开。
- 保留关键事实、核心判断、可跑证据与一手链接；低成本复用已有证据，必要时复跑。

## 必须满足的金字塔结构（更新版）

1. **第一屏先给两类读者各一句结论**（不再以 digest 机制开篇）：
   - 使用者：现有 Docker/K8s 可以直接用，但下载是否更快取决于冷/热缓存与客户端，换仓遇到 pinned digest/签名要先决定重签还是保 digest。
   - 制作者：反复发大镜像主要省的是未压缩层的 chunk 上传，值不值得迁要看上传/存储收益、pull 代价与现有 CI/签名迁移成本。
   - 首屏结论后面放封面图，不要让大图挡住结论；紧跟一张「谁／什么场景／收益与代价／下一步」速查表（可用一张表覆盖两类读者）。
2. **随后按两类读者做决定的问题展开，三组结论互不重叠**：
   - 使用者组（H2 结论式标题）：现有 Docker/K8s 能不能直接用？哪些场景下载可能更快、哪些可能下载更多（明示冷/热缓存、客户端差异）？换仓时 pinned digest/签名怎么办？
   - 制作者组（H2 结论式标题）：反复发大镜像能省哪部分上传？跟现有仓库的实际路径比值不值得试？已有 CI 和签名怎么迁？
   - 原理与边界组（H2 结论式标题，放后）：Why 这些收益成立或不成立——Xet 按 chunk 去重需要未压缩 tar，默认 push 改写 manifest 字段所以 digest 会变；pull 默认整层下载所以传得少不等于一定更快；digest 只在影响部署或签名时讲，manifest/diff_id 与源码细节下沉到附录。
3. **每级标题写结论**：H1/H2/H3 都是结论式标题，不用问句标题或“四个误区/三条边界”式清单包装。
4. **每节首句先说主张**：每个 H2/H3 的第一句先给本节结论，再给一张关键图/表或最小实测/一手证据作证。
5. **结尾收成行动清单**：正文主体最后给可执行编号清单（可分别给使用者与制作者）；FAQ、附录、参考资料作为后置材料。
6. **术语在用到处用大白话解释**：不要括号术语堆叠，不写审稿式证据标签；用自然语句说明“本地实测 / 公开数据 / 模拟 / 代码推断”的区别。
7. **后置附录/折叠**：完整复跑命令、源码细节、manifest/diff_id 细节、变体矩阵、次要边界与未验证清单放后置附录；正文只留最小实测结论与关键图/表。
8. **正文不写成审稿清单**：不堆 `[本地实测]`、`[代码推断]`、`[只读探测]` 等标签，不堆无关链接；不堆 FAQ（保留 3 个代表性 FAQ 即可）；核心结论保留可访问的一手链接与 16 条参考资料（引用按首次出现顺序连续编号、右上角上标）。
9. **两类读者验收**：两类读者分别能快速找到「值不值得、怎么开始、哪个坑要绕」；每个收益必须有实测或一手证据支撑；不能把模拟或官方数据当成本文自己的实测；不要把“传得少”等同于“一定更快”。
10. **保留的技术边界**：
   - 官方文档 L18：cr.hf.co 是标准 OCI registry，Docker/Podman/containerd/K8s/crane/skopeo/ORAS/Helm/cosign 原样可用，多架构与 referrers 可用；但本机未做这些客户端兼容实测，要标注为官方声明/未验证。pytorch.org 明确说 `docker pull cr.hf.co/...` 也能用但更慢：层未压缩、每层单连接。
   - 下载对照必须区分冷/热缓存与客户端：pytorch.org 数据（经典 registry vs hf containers pull 默认 vs 开 chunk cache）只适用默认路径/其测试条件；PR #18 冷 pull 带 20 GB cache 更慢（vllm 133.8/135.0 s vs 无 cache 91.2/90.0 s）；PR #34 更正 pull 默认整层下载，只有设置 chunk cache 才只下变化块；`HF_CONTAINER_CHUNK_CACHE_BYTES` 默认 0 才是变量名，旧名仅作 PR #34 引文。
   - 上传/存储：官方 2GB/100MB 是假设性示例；pytorch.org 上传 5.3 vs 14.2 GB（−62%）、6.2 vs 9.8 GB（−36%），六 nightly 存储 33.2 vs 85.0 GB、37.9 vs 58.9 GB，下载 PyTorch 10.0 vs 10.2 GB、vLLM 经典 10.0 / 默认 13.4 / cache 7.2 GB（PyTorch cache 7.8 GB），本地盘 114/139/193 GB 与 211/305/405 GB；这些是 pytorch.org 2026-12-18 公开数据、只适用 hf containers 默认路径对比经典 registry，不能挪到 `--preserve-digests`，也不是本文实测。
   - `--preserve-digests`：代价是放弃压缩层 chunk 去重、改动层整层上传、pull 端解压，上传量回归 docker push 量级（官方公开声明，无公开实测数字）；不抗 GC；多平台需本地集齐所有平台 manifest，否则 `missing locally`；保留 tag 才能按 digest 拉取。
   - 仓库边界：需先建仓（`NAME_UNKNOWN`）、仓库名小写、层 ≤100 GB、manifest ≤4 MiB、pull 计入 Hub rate limit；hf containers 客户端依赖 Docker containerd image store（Docker 29 新装默认，经典 graphdriver 与 Windows 不支持）；pytorch.org 当时镜像是从 Docker Hub/GHCR 复制，CI 直推还在 adding steps。
   - 证据分级：本地实测 E2/E3（v0 layer 0c5d8972/493 B、diff_id 1b949938、manifest f37e980a、config 1ff4760f、gunzip 310784 B、v1 四项一致、v2 layer a7975ba8/510 B、manifest 25aacfe0、diff_id 4260cde3、config f824994d、v3 layer 不变/manifest a09bcd14/config a18c977e、E3 manifest f37e980a→80387010、diff_ids 不变）；E4 是模拟（非 xet-core；210/212 chunk、209 复用、98.6%/99.1%、tar 2099200 B、sha 不同）；E5 匿名只读（vllm/vllm v0.34.0-x86_64-zstd index c7fd8911/667 B、amd64 manifest d88581b6/6329 B、config ed4090fb/46292 B、40/40 层 tar 且 digest==diff_id；v0.29.0 37/37）；E6 写路径只能固定提交 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441` 代码推断（push.rs:329、423-430、639-668、546-559、478-536、538-544、396-399、840-882；registry.rs:315-328、350-362；oci.rs:178-195；xet.rs:82-92；cli.py:245-249/268-272）。
   - 禁止：cr.hf.org；把 cr.hf.co 写成 PyTorch/vLLM 联合发布；旧名 `HF_IMAGE_CHUNK_CACHE_BYTES` 作为设置（仅 PR #34 引文）；说 pull 默认只下变化块；说 `--preserve-digests` 抗 GC；把 pytorch.org 数据挪到 preserve；把官方 2GB/100MB 当实测；把 56.5% 页面字段当官方 benchmark（若提需带截取时间 2026-12-20 14:48:53 GMT 与公式未公开）；第三方社媒数字；过期 research_report 数值（303616/a90b8494/17c79d86/99.5%/98.1%/209-210）；混用四类 digest；编造 benchmark 或第一人称经历。
11. **保留站内内链（5 条，自然嵌入）**：`/2017/05/11/analysis-1/`、`/2023/08/29/stable-diffusion-webui/`、`/2026/07/05/homelab-gitops-journey/`、`/2026/02/08/dotfiles/`、`/2026/06/27/gh-aw-overview/`。

## 引用写作方式（主笔）

- 正文用占位符 `{{key}}` 标注引用，脚本 `pilot/expand_refs.py` 会按首次出现顺序生成右上角上标与 `## 参考资料`。
- 必须使用全部 16 个 key：`hf-docs`、`oci-spec`、`oci-rs`、`registry-rs`、`cli-py`、`xet-dedup`、`xet-index`、`hf-repo`、`push-rs`、`vllm-page`、`readme`、`pytorch-blog`、`xet-rs`、`pr34`、`pr18`、`hf-changelog`。
- 主笔只编辑 `pilot/pyramid-draft.md`；`source/_posts/hf-xet-oci-image-digest.md` 由脚本展开生成，不要手改展开后的文件。
- 封面沿用现有 `source/_posts/hf-xet-oci-image-digest/cover.webp`，在首屏两类结论之后引用 `cover.webp`。

## 审稿与判决

- 冻结 `source/_posts/hf-xet-oci-image-digest.md` SHA-256 后，5 位互相独立的只读审稿人并行审同一版本：
  1. technical-evidence：固定提交/行号、最小实验复跑或复用证据、每个收益有实测或一手证据、冷/热缓存与客户端差异、公开数据/本地实测/模拟/推断区分、边界与未验证项。
  2. structure-pyramid：首屏两类读者结论、速查表、按两类读者问题展开的三组不重叠结论、每级标题结论化、每节首句主张+证据、原理只解释收益、digest 只在影响部署/签名时讲、manifest/diff_id 与源码细节下沉附录、结尾行动清单、两类读者能找到值不值得/怎么开始/哪个坑。
  3. visual：核心观点有机制图/对照表支撑、封面不挡首屏、内联 SVG 实际渲染、图注依据与示意/实测区分、移动端/生成页检查。
  4. citation：逐条外部引用 GET 跟随重定向、确认支持原句、记录 URL/最终 URL/状态/日期/主张；固定提交源码与内链核对。
  5. readability：ADHD 易读、结论先行、短段、信息型标题、术语现用现解、大白话、不造第一人称、不堆标签/审稿清单/FAQ，两类读者能快速找到值不值得/怎么开始/哪个坑。
- 第 6 位独立只读法官收齐 5 份意见、构建与链接证据，绑定同一 SHA 判决；不通过只退回同一主笔，返修后受影响门重审、未受影响项核实未变，再交法官。证据不足不得放行。
