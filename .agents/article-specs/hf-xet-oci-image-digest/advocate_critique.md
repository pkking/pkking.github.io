# Devil's Advocate Critique: hf-xet-oci-image-digest

> 第 4 轮（复评）。本轮把第 3 轮 1 条硬 must-fix 与 3 条软建议逐条核销，并在本机（Docker 29.10.2 / API 1.57 / buildx 0.39.1 (334b63f) / Python 3.15.3 / curl 8.24.0 / jq 1.8.2，2026-12-21）**从头复跑 E2、E3、E4、E5、E0 行号核对、5 条内链、16 条外链与官方文档行号**，产物在 `/tmp/da4`，未改仓库。
>
> 第 3 轮驳回的硬伤已真实修好：**layer blob digest `sha256:0c5d8972…` 与 manifest digest `sha256:f37e980a…` 已彻底分开**，三处张冠李戴（spec `hard_cases`、§1 证据、measurement_plan §5 引用清单）全部改对，E2 记录与 §3 变体矩阵已补记 layer digest 实测值，gate 1 已加「四类 digest 不得互代」查封项。本轮**未发现任何新的硬缺陷**；剩余 5 条为不影响硬约束的锐化建议（非阻断）。
>
> 本轮我额外做了前三轮没做的两项独立核对：**`huggingface.co/docs/hub/containers.md` 的 12 处行号（L18/L19/L54/L80/L93/L211/L215-218/L222/L224-227）逐个 `sed` 复验全部逐字吻合**；**README L40/L41/L51-54/L114 与 cli.py:245-249/268-272/280-287、xet.rs:34-37/49-63/82-92/152-172、push.rs:546-559/639-648/344-364、registry.rs:385-400 全部与描述一致**。

---

## 1. 决议判定 (Status Verdict)

# [APPROVED]

- 硬约束 6 组（立场/摩擦力/认知与代码/论据与引用/测量计划/用户要求）**逐项通过**；第 3 轮 1 条硬 must-fix 已核销（见 §8）。
- 本轮复跑结果与 `measurement_plan.md` 记录值**逐位一致**：`v0` layer `0c5d8972…`（493 B）/ manifest `f37e980a…` / config `1ff4760f…` / diff_id `1b949938…` / gunzip 310784 B；`v1` 四项全同；`v2` `a7975ba8…`（510 B）/ `25aacfe0…` / `f824994d…` / `4260cde3…` / 311296 B；`v3` layer 仍 `0c5d8972…` / manifest `a09bcd14…` / config `a18c977e…`；E3 `f37e980a… → 80387010…`、`diff_ids` 不变、310784 B；E4 `210/212 / 209 / 98.6% / 99.1%`、两 tar 各 2099200 B、sha256 不等；E5 index `c7fd8911…`（667 B，`sha256(index 字节)==docker-content-digest`）、amd64 manifest `d88581b6…`（6329 B）、config `ed4090fb…`（46292 B）、**40/40** 层全 `…layer.v1.tar` 且 `digest==diff_id`、`v0.29.0` **37/37**。
- 16 条外链全部 200；5 条内链 permalink 与 front matter 日期逐一吻合（`analysis-1` 2017-05-11、`stable-diffusion-webui` 2023-08-29、`homelab-gitops-journey` 2026-07-05、`dotfiles` 2026-02-08、`gh-aw-overview` 2026-06-28）。
- 无编造、无红线越界（本轮 E5 仍只做匿名 pull token + manifest + 46 KB config，未登录、未 push、未 PUT、未下载任何 layer 正文）。

---

## 2. 核心立场审查意见 (Claims Audit Review)

**结论：通过。**

- `core_claim` 是带冲突感的判断，非「X 很有用」式废话：明确对象（`cr.hf.co` + `hf containers`）、明确被否定的对立直觉（「chunk 改得少 → digest 不变或只变一点」「chunk 复用比例决定 digest」）、明确取舍（只在 digest 被当身份引用且引用物无法重签时 `--preserve-digests`，代价是放弃压缩层分块去重、改动层整层上传、pull 解压）。两个必答问题——「为什么少改 chunk 仍改 digest」与「何时该保 digest」——都被正面回答，并给出反向结论「其余场景不该加」。
- 精确化表述两处齐备（`stance` + §1 证据条目）：chunk 不参与 digest 计算；间接链条「内容变 → 层字节变 → 层 digest 变 → manifest 字节变 → manifest digest 变」，不按改动比例缩放。与 E3（仅表示层改写即换 manifest digest、`diff_ids` 不变）和 V2/V4 变体表不打架。
- `falsifiability_check` 四条可直接被实测推翻，反证路径写得具体。
- 沿用提醒（非阻断，已在 §1 `purpose` 写死）：标题里「只改了一小块 chunk」必须在开篇第一段就被标成读者的直觉/误区，不得读成本文认领的前提。

