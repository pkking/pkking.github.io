# 待用户确认：大纲与实测计划（hf-xet-oci-image-digest）

## 流程与产物

- Phase 1 workflow run ID：`3de79bc3-4c41-457b-ab4f-4352263e4d8d`
- 大纲审查：独立 devils-advocate 4 轮（REJECTED×3，第 4 轮 APPROVED）
- `article-spec.yml`：`.agents/article-specs/hf-xet-oci-image-digest/article-spec.yml`（sha256 `b74e2296…`）
- `measurement_plan.md`：`.agents/article-specs/hf-xet-oci-image-digest/measurement_plan.md`（sha256 `1acb29cf…`）
- `research_report.md`：`.agents/article-specs/hf-xet-oci-image-digest/research_report.md`（sha256 `66115956…`）
- 固定源码提交：`huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`
- 本阶段未修改 `source/`，未写正文。

## 核实的三来源关系（一手证据）

- `huggingface.co/docs/hub/containers`（200）是 HF 官方 Container Repos 文档，说明 registry 是 `cr.hf.co`、由 Xet 存储后端支撑，并把 `huggingface.co/containers/vllm/vllm` 称为官方 vLLM container page 示例、把 `github.com/huggingface/hf-containers` 称为推荐的 `hf` CLI 扩展客户端。
- 三者是「官方文档 → 被引用示例镜像页 → 被推荐客户端仓库」，不是 PyTorch/vLLM 联合发布。
- HF 公共上线：`huggingface.co/changelog/enable-container-repos`（2026-12-04）。pytorch.org 2026-12-18 是 PyTorch/vLLM/Hugging Face 三方署名合作声明，明确当时镜像从 Docker Hub / GHCR 复制、CI 直推仍在 adding steps。

## 核心判断（core_claim）

digest 按 manifest 的字节序列算 SHA-256，不被 chunk 数量或复用比例决定——chunk 是传输与存储单位；内容改动只有先改变整层字节、再改变 manifest 字节，才会间接换掉 digest，且不按改动比例缩放。hf containers 为了 Xet 分块去重，默认把层改写为未压缩 tar，把 manifest 里 layer descriptor 的 digest 换成 config 的 diff_id、size 换成未压缩字节数、mediaType 统一成 OCI，所以只改一小块也会得到全新 digest。只有当 digest 被外部系统当作身份引用（签名/attestation、K8s 按 digest 固定、跨 registry 沿用源 digest、审计对账）且引用物无法对现有镜像重签时，才值得用 `--preserve-digests`；代价是放弃压缩层 chunk 级去重、改动层整层上传、pull 端要解压。其余场景不该加。

## 大纲结构（总分总，Why → What → How）

1. 标题：`只改了一小块 chunk，digest 为什么还是全变？——Xet 后端 OCI 镜像的 digest 机制与「保不保 digest」判据`
2. 开头总判断：150-250 字给结论、SCQA 冲突、三条拿走即用的判据、证据四级标签（一手来源/只读探测/本地实测/代码推断）。
3. §1 为什么：先拆误区「chunk 改得少 digest 不该变」；全景 mermaid 图把 docker push 与 hf containers push 两条路径、字节改写点、Xet chunk 去重支线分开；概念对照表（layer descriptor digest / diff_id / manifest digest）；本地实测四类 digest 分开记。
4. §2 改了什么：`oci.rs:178-195 to_tar`、`push.rs:329` 分叉、`push.rs:423-430 unchanged`、`push.rs:639-668` 层探针；传导链 mermaid；E3 实测仅表示层改写使 manifest digest 由 `f37e980a…` 变 `80387010…`；cr.hf.co 匿名只读证据（vllm/vllm 40/40、37/37 层未压缩 tar 且 digest == diff_id）。
5. §3 省在哪、代价是什么：三路径对比表；误区 2「hf containers 全面更快/pull 只下变化 chunk」→ chunk cache 默认 0，PR #34 官方更正，pytorch.org 无 cache 时 vLLM 下载 13.4 GB 反超经典 10.0 GB；误区 3 `--preserve-digests` 不抗 GC；误区 4 联合发布纠偏；pytorch.org 四张表限定默认路径，不挪用到 preserve。
6. §4 决策：四条判据 + 第三出口「引用物能否重签」；代价对照表；GC 与多平台边界；不该保的反例。
7. §5 怎么自己验：两个可实测 + 一个模拟；变体矩阵；E2/E3 本地 buildx 小镜像；E4 gear-hash CDC 模拟；E5 匿名只读 cr.hf.co；写路径降级 E6 固定提交+行号十步推演。
8. §6 收尾：三个问题行动速查、下一步、单条内链。
9. 视觉：`cover.webp` + 8 张内容视觉（mermaid 全景图/传导图/决策树 + 概念/路径/数据/变体/行动表），图注均标注依据与「示意/实测」。
10. 来源与内链：16 条一手来源（S1-S16）；5 条真实内链（`/2017/05/11/analysis-1/`、`/2023/08/29/stable-diffusion-webui/`、`/2026/07/05/homelab-gitops-journey/`、`/2026/02/08/dotfiles/`、`/2026/06/28/gh-aw-overview/`）。

## 实测计划（measurement_plan.md 摘要）

- 红线：不注册/登录、不申请 HF token、不 push、不 PUT manifest、不触发 GC；不拉大镜像/不下载 layer 正文；不编造 benchmark；不把代码推断/模拟当实测。
- E0：浅克隆固定提交 `d84c46e…`，逐条 `sed -n` 核对全部 file:line。
- E1：manifest digest = 原始字节 SHA-256，无规范化（字段重排 digest 变、JSON 语义相等）。
- E2：本地 Docker 29.10.2 / buildx 0.39.1 构建 `FROM scratch` 约 300 KB 小镜像，导出 OCI layout（须 `tar -xf` 解包），跑 V0 基线 / V1 相同重建 / V2 追加 12 字节 / V3 仅 ENV+LABEL；记录四类 digest（layer blob / diff_id / manifest / config）及不变量 I1-I7。
- E3：按 `to_tar` 规则改写 manifest，验证仅表示层改写即换 manifest digest、diff_ids 不变。
- E4：2 MiB 样本替换 4 KB + 自写 gear-hash CDC 模拟（明确标注模拟、非 xet-core），验证 chunk 复用 98.6%/字节复用 99.1% 但整层 sha256 变。
- E5：匿名 pull token 只读抓取 cr.hf.co `vllm/vllm` manifest + config（≤64 KB），验证 40/40、37/37 层 `mediaType=tar` 且 `digest==diff_id`，顶层 index digest == sha256(index 字节)，tag 漂移时用记录 digest 兜底。
- E6：写路径/`--preserve-digests` 无写权限时的降级路径——固定提交 + 行号十步读码推演，明确区分实际运行与代码推断。
- 复跑基线值：E2/E3/E4 以 measurement_plan 为准（gunzip 310784 B；manifest `f37e980a…`→`80387010…`；CDC 210/212、209 复用、98.6%/99.1%；layer v0 `0c5d8972…`、diff_id `1b949938…`、manifest `f37e980a…`、config `1ff4760f…`）；research_report §6.2 旧值已在规约中作废。

## 确认请求

请转交用户确认：是否同意按以上大纲与实测计划进入正文起草与后续五门独立只读审稿 + 法官流程？