---

## 3. 摩擦力与边界审查意见 (Friction & Boundaries Review)

**结论：通过。**

- 4 个硬误区都是真实行业误读，各有可核查反证：①「chunk 改得少 digest 不该变」（S4/S6/S10 + E2/E3/E4）；②「hf containers 全面更快、pull 只下变化 chunk」（S9 `xet.rs:82-92` 默认 0、S14 PR #34 官方自我更正、S13 vLLM 13.4 GB > 10.0 GB、S15 PR #18 冷 pull 133.8/135.0 s vs 91.2/90.0 s）；③「`--preserve-digests` 一劳永逸」（S1 L211 GC 与开关无关、S5 `push.rs:396-399` 缺平台报错）；④「PyTorch/vLLM 联合发布」（S2 = 2026-12-04 官方公共上线、S13 = 2026-12-18 三方署名合作声明且当时从 Docker Hub / GHCR 复制）。≥2 达标。
- 「什么时候绝对不要用」+ 三条代价齐全，且代价口径钉死为「S1 L80 一手公开声明、无实测数字、不得与 S13 混读」；GC 免责钉在「与开关无关、所有 push 路径共线」。
- 第三条出口（可重签则不必 preserve；K8s 按 digest 固定 / 外部审计绑旧 digest 时重签无效）在 §4 决策树、§4 证据、§6 行动表三处都在。
- 硬件/平台边界齐全：containerd image store 依赖、仓库须先建（`NAME_UNKNOWN`）、层 ≤100 GB、manifest ≤4 MiB、pull 计入 rate limit（文档 L54/L215-218 已复验逐字吻合）。
- V8（源已是未压缩 OCI tar → no-op）保留 `[代码推断]` 标签，正确（精确前提见 §7 建议 2，非阻断）。

---

## 4. 认知与代码解释审查意见 (Cognitive & Code Explanation Review)

**结论：通过。**

- **全景图在深度代码之前**：全景 mermaid 放在 §1，且 §1 `code_policy` 明令「本节不放代码块」；第一个代码块在 §2。`must_express` 写死两条路径（docker push / hf containers push）+ 两个落点（`to_tar` 改写 manifest 字段、Xet 上传层 chunk 去重）。
- **每个代码块必须有大白话翻译**：§2 `code_policy` 要求「每个代码块（包括节选）下方 2-4 句大白话机制翻译」；§3「最多 1 个 3 行以内 CLI 示例 + 一句大白话」；§4「每条命令后跟一句大白话，不发明参数」；§5「逐行翻译，含 `tar -xf` 两段原因 + E5 的 digest 兜底」；§6「≤3 行速查，每条跟一句」。没有孤立悬挂的代码块。
- **固定提交 + 行号与主张绑定**：全部 `file:line` 在 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441` 上 `sed` 逐一复验吻合并与主张对齐——`oci.rs:19-27`（裸 SHA-256 / `is_digest`）、`oci.rs:178-195`（`to_tar`：mediaType→OCI tar、digest→diff_id、size→未压缩大小、剥 `containerd.io/*`、docker config→OCI、manifest→OCI）、`push.rs:329`（分叉）、`423-430`（`unchanged` 语义相等才复用原字节）、`478-536`（含 `503` renamed map、`516-522` 子 manifest digest 重算与 `vnd.docker.reference.digest` 改写）、`538-544`（verbatim）、`546-559`（`image()`→`to_tar`）、`639-648`（`layer()` HEAD `/blobs/<diff_id>` 探针）、`396-399`（缺平台 `missing locally`）、`840-882`（三个单测逐字对上）、`registry.rs:315-328`（`digest = sha256(bytes)`、`put_manifest` 返回 `sha256(bytes)`）、`350-362`（`x-xet-hash` 非 digest）、`xet.rs:82-92`（`HF_CONTAINER_CHUNK_CACHE_BYTES` 默认 0）、`:34-37/49-63`（chunk 参数只在传输层，`MIN_CHUNKS_PER_RANGE=64`、并发 8）、`:152-172`（`Sha256Policy::Skip`）、`cli.py:245-249/268-272/280-287`（help 文案「compressed layers don't dedupe」）。
- **实测 vs 代码推断分栏严格**：变体矩阵 V1-V4 标实测、V5-V8 标代码推断并保留依据列；E4 强制写「模拟，非 xet-core」；E6 十步表每步给「读到什么 → 推出什么」，`pass_criteria` 要求机制句句末带 `[代码推断]` 或等价标签，明令不得写成「HF 官方表示」；`[未验证]` 清单（服务端去重、xet-core 真实分块、GC 时延、`--preserve-digests` 服务端结果、OCI 工具链兼容、56.5% 公式）齐全。
- 本轮同时复核了官方文档行号（12 处）与 README/CLI 行号，**全部逐字吻合**，无「行号漂移」或错引。
- 唯一措辞张力（非阻断，见 §7 建议 5）：measurement_plan §3 V0 行 `index digest` 栏写 `sha256:f37e980a…（单平台顶层即该 manifest）`，与 I3b 注「buildx 的 index.json 只是布局索引，不对应镜像 index digest」读起来略有张力；建议 V0 行直接写成「无独立 index 对象；index.json 的 manifests[0].digest 即该 manifest digest」，主笔就不会把「index.json 的布局索引」误当镜像 index 来第三次数同一个哈希。

---

## 5. 论据与引用审查意见 (Evidence & Citation Review)

**结论：通过。**

- 一手来源 16 条（S1–S16），远超 ≥6；本轮 16 条外链全部 **200**（含 7 个固定提交 raw 文件、PR #34/#18、OCI image-spec `config.md`、pytorch.org 博客、HF 文档/changelog、仓库页）。
- 6 个 H2 每个都有具体数据/代码/案例支撑，无连续两节空证据：§1（E2 实测四类 digest + S10 L28/L31 + S4 `oci.rs:19-27` + S6）、§2（3 个代码块 + E3 + E5 40/40 37/37 + S11/S12）、§3（3 张表 + S1 L222/L224-227 + S13 四组标题 + S14/S15 更正与冷 pull + S2 纠偏）、§4（决策树 + 代价表 + S1 L211 + `push.rs:396-399/840-882` + `cli.py:268-272`）、§5（变体矩阵 + E2/E3/E4/E5 命令口径 + E6 降级边界）、§6（行动速查表 + S3 0 open issue 边界）。
- 「无 PyTorch/vLLM 联合发布」四处封死（`forbidden_claims`、误区④、FAQ、gate 4），并正确锚定 S2/S13；`cr.hf.org`、把 `huggingface.co` 当 registry、社媒数字（4x / SGLang 66.5s / 12 版本 9 GB-21 GB）全部列入禁止。
- 每条动机都是公开原话（未压缩存储、gzip 搅乱字节、经典 registry「全同或全新」痛点、Xet chunk 级去重）或显式推断（`to_tar → digest` 链条统一「代码推断 / 按 OCI 规范」）；56.5% 必须带截取时间与「页面字段、公式未公开」限定。
- 数字适用域钉死：S13 四张表只许出现于默认路径语境并附限定句，明令不得挪用到 `--preserve-digests`；文档 L224-227 的 2 GB/100 MB 必须写成官方假设性示例（原文 `say you rebuild…`）且不得并入 S13 实测表。
- 变量名唯一真值 `HF_CONTAINER_CHUNK_CACHE_BYTES`（固定提交 `xet.rs:82` 本轮复验：`std::env::var("HF_CONTAINER_CHUNK_CACHE_BYTES") ... .unwrap_or(0)`）；PR #34 旧名仅作引文并标注旧名。
- 旧值封条完整：`research_report.md §6.2` 的 `303616 B`、`a90b8494…→17c79d86…`、`209/210 / 99.5% / 98.1%` 在 `evidence_labeling`、`forbidden_claims`、`pass_criteria`、gate 1 四处被禁（measurement_plan §0 第 7 条同禁）。

---

## 6. 用户要求与测量计划审查 (User Requirements & Measurement Plan Review)

**结论：全部通过。**

**用户要求逐项**

| 要求 | 核验 |
|------|------|
| 总分总开头判断 | `opening_total` 150-250 字先给判断 + 三条拿走即用的判据与代价 + 四级证据预告 + 封面 + 3 句 SCQA 冲突，禁「近年来」开场 |
| Why → What → How | 中段严格 §1 Why → §2/§3 What → §4/§5 How → §6 收尾回收判断 + 行动清单 |
| 结尾选择 + 下一步 | §6 行动速查表（三个问题 + 动作 + 不要做的事）+ 下一步清单（本地实验 1 → 匿名只读实验 3 → 内部仓库带 tag 最小验证 → 不把 `--preserve-digests` 当默认开关） |
| ADHD 友好 | 结论先行、段落 1-3 句、H2 为读者问题、节首两行内回答、`tone.avoid` 列禁句式 |
| 术语解释 | 10 个概念带 `first_mention_policy` + 1 句平实解释（含 `cr.hf.co` 不得写 `cr.hf.org`） |
| 核心论点有图/表支撑 | 全景 mermaid + 传导 mermaid + 决策树 mermaid + 4 张表（概念/三路径/一手数据/变体矩阵/行动速查）+ cover = 8 个视觉（≥4） |
| 图注区分示意与实测 | `caption_rule` 强制每图写依据并标「示意」或「实测/一手来源」；每张 visual 均带 `basis` 字段 |
| ≥4 条真实内链 | 5 条，本轮实读 front matter 日期复核全对，§6 仅留 `gh-aw-overview` 与 `internal_links` 单一口径一致 |
| 5 个只读审稿门契约 | `review_passes.gates` 5 门，均 `required/read_only/checks`，逐门对应 editor 规范 |

**测量计划逐项**

- **可行性**：Docker 29.10.2 / buildx 0.39.1 / curl / jq / python3 3.15.3 / containerd snapshotter 本机齐备；E2/E3/E4/E5 我本轮按文档命令**逐条跑通**（见 §9），E0 行号 `sed` 全对，E1 逻辑自洽。
- **最小且安全**：`FROM scratch` 约 300 KB 单层，不联网；cr.hf.co 只 GET/HEAD manifest 与 46 KB config；本轮 token len 526、匿名 `pull` 身份，未登录、未申请 token、未 push、未 PUT、未下载 layer 正文、未触发 GC。
- **记录完整**：版本表、`env.txt` 采集命令、每条命令、期望输出、不变量 I1/I2/I3a/I3b/I4/I5/I6/I7、limits（buildx `compression=uncompressed` 不生效、`dest` 不能是目录、产出是 tar 包须 `tar -xf`、hash 随环境可不同）、四类 digest 分开记。
- **代码推断降级路径**：E6 十步表固定提交 + 精确 `file:line`（本轮 15 组行号全部复验），并写明「无法运行 push / PUT / 注册」的权限原因，`pass_criteria` 要求机制句带 `[代码推断]`。
- **无越界声明**：不得宣称 pull 默认只下变化 chunk、不得宣称 `--preserve-digests` 对抗 GC、不得把 pytorch.org 数字挪到 preserve 场景、不得把 E4 说成 xet-core 分块。

---

## 7. 非阻断锐化建议（可选，改不改都不影响放行）

1. **§4 H2 承诺「三个不该保的场景」，但 §4 证据没把三条显式列出来。** 现证据只有「反例（不该保）」两个短语 + 决策树「四项全否则不加」+「可重签则不必」。建议在 §4 显式编号成三条：①四项判据全否（无系统按 digest 引用）；②有引用但引用物可重签（重签/重挂 referrers/新 attestation 优于 preserve）；③源本身已是未压缩 OCI tar（preserve 是 no-op，digest 天然一致）。否则主笔可能只写两条、或把 GC 误写成第四条的「不该保」理由。
2. **V8 / no-op 的精确前提补半句。** `push.rs:423-430` 的 `unchanged()` 只在「转换前后 JSON 语义相等」时复用原字节；因此「源已是未压缩 OCI tar」还须「manifest 无 `containerd.io/*` 注解、mediaType 已是 OCI」。§2 代码块 2 已把条件说准，只需在 §4 反例句与 §5 变体表 V8 行加「且 manifest 语义无所改写」几个字，避免主笔写成「未压缩 tar 就一定同 digest」。
3. **`research_report.md §6.2` 旧值横幅仍未落地**（第 3 轮软建议）。规约已在 4 处封死，但它是主笔的直接输入文件且仍标 `[本地实测]`。建议主笔只从 `measurement_plan.md` 取 E2/E3/E4 数字；或给 researcher 一句任务：把 §6.2 换成第 2 轮复跑值。
4. **concept #1 的 URL 指向 `config.md`**（该文件定义 DiffID，不定义 manifest digest）。若不想引入新来源，可在文内写「manifest digest 的定义见 manifest 规范；DiffID 定义见 config.md L28/L31」，或在 `sources` 增补 `manifest.md`（现 spec 只用 S10 = `config.md`）。属引用精度优化，不影响硬约束。
5. **measurement_plan §3 V0 行的 `index digest` 栏措辞**（见 §4 末）：建议改成「无独立 index；`index.json` 的 `manifests[0].digest` 即该 manifest digest」，消除与 I3b 那句的表观张力，也防止主笔把同一个哈希写成三个不同对象的 digest。

---

## 8. 第 3 轮 must-fix 核销表（本轮逐条复查 + 实跑）

| 第 3 轮条目 | 本轮核查 | 结论 |
|-------------|----------|------|
| 硬 1：三处 layer digest / manifest digest 归属改对（spec `hard_cases`、spec §1 证据、measurement_plan §5 引用清单） | 逐处读：`hard_cases` 已改「layer blob digest `sha256:0c5d8972…`（gzip blob 的 sha256，随环境可不同）≠ diff_id `sha256:1b949938…`；index/manifest digest 为 `sha256:f37e980a…`、config digest `sha256:1ff4760f…`」；§1 证据条同；measurement_plan §5 末行同。本轮实跑 E2 打印 layer `0c5d8972…`、manifest `f37e980a…`、config `1ff4760f…`、diff_id `1b949938…`，四值对应四对象 | ✅ 核销 |
| 硬 1 连带：E2 `recorded_reference` 与 §3 变体矩阵 V0/V2/V3 补记 layer digest | E2 已记 v0 `0c5d8972…`、v2 `a7975ba8…`（510 B）、v3 仍 `0c5d8972…`（493 B）并注「hash 随环境可不同」；§3 表 V0/V2/V3 同值。本轮复跑三者逐位吻合 | ✅ 核销 |
| 硬 1 连带：gate 1 加「四类 digest 不得互代」 | gate 1 第 5 条查封项已存在，四值对齐 measurement_plan E2 记录 | ✅ 核销 |
| 软 2：§5 实验 1 措辞拆句（dest 是 .oci 文件 / 产出是 tar 包须 `tar -xf`） | §5 `evidence_or_visual` 与 `code_policy` 均已拆成 ①`dest=/…/v0.oci` 指向 .oci 文件（不能是已存在目录）②产出是 tar 包、不解包读不到 `index.json`，要求逐行翻译 `tar -xf`；我本轮实跑 `file v0.oci → POSIX tar archive`、`tar -xf -C x0` 通过 | ✅ 核销 |
| 软 3：§5 实验 3 大白话翻出 E5 的 digest 兜底 | §5 已写「tag 被重指向导致 404 时改用记录在案 `sha256:c7fd8911…`（index）/`sha256:d88581b6…`（amd64 manifest）直接抓，判据仍是 N/N 与 mediaType 全等」 | ✅ 核销 |
| 软 4：`research_report.md §6.2` 就地加「已作废」横幅 | **未落地**（该文件归 researcher 所有，本轮未改仓库）。缓解：spec 4 处 + measurement_plan §0 第 7 条封死旧值 | ⚠ 未落地（转 §7 建议 3，非阻断） |

---

## 9. 附：本轮独立复跑记录（只读 + 本地 `/tmp/da4`，未改仓库）

环境：docker 29.10.2 / API 1.57、buildx 0.39.1 (334b63f)、python 3.15.3、curl 8.24.0、jq 1.8.2、driver-type `io.containerd.snapshotter.v1`。

**E2（`FROM scratch` → `--output type=oci,dest=`，`file v0.oci → POSIX tar archive`，`tar -xf -C xN`）**
```
v0 | top f37e980ab043 | man==top True | cfg 1ff4760f3c55 | layer 0c5d89724620 | mt tar+gzip | dig==diff False | gunzip==diff True | blobB 493 | gunzipB 310784 | diff0 1b9499386505
v1 | top f37e980ab043 | cfg 1ff4760f3c55 | layer 0c5d89724620 | dig==diff False | gunzip==diff True | blobB 493 | gunzipB 310784   （I5 四项一致）
v2 | top 25aacfe05211 | cfg f824994d6b1b | layer a7975ba83ad3 | blobB 510 | gunzipB 311296 | diff0 4260cde311f1              （I4 三项全变）
v3 | top a09bcd145e1d | cfg a18c977e12b5 | layer 0c5d89724620 | blobB 493 | gunzipB 310784 | diff0 1b9499386505              （I6 layer/diff 不变、config/manifest 变）
```
**E3（按 `oci.rs:178-195` 复现 `to_tar`，root=`x1`）**
```
orig   sha256:f37e980ab043da9d500b140e094da386d3593971531ec6f4847a8faaceb996f7
to_tar sha256:80387010ec3626f80aafdc5b552facc701646e75409bc3013a43d166271a47bd
changed True | diff_unchanged True | uncompressed 310784
```
**E4（CDC 模拟，确定性脚本，两次一致）**
```
tar sha differ True | sizes 2099200 2099200 | chunks 210 212 | reused 209 | ratioChunks 98.6 | ratioBytes 99.1
```
**E5（cr.hf.co 匿名只读，无登录/无写入/未下载 layer 正文）**
```
token len 526
index: docker-content-digest sha256:c7fd8911ee509d3bb52a91739990e3f639d5e7ce2d794e07de6aa431517110c0 ; content-length 667 ; sha256sum index.json = c7fd8911…   (I3b True)
amd64 manifest sha256:d88581b6… 6329 B (sha256sum 一致)
config sha256:ed4090fb… 46292 B (sha256sum 一致)
layers 40 / diff_ids 40 | all mediaType application/vnd.oci.image.layer.v1.tar True | digest==diff_id 40/40
v0.29.0: layers 37 / diff_ids 37 | digest==diff_id 37/37 | all tar True
```
**E0 行号核对（`git rev-parse HEAD = d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`）**：`oci.rs:19-27` / `178-195`、`push.rs:329`, `344-364`, `396-399`, `423-430`, `478-536`(503, 516-522), `538-544`, `546-559`, `639-648`, `840-882`、`registry.rs:315-328`, `350-362`, `385-400`、`xet.rs:34-37`, `49-63`, `82-92`, `152-172`、`cli.py:245-249`, `268-272`, `280-287`、`README` L40/L41/L51-54/L114 → **全部吻合**。

**官方文档行号核对（`containers.md`，233 行）**：L18 / L19 / L54 / L80 / L93 / L211 / L215-218 / L222 / L224-227 → **逐字吻合**。

**外链**：S1–S16 共 16 URL → **全部 200**。

**内链**：`analysis-1` 2017-05-11、`stable-diffusion-webui` 2023-08-29、`homelab-gitops-journey` 2026-07-05、`dotfiles` 2026-02-08、`gh-aw-overview` 2026-06-28 → 5 条与 `internal_links` 完全一致，`permalink: :year/:month/:day/:title/` 吻合。

---

## 10. 结语

三轮驳回打掉的病（chunk cache 变量名、内链单一口径、I3 拆分、S13 适用边界、`tar -xf` 解包、复跑真值封旧、V3 实测口径、layer/manifest digest 张冠李戴、四类 digest 查封）在这份规约里已经全部闭合，且本轮我在本机把 E2/E3/E4/E5 与 15 组 `file:line`、12 处官方文档行号、16 条外链、5 条内链全部重跑重验一遍，**没有一条对不上**。立场有锋芒、四误区与三条代价齐备、全景图在任何代码之前、每个代码块强制配对大白话翻译、实测与代码推断与模拟三级分栏、决策树有第三条出口（可重签）、测量计划最小且红线未越。

结论：**放行进入第 4 步起草**。本轮仅留 5 条锐化建议（§7），其中建议 1（§4 显式列出「三个不该保的场景」）与建议 2（V8 no-op 的精确前提）建议主笔顺手吸收，其余可选。
