---
layout: post
title: "cr.hf.co OCI 镜像：hf containers 省上传，pull 看缓存，digest 会变"
date: 2026-12-21 23:30:00
tags:
  - OCI
  - Xet
  - Docker
  - hf containers
  - 镜像 digest
  - cr.hf.co
categories:
  - DevOps
description: "拉镜像的人：cr.hf.co 是标准 OCI registry，Docker、K8s 可直接用，但 pull 快慢看冷热缓存与客户端，按 digest 固定部署先重签或保 digest。做镜像的人：hf containers 默认省未压缩层 chunk 上传，存储按未压缩大小计费，值不值得迁看收益与 CI、签名成本。"
keywords:
  - "OCI 镜像 digest"
  - "Xet 分块去重"
  - "hf containers"
  - "cr.hf.co"
  - "--preserve-digests"
  - "diff_id"
  - "镜像 digest 变化"
  - "containerd image store"
cover: cover.webp
---
**使用者结论：** cr.hf.co 是标准 OCI（容器镜像行业标准格式）镜像仓库。现有 Docker、K8s、Podman 等客户端可以直接拉。下载是否更快取决于冷/热缓存和客户端。默认 pull 整层下载；开 chunk cache（本地块缓存）才可能只补变化块。换仓时若部署或签名按 digest（镜像内容的 SHA-256 指纹）固定，要先决定重签还是保 digest。

**制作者结论：** 反复发布大镜像时，hf containers 主要省未压缩层的 chunk（按内容切出的小块）上传。存储仍按未压缩大小计费。值不值得迁，要看发布频率与层复用带来的上传、存储收益。也要算清能否覆盖 pull 代价和 CI、签名迁移成本。

![封面示意图](cover.webp)

*封面示意图（依据 helper/src/oci.rs:178-195 与 helper/src/push.rs:329；示意流程，非实测）。*

| 谁 | 什么场景 | 收益与代价 | 下一步 |
|---|---|---|---|
| 使用者（拉取/部署） | 用现有 Docker、K8s 等拉 cr.hf.co 镜像 | 能直接用；默认 pull 整层下载，开 chunk cache 才可能更省 | 先确认客户端与缓存状态 |
| 使用者（按 digest 固定/签名） | K8s 固定 digest、cosign 签名、审计对账 | 默认会换 digest；用 `--preserve-digests`（按原字节上传）保 digest 要放弃压缩层去重 | 能重签就重签；重签不了才保 digest，并留 tag 防 GC（清理无 tag 镜像） |
| 制作者（构建/发布） | 频繁重建并发布大镜像 | 省未压缩层 chunk 上传；存储按未压缩大小计费 | 先算发布频率与层复用 |
| 制作者（CI/签名迁移） | 把现有 CI、签名流水线迁过来 | 多出客户端与仓库前提；CI 直推还要加步骤 | 先查 containerd image store（Docker 新镜像存储）与仓库 |

*速查表（整理示意；依据官方文档与 pytorch.org 公开数据）。*

<style>
.post-body .code-container { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.post-body .mermaid svg { max-width: 100%; height: auto; }
.post-body sup { font-size: 0.72em; line-height: 0; vertical-align: super; }
.post-body sup a { text-decoration: none; color: inherit; }
.post-body sup a:hover { text-decoration: underline; }
.table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.table-scroll > table { width: 100%; min-width: 760px; }
@media (max-width: 768px) {
  .post-body > table { display: block; width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; white-space: normal; word-break: break-word; }
  .post-body > table th, .post-body > table td { white-space: normal; word-break: break-word; padding: 0.35em 0.4em; }
  .post-body > table code { white-space: nowrap; word-break: normal; }
  .post-body > table:first-of-type { display: table; table-layout: fixed; width: 100%; }
  .post-body > table:first-of-type th, .post-body > table:first-of-type td { font-size: 0.9em; overflow-wrap: anywhere; word-break: break-word; }
  .post-body > table:first-of-type code { white-space: normal; word-break: break-word; overflow-wrap: anywhere; }
  .post-body .mermaid { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .table-scroll > table th, .table-scroll > table td { white-space: normal; word-break: break-word; }
  .table-scroll > table code { white-space: nowrap; word-break: normal; }
}
</style>

本文的数字来自公开数据、本地实测、模拟与固定提交代码推断：包括官方文档、pytorch.org 2026-12-18 公开数据、对 cr.hf.co 的匿名只读抓取、本地 buildx 复跑和明确标注的模拟。pytorch.org 的数字只适用 hf containers 默认路径对比经典 registry（Docker Hub、GHCR 这类传统镜像仓库：按压缩层存储，用 `docker push` 推送），不是本文实测。推送、上传这类写操作需要 HF 写权限，本文没有运行，只按固定提交源码（完整哈希见附录）推演。

## 使用者先看兼容与下载：Docker 和 K8s 能直接用，pull 快慢取决于缓存和客户端

能直接用，而且按标准 OCI 方式用。能不能更快，要分客户端和缓存看。官方兼容清单包括 Docker、Podman、containerd、Kubernetes、crane、skopeo、ORAS、Helm 和 cosign，原样可用。<sup><a href="#ref-1">&#91;1&#93;</a></sup> pytorch.org 的合作声明说，`docker pull cr.hf.co/...` 也能用但更慢。原因是层未压缩、每层单连接。<sup><a href="#ref-2">&#91;2&#93;</a></sup>

### 标准 OCI 客户端原样可用，官方兼容清单里 Docker、K8s、Podman 和 cosign 都在列

标准 OCI 客户端能直接用，不需要单独适配。OCI registry 是存放和分发镜像的服务。cr.hf.co 是它的数据面；huggingface.co 是控制面，负责仓库页和 token 端点。<sup><a href="#ref-1">&#91;1&#93;</a></sup> 不要把 huggingface.co 当成 registry 地址。

镜像由 manifest 与若干 layer blob（镜像层文件）组成。manifest 是描述层、配置和 mediaType 的 JSON。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

官方兼容清单还支持多架构与 referrers。referrers 是挂在镜像旁的签名、SBOM（软件物料清单）等附属产物。这是官方声明，本文未做客户端兼容实测。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

如果你一直用 `docker pull`，这条差异比“支持不支持”更实际。它支持，但别指望比经典 registry 快。往期从 Hub 取 AI 产物的记录停在下载模型文件，比如 [stable-diffusion-webui 的使用和配置](/2023/08/29/stable-diffusion-webui/)。镜像是另一层，多一次 registry 分发与解包。路径不同会直接反映在下载量上。

### 下载更少只在热缓存或开 chunk cache 时成立，冷 pull 与默认路径都不保证

默认 `hf containers pull` 不会只下变化的 chunk。它和经典 registry 一样整层下载。<sup><a href="#ref-3">&#91;3&#93;</a></sup> 只有打开 chunk cache（本地块缓存），且本地已有一部分块，才可能只补变化块。<sup><a href="#ref-4">&#91;4&#93;</a></sup>

下表对比客户端与缓存状态。数字是 pytorch.org 2026-12-18 的公开数据。测试条件是该文作者的家用光纤笔记本与连续 nightly。它只代表该文条件。

| 客户端与缓存状态 | 下载量与本地盘（pytorch.org 公开数据） | 说明 |
|---|---|---|
| 经典 registry + `docker pull`，无 chunk cache（冷启动） | PyTorch 10.2 GB、vLLM 10.0 GB；本地盘 114 / 211 GB | 基线：整层下载后解压 |
| `hf containers pull` 默认（chunk cache 关闭，未命中整层下载） | PyTorch 10.0 GB、vLLM 13.4 GB；本地盘 139 / 305 GB | vLLM 反而比经典 registry 多下 3.4 GB：Xet 自己用 LZ4（轻量压缩算法）压缩，压缩率比 gzip 轻 |
| `hf containers pull` + chunk cache（有热缓存才只补变化块，冷 cache 首次仍整层） | PyTorch 7.8 GB（−24%）、vLLM 7.2 GB（−28%）；本地盘 193 / 405 GB | 下载量降了，本地盘占用更高；chunk cache 实验性，默认关闭 |

*表：下载量与本地盘（公开数据，pytorch.org 2026-12-18；仅默认路径与开 chunk cache 场景）。*

chunk cache 默认关闭。固定提交读取 `HF_CONTAINER_CHUNK_CACHE_BYTES`，未设置按 0 处理。<sup><a href="#ref-4">&#91;4&#93;</a></sup> <sup><a href="#ref-5">&#91;5&#93;</a></sup>

PR #34 的官方更正说明了适用范围。README 早先说 pull 重建层只下变化部分，这只有设置 chunk cache 时才成立。默认 pull 每个缺的层都整层下载。PR #34 原文用旧名 `HF_IMAGE_CHUNK_CACHE_BYTES`。固定提交已改名为 `HF_CONTAINER_CHUNK_CACHE_BYTES`。<sup><a href="#ref-3">&#91;3&#93;</a></sup>

冷缓存下开 cache 还会更慢。PR #18 的冷拉测试里，带 20 GB cache 的 vllm 用了 133.8 / 135.0 秒。不带 cache 是 91.2 / 90.0 秒。gradio 两组是 10.3 / 13.0 秒与 10.3 / 10.2 秒。<sup><a href="#ref-6">&#91;6&#93;</a></sup>

这也说明不能把“传得少”等同于“下载更快”。上传省的是没变化的 chunk。下载还受缓存命中、压缩率与客户端连接方式影响。想谈“更快”，前提是热缓存命中且开了 chunk cache。默认 `docker pull` 或默认 `hf containers pull` 都不保证更快。冷 cache 下开 cache 更慢。vLLM 默认路径还比经典 registry 多下 3.4 GB。不要用“少传了多少 chunk”推导“拉取快了多少”。

## 使用者再看换仓代价：按 digest 固定或签名时先重签，重签不了才保 digest

换到 cr.hf.co 后，hf containers 默认 push 的 digest 会和 `docker push` 不同。按 digest 固定的部署和签名会指空。<sup><a href="#ref-1">&#91;1&#93;</a></sup> 先看能不能重签，不能重签才保 digest。

digest 是 manifest 原始字节的 SHA-256 指纹。按 digest 固定部署，就是把镜像地址写成 `repo@sha256:...`。这会让集群只认这一份字节。官方文档的说明是 hf containers 以未压缩方式存层，所以 digest 与 `docker push` 不同。`--preserve-digests` 供签名或按 digest 固定的部署使用。<sup><a href="#ref-1">&#91;1&#93;</a></sup> 机制在原理一节，先看怎么选。

### 能重签就重签，K8s 固定 digest 或外部审计绑定时只能保 digest

签名、attestation（构建证明）和 referrers 都按 digest 指向镜像。有重签空间时优先重签。只有引用物无法重做才需要保 digest。digest 一变，这些引用就指空。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

如果 cosign（常用镜像签名工具）签名、attestation 或 referrers 能重新生成，或者 K8s 没按 digest 写死，就重签。也可以重挂 referrers 或生成新 attestation，不必加 `--preserve-digests`。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

只有引用物无法重签时，保 digest 才是硬需求。典型场景是 K8s 按 digest 固定部署、外部审计或对账绑旧 digest、跨 registry 复制要求沿用源 digest。这时用 `hf containers push --preserve-digests IMAGE`。也可以用 `hf containers copy --preserve-digests IMAGE`。两者都按存储时的字节原样上传，digest 与 `docker push` 一致。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-7">&#91;7&#93;</a></sup>

| 你的情况 | 建议 | 代价与边界 |
|---|---|---|
| 签名、attestation、referrers 可重做 | 重签或新 attestation，不加 preserve | 保留默认路径去重收益 |
| K8s 固定 digest、外部审计绑旧 digest | 用 `--preserve-digests` 保 digest | 压缩层不去重、改动层整层上传、pull 要解压；上传量回归 `docker push` 量级（官方声明） |
| 只按 tag 拉、不引用 digest | 走默认路径 | 存储按未压缩大小计费，pull 默认整层下载 |

*表：按 digest 引用时的选择（依据官方文档 L80/L93 与 `src/hf_container/cli.py` 帮助文案）。*

### 保 digest 的代价是放弃压缩层去重，还要保留 tag 与集齐多平台 manifest

`--preserve-digests` 的代价是放弃压缩层去重。改动层整层上传，pull 端要解压。官方文档和 CLI 帮助都写了这一点。<sup><a href="#ref-5">&#91;5&#93;</a></sup> 帮助原文是 digests match `docker push`, compressed layers don't dedupe。<sup><a href="#ref-7">&#91;7&#93;</a></sup>

上传量回归 `docker push` 量级是官方公开声明，没有公开实测数字。pytorch.org 的四张表不能挪到这里用。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

两个边界容易忽略。第一，GC（清理没有 tag 引用的镜像）会删掉没有 tag 指向的镜像及层。要按 digest 拉取就必须保留 tag。这跟开关无关，所有 push 路径都一样。<sup><a href="#ref-1">&#91;1&#93;</a></sup> 第二，多平台镜像要保 digest，本地必须先集齐所有平台的 manifest。否则报 `missing locally`，官方单测也钉住了这条语义。<sup><a href="#ref-8">&#91;8&#93;</a></sup>

如果你在 K8s 里用声明式方式管理部署，可以参考[用 K8s 声明式部署的踩坑复盘](/2026/07/05/homelab-gitops-journey/)。

## 制作者先算上传与存储：反复发大镜像省的是未压缩层 chunk 上传，存储按未压缩大小计费

反复重建并发布大镜像时，hf containers 的收益有两处。一是只上传未压缩层里新增的 chunk。二是让多个版本共享未变化的 chunk。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-9">&#91;9&#93;</a></sup> 计费仍按未压缩大小算。单次发布或小镜像未必划算。

pytorch.org 2026-12-18 的公开数据里，默认路径对比经典 registry，每个 nightly 上传少 62% / 36%。六个 nightly 累计存储少 61% / 36%。<sup><a href="#ref-2">&#91;2&#93;</a></sup>

### Xet 去重只在未压缩层上生效，官方 2 GB 例子是上传约 100 MB、存储仍按 2 GB 计

Xet 去重只在未压缩层上生效。它在未压缩字节上按 chunk 找重复。Xet 是 Hugging Face Hub 的存储后端。CDC（内容定义分块）大约每 64 KB 按内容切块。重复 chunk 直接跳过，新 chunk 聚成 64 MB 的 block 上传。<sup><a href="#ref-10">&#91;10&#93;</a></sup> <sup><a href="#ref-9">&#91;9&#93;</a></sup>

gzip 会把字节搅乱。两个几乎一样的层压缩后看起来完全不同。所以 pytorch.org 的合作声明解释，Xet 要等去掉重复 chunk 后再自己压缩。<sup><a href="#ref-2">&#91;2&#93;</a></sup>

官方文档的 2 GB 例子是假设（原文是 say you rebuild）。重建 2 GB 层、更新 100 MB 依赖，能复用其余 1.9 GB 时上传约 100 MB。这一层仍按 2 GB 未压缩大小计入组织存储。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-5">&#91;5&#93;</a></sup> 计费按推送时的大小算一次。`docker push` 按压缩后字节，hf containers 按未压缩字节。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

### pytorch.org 的公开对比只适用于默认路径，值不值得迁要看发布节奏和层复用

这些公开对比只适用于 hf containers 默认路径。条件为未压缩 tar（归档打包格式）、未开 chunk cache。不能挪到 `--preserve-digests`；那条路径没有公开实测。<sup><a href="#ref-2">&#91;2&#93;</a></sup>

pytorch.org 2026-12-18 的合作声明给了四组公开数据。对比对象是给经典 registry 的同样 gzip 镜像。<sup><a href="#ref-2">&#91;2&#93;</a></sup>

| 指标（pytorch.org 公开数据） | 经典 registry（`docker push`） | hf containers push 默认 | 差值 |
|---|---|---|---|
| 每个 nightly 上传：PyTorch | 14.2 GB | 5.3 GB | −62% |
| 每个 nightly 上传：vLLM | 9.8 GB | 6.2 GB | −36% |
| 六个 nightly 累计存储：PyTorch | 85.0 GB | 33.2 GB | −61% |
| 六个 nightly 累计存储：vLLM | 58.9 GB | 37.9 GB | −36% |

*表：上传与存储（公开数据，pytorch.org 2026-12-18；仅默认路径对比经典 registry，不适用于 `--preserve-digests`）。*

按发布节奏与约束分三种情况看。频繁重建、多版本共享大量未变化层的镜像，是 Xet 最占便宜的场景。这类镜像值得试默认路径。<sup><a href="#ref-2">&#91;2&#93;</a></sup>

只推一次、没有历史版本可复用 chunk 的小镜像，上传端没有旧块可跳过。存储却按未压缩大小计费。官方 2 GB 例子已说明这一点。为“Xet”标签迁过去，收益很薄。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

如果你的现有仓库只做单次发布、频率低且层复用少，留在现有经典 registry 路径更省事。迁移还会多出 containerd image store、签名决策等成本。<sup><a href="#ref-11">&#91;11&#93;</a></sup>

如果因为签名或固定部署必须加 `--preserve-digests`，压缩层不去重、改动层整层上传。上传收益基本回到 `docker push` 量级。这等于放弃 Xet 的主要好处。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-7">&#91;7&#93;</a></sup>

发布关系也值得说清。官方公共上线是 Hugging Face 2026-12-04 的 changelog。<sup><a href="#ref-12">&#91;12&#93;</a></sup> pytorch.org 2026-12-18 那篇是 PyTorch、vLLM、Hugging Face 三方署名的合作声明。文中说当时镜像是从 Docker Hub 和 GitHub Container Registry 复制过去的，CI 直推还在 adding steps。<sup><a href="#ref-2">&#91;2&#93;</a></sup> 规划迁移时按现状算，别假设官方示例镜像已经是 CI 直推。

## 制作者再算迁移成本：CI、客户端前提和仓库边界要一次配齐

迁 CI 和签名流水线到 cr.hf.co，多出来的工作有三处。分别是客户端前提、仓库边界和签名路径。这些前提不满足，push 会直接失败。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-11">&#91;11&#93;</a></sup>

官方文档与仓库对这些前提有明确限制。仓库要先建，层与 manifest 有大小上限，pull 计入 Hub rate limit。客户端还要求 Docker 使用 containerd image store。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-11">&#91;11&#93;</a></sup>

### hf containers 依赖 containerd image store，仓库、层大小和 manifest 都有硬上限

hf containers 依赖 containerd image store。仓库、层大小和 manifest 都有硬上限。hf containers 是 `hf` CLI 的扩展，负责 build、push、pull、copy。它由 Apache-2.0 的 hf-containers 仓库维护，Python CLI 驱动 Docker 与 Rust helper。<sup><a href="#ref-11">&#91;11&#93;</a></sup>

它的 Docker 路径依赖 containerd image store（Docker 的新镜像存储后端）。Docker 29 新装默认使用。旧的 graphdriver 存储驱动与 Windows 不支持。<sup><a href="#ref-11">&#91;11&#93;</a></sup>

仓库侧有几项硬前提。先创建仓库再推，推到不存在的仓库报 `NAME_UNKNOWN`。仓库名小写。层最大 100 GB、manifest 最大 4 MiB。pull 计入 Hub rate limit（按镜像解析请求计数）。登录后按账号计，不按 IP 计。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

多平台镜像用 `--preserve-digests` 时，本地要先集齐所有平台 manifest。否则报 `missing locally`。<sup><a href="#ref-8">&#91;8&#93;</a></sup> 无论是否加 preserve，按 digest 拉取都要保留 tag 对抗 GC。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

本地开发环境（含 Docker 容器内工作流）可以参考[容器内的开发环境配置](/2026/02/08/dotfiles/)。

### 签名与 CI 迁移是额外步骤，pytorch.org 当时也还在从 Docker Hub 和 GHCR 复制

签名与验证工具本身可以原样用到 cr.hf.co。迁移多出来的步骤在 digest 决策和 CI 直推。Docker、Podman、containerd、Kubernetes、crane、skopeo、ORAS、Helm 和 cosign 支持多架构与 referrers。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

对已有签名流程，真正的变化在 digest。默认 push 会换 digest，所以先按上一节决定重签还是 preserve。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

CI 直推也不是开箱即用。pytorch.org 2026-12-18 说当时镜像是 copied from Docker Hub and GitHub Container Registry。CI 直推还在 adding steps。<sup><a href="#ref-2">&#91;2&#93;</a></sup>

如果你的 CI 用 GitHub Actions，可以参考[用 Docker sandbox 隔离 Agent 工作流](/2026/06/27/gh-aw-overview/)来规划构建隔离。但直推 cr.hf.co 的凭据、仓库创建与 containerd image store 检查都要自己加进流水线。

一个实际迁移顺序是：先在本地复跑构建基线（命令见附录）。再对无写权限的公开仓库做匿名只读核对（命令见附录）。最后在内部仓库带 tag 做一次最小验证。验证通过后，再决定默认路径还是对少数镜像开 `--preserve-digests`。

## 省上传却未必更快：未压缩层换来 chunk 去重，也换掉了原 digest 和默认整层下载

前面三类收益和代价都指向同一个机制。Xet 去重发生在未压缩层字节上。hf containers 默认 push 为保持未压缩，会改写 manifest：层 digest 换成 diff_id（层解压后未压缩 tar 的 SHA-256），size 换成未压缩大小。改写 manifest 换掉 digest；pull 侧默认整层下载，又让“传得少”停在 push 端。<sup><a href="#ref-13">&#91;13&#93;</a></sup> <sup><a href="#ref-1">&#91;1&#93;</a></sup>

```mermaid
flowchart TB
    A["默认 push"] --> B["改写 manifest<br/>digest 换成 diff_id"]
    B --> C["manifest 字节变<br/>digest 变"]
    A --> D["层存未压缩 tar"]
    D --> E["Xet 按 chunk 去重<br/>只省上传存储"]
```

*图 1：hf containers 默认 push 示意（diff_id 是层解压后未压缩 tar 的 SHA-256；依据固定提交 oci.rs:178-195、push.rs:329/546-559/639-668 与官方文档；示意流程，非实测）。*

```mermaid
flowchart TB
    F["默认 pull"] --> G["cache 默认 0<br/>整层下载"]
    F --> H["开 cache<br/>热缓存才补变化块"]
```

*图 2：pull 行为示意（依据固定提交 xet.rs:82-92、PR #34 与 PR #18；示意流程，非实测）。*

### Xet 按 chunk 去重要求未压缩 tar，默认 push 因此改写 manifest 字段并换掉 digest

Xet 按 chunk 去重要求未压缩 tar。默认 push 因此改写 manifest 字段并换掉 digest。层要先存成未压缩的 tar（归档打包格式）。gzip 把字节顺序搅乱后，相同内容的两个层在压缩字节上几乎完全不同。去重就失效。<sup><a href="#ref-2">&#91;2&#93;</a></sup> <sup><a href="#ref-10">&#91;10&#93;</a></sup>

所以 hf containers 默认 push 时先把层按未压缩 tar 存，再交给 Xet 按 chunk 去重。<sup><a href="#ref-1">&#91;1&#93;</a></sup> 同时，客户端会改写 manifest。layer descriptor 的 digest 换成 diff_id，size 换成未压缩 tar 大小，mediaType 统一成 OCI。<sup><a href="#ref-13">&#91;13&#93;</a></sup> <sup><a href="#ref-1">&#91;1&#93;</a></sup>

这里的 diff_id 是层解压后未压缩 tar 的 SHA-256。layer descriptor digest 是 registry 里存的 blob 的 SHA-256。压缩层两者不同，未压缩层两者相同。OCI 规范提醒不要混。<sup><a href="#ref-14">&#91;14&#93;</a></sup>

manifest digest 是 manifest 原始字节的 SHA-256，不做字段规范化。<sup><a href="#ref-15">&#91;15&#93;</a></sup> 因此 manifest 字节一变，manifest digest 就变。内容改动会一路传导。层字节变 → layer digest 变 → manifest 字节变 → manifest digest 变。多平台时，各平台的 manifest（子 manifest）digest 变。index（多平台镜像清单）的 digest 也变。chunk 数量不在这条链里。内容改动通过整层字节间接换 digest，不按改了多少 chunk 缩放。

这是从固定提交客户端代码和 OCI 规范推出的结论，不是官方原话。<sup><a href="#ref-13">&#91;13&#93;</a></sup> <sup><a href="#ref-8">&#91;8&#93;</a></sup> <sup><a href="#ref-14">&#91;14&#93;</a></sup> 完整的字段改写与源码行号放在附录。

本地复跑里只改表示层，manifest digest 从 `sha256:f37e980a…` 变 `sha256:80387010…`。diff_ids 不变，未压缩 tar 310784 B。匿名只读抓取 vllm/vllm `v0.34.0-x86_64-zstd`。40 个 layer 全是未压缩 tar，且 40/40 层 digest 等于 diff_id。`v0.29.0` 是 37/37。全程没登录、没写入、没下载 layer 正文。

### pull 默认整层下载，chunk cache 默认关闭，所以传得少不等于下载快

pull 默认整层下载，chunk cache 默认关闭。所以传得少不等于下载快。chunk cache 默认值 0（`HF_CONTAINER_CHUNK_CACHE_BYTES=0`）。关着时，pull 每个缺的层都整层下载。这是 PR #34 的官方更正。<sup><a href="#ref-4">&#91;4&#93;</a></sup> <sup><a href="#ref-3">&#91;3&#93;</a></sup>

开了 cache 也只是在有热缓存时补变化块。冷拉反而更慢。PR #18 里 vllm 带 20 GB cache 是 133.8 / 135.0 秒，不带 cache 是 91.2 / 90.0 秒。<sup><a href="#ref-6">&#91;6&#93;</a></sup>

未压缩存储还会让默认下载量变大。不开 cache 时 vLLM 下载 13.4 GB，比经典 registry 的 10.0 GB 多 3.4 GB。pytorch.org 的解释是 Xet 用 LZ4（轻量压缩算法）压缩，压缩率比 gzip 轻。<sup><a href="#ref-2">&#91;2&#93;</a></sup> `docker pull cr.hf.co/...` 还要按未压缩层、每层单连接下载。客户端差异也会把“传得少”抵消掉。<sup><a href="#ref-2">&#91;2&#93;</a></sup> 所以“上传少传了多少 chunk”不能推出“pull 快了多少”。两者要分开看。

### digest 只在部署固定与签名时成为问题，其余场景它只是字节哈希

digest 变化本身不影响镜像能不能跑。按 tag 拉取、不引用 digest 的消费者不会感知到它。<sup><a href="#ref-1">&#91;1&#93;</a></sup> 它变成问题时，都是因为有人把 digest 当镜像身份引用。场景包括 K8s 按 digest 固定部署、cosign 签名或 attestation/referrers 指向旧 digest、跨仓库复制要求沿用源 digest、审计对账绑旧 digest。<sup><a href="#ref-1">&#91;1&#93;</a></sup>

这些场景才走“能重签就重签，不能重签才 `--preserve-digests`”那条路。其余场景放心用默认路径拿上传与存储收益，同时保留 tag 对抗 GC。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-8">&#91;8&#93;</a></sup>

想补 OCI 规范和 runc 的背景，可以先看[OCI 运行时规范与 runc 的位置](/2017/05/11/analysis-1/)。

## 行动清单：按 digest 是否被引用分流，再决定默认路径还是迁移

按 digest 是否被引用分流：先判断引用，再决定默认路径、重签还是保 digest。

1. **使用者：** 先列出所有按 digest 引用镜像的地方。包括 cosign 签名、attestation/referrers、K8s 固定部署、跨仓库复制、审计对账。一个都没有，就直接走默认路径，不用 preserve。
2. **使用者：** 有引用时先问引用物能不能对现有镜像重做。能重签、重挂 referrers 或生成新 attestation，就重签，不必 `--preserve-digests`。
3. **使用者：** 只有 K8s 按 digest 固定、外部审计绑旧 digest 这类重签无效的场景才加 `--preserve-digests`。同时接受改动层整层上传、pull 解压、上传量回归 `docker push` 量级。还要保留 tag 对抗 GC，多平台先集齐所有平台 manifest。
4. **使用者：** 只按 tag 拉取时，默认 pull 是整层下载。想只补变化块再开 `HF_CONTAINER_CHUNK_CACHE_BYTES`。它是实验性开关，冷 pull 可能更慢、更占本地盘。
5. **制作者：** 统计反复发布的大镜像（nightly、频繁重建、多版本共享层）的上传与存储量。只有多版本重复发布才谈得上 Xet 去重收益。单次小镜像别只为了 Xet 迁。
6. **制作者：** 确认 Docker 使用 containerd image store，先创建小写仓库名。检查层 ≤100 GB、manifest ≤4 MiB。pull 计入 Hub rate limit。
7. **制作者：** 签名与 CI 迁移按“能重签就重签、不能重签才 preserve”选路径。CI 直推是新增步骤；pytorch.org 当时镜像还是从 Docker Hub/GHCR 复制。多平台 preserve 缺 manifest 会报 `missing locally`。
8. **制作者：** 先在本地跑附录的 E2/E3 对齐构建基线。再对公开仓库做匿名只读 E5，最后在内部仓库带 tag 做最小验证。不要把 `--preserve-digests` 当默认开关。
9. **两边都记住：** 没开 chunk cache 时“传得少”不等于“下载一定更快”。`--preserve-digests` 也不能对抗 GC。

## 常见问题：三个前提想清楚就不会选错路径

三个问题分别对应发布关系、digest 来源和 pull 行为，前提想清楚就不会选错。

**cr.hf.co 是 PyTorch、vLLM 和 Hugging Face 共同运营的仓库吗？**
官方公共上线是 Hugging Face 2026-12-04 的 changelog。<sup><a href="#ref-12">&#91;12&#93;</a></sup> pytorch.org 2026-12-18 的博客是 PyTorch、vLLM、Hugging Face 三方署名的合作声明。文中明说当时镜像是从 Docker Hub 和 GitHub Container Registry 复制的，CI 直推还在 adding steps。<sup><a href="#ref-2">&#91;2&#93;</a></sup> HF 文档把 hf containers 列为推荐客户端，并把 vllm/vllm 当作示例容器仓库页。<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-16">&#91;16&#93;</a></sup>

**digest 是按 chunk 数量算出来的吗？**
不是。manifest digest 是 manifest JSON 原始字节的 SHA-256。layer descriptor digest 是 registry 里存的 blob 字节的 SHA-256。chunk 只是 Xet 传输与存储的单位，只影响上传与存储字节数。<sup><a href="#ref-14">&#91;14&#93;</a></sup> <sup><a href="#ref-15">&#91;15&#93;</a></sup> <sup><a href="#ref-10">&#91;10&#93;</a></sup>

**hf containers pull 一定更快或更省流量吗？**
不一定。chunk cache 默认关闭（`HF_CONTAINER_CHUNK_CACHE_BYTES=0`）。关着时每个缺的层整层下载。pytorch.org 公开数据里，不带 cache 的 vLLM 下载 13.4 GB，比经典 registry 的 10.0 GB 更多。带 20 GB cache 的冷 pull 又比不带 cache 更慢。<sup><a href="#ref-4">&#91;4&#93;</a></sup> <sup><a href="#ref-3">&#91;3&#93;</a></sup> <sup><a href="#ref-2">&#91;2&#93;</a></sup> <sup><a href="#ref-6">&#91;6&#93;</a></sup>

## 附录：正文每个数字都有对应的复跑命令或固定提交源码

附录里的每个数字都能用下面的命令或固定提交行号复核。这些是后置材料。需要 HF 写权限的推送、上传这类写操作只能按 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441` 读码推演，不能算实测。

### E2/E3 本地实测：先解包 OCI tar 再核对四类 digest 与改写后的 manifest

E2/E3 证明两件事。同一内容重建可复现；只改表示层就能换 manifest digest。下面的命令可以在 /tmp 复跑。本次环境是 Docker 29.10.2 / buildx 0.39.1 / python3 3.15.3。hash 随环境可能不同；字节长度和不变量才是一致判据。`docker buildx build --output type=oci,dest=...` 写出的是 tar 包。`dest=` 必须指向 `.oci` 文件，不能指向已存在目录。产出必须先 `tar -xf` 解包，否则读不到里面的 `index.json`。

```bash
cd /tmp/xet-exp && mkdir -p v0 v1 v2 v3
python3 - <<'PY'
import os
os.makedirs('v0', exist_ok=True)
open('v0/a.txt','wb').write(b'hello v0\n')
open('v0/big.bin','wb').write(bytes(307200))
open('v0/f.txt','wb').write(b'f\n')
open('v0/Dockerfile','wb').write(b'FROM scratch\nCOPY a.txt big.bin f.txt /\n')
PY
# v0 基线；v1 相同内容重建；v2 给 big.bin 追加 12 字节；v3 只加 ENV 和 LABEL
docker buildx build --output type=oci,dest=/tmp/xet-exp/v0.oci --tag exp:v0 v0
docker buildx build --output type=oci,dest=/tmp/xet-exp/v1.oci --tag exp:v1 v0
cp v0/a.txt v0/f.txt v0/Dockerfile v2/ && cp v0/big.bin v2/big.bin && printf '0123456789ab' >> v2/big.bin
docker buildx build --output type=oci,dest=/tmp/xet-exp/v2.oci --tag exp:v2 v2
{ cat v0/Dockerfile; printf 'ENV EXP_VARIANT=3\nLABEL exp.variant="3"\n'; } > v3/Dockerfile
cp v0/a.txt v0/big.bin v0/f.txt v3/
docker buildx build --output type=oci,dest=/tmp/xet-exp/v3.oci --tag exp:v3 v3
# 产出是 tar 包：先解包，后续脚本读 x0/x1/x2/x3 目录
mkdir -p x0 x1 x2 x3 && for n in 0 1 2 3; do tar -xf v$n.oci -C x$n; done
file v0.oci
python3 - <<'PY'
import json, hashlib, gzip
sh = lambda b: 'sha256:'+hashlib.sha256(b).hexdigest()
for name in ('v0','v1','v2','v3'):
    root = f'/tmp/xet-exp/x{name[1]}'
    idx = json.load(open(f'{root}/index.json'))
    top = idx['manifests'][0]['digest']
    blob = lambda d: open(f'{root}/blobs/sha256/'+d.split(':')[1], 'rb').read()
    man_bytes = blob(top); man = json.loads(man_bytes)
    conf_bytes = blob(man['config']['digest']); conf = json.loads(conf_bytes)
    l0 = man['layers'][0]; raw = blob(l0['digest']); unz = gzip.decompress(raw)
    print(name, '| index:', top[:19],
          '| manifest==top:', sh(man_bytes) == top,
          '| config:', man['config']['digest'][:19],
          '| layer:', l0['digest'][:19], '| mt:', l0['mediaType'],
          '| digest==diff_id:', l0['digest'] == conf['rootfs']['diff_ids'][0],
          '| gunzip sha==diff_id:', sh(unz) == conf['rootfs']['diff_ids'][0],
          '| blobB:', len(raw), '| gunzipB:', len(unz), '| diff0:', conf['rootfs']['diff_ids'][0][:19])
PY
python3 - <<'PY'
import json, hashlib, gzip, copy
def sha(b): return 'sha256:'+hashlib.sha256(b).hexdigest()
root='/tmp/xet-exp/x1'   # 先 tar -xf v1.oci -C x1 解包
idx=json.load(open(f'{root}/index.json'))
blob=lambda d: open(f'{root}/blobs/sha256/'+d.split(':')[1],'rb').read()
top=idx['manifests'][0]['digest']; orig=blob(top); m=json.loads(orig)
conf=json.loads(blob(m['config']['digest'])); diffs=conf['rootfs']['diff_ids']
new=copy.deepcopy(m)
for (l,d) in zip(new['layers'], diffs):
    tar=gzip.decompress(blob(l['digest']))
    assert sha(tar)==d, 'gunzip 后 sha256 应等于 diff_id'
    l['mediaType']='application/vnd.oci.image.layer.v1.tar'; l['digest']=d; l['size']=len(tar)
if new['config']['mediaType']=='application/vnd.docker.container.image.v1+json':
    new['config']['mediaType']='application/vnd.oci.image.config.v1+json'
new['mediaType']='application/vnd.oci.image.manifest.v1+json'
out=json.dumps(new, separators=(',',':')).encode()
print('orig manifest digest   :', sha(orig))
print('to_tar manifest digest :', sha(out))
print('digest changed         :', sha(out)!=sha(orig))
print('diff_ids unchanged     :', new['layers'][0]['digest']==diffs[0])
print('uncompressed tar bytes :', new['layers'][0]['size'])
PY
```

这段命令先造一个 `FROM scratch` 的约 300 KB 小镜像。再用 buildx 导出四份 OCI layout：v0 基线，v1 相同内容重建，v2 给 `big.bin` 追加 12 字节，v3 只改 ENV 和 LABEL。`file v0.oci` 会看到 POSIX tar archive。所以必须先 `tar -xf v0.oci -C x0` 解包。`dest=` 指向的是 `.oci` 文件而不是目录；产出本身是 tar 包，不解包就读不到 `x0/index.json`。第一段 Python 沿 `index.json` → manifest → config 读三层。它核对 manifest 字节的 sha256 等于 `index.json` 指向、压缩层的 layer digest 不等于 diff_id、gunzip 后 sha256 等于 diff_id，并打印 blob 与 gunzip 长度。第二段按 `to_tar()` 规则只改 layer 的 mediaType、digest、size 再序列化。它验证“只改表示层就换 manifest digest、diff_ids 不变”。

复跑记录（2026-12-21 第 2 轮）：

- v0：layer blob digest `sha256:0c5d8972…`（blob 493 B），diff_id `sha256:1b949938…`，manifest digest `sha256:f37e980a…`，config digest `sha256:1ff4760f…`。gunzip 后 310784 B，大于 `big.bin` 的 307200 B；其 sha256 等于 diff_id。
- v1：四项 digest 与 v0 完全一致。
- v2：layer `sha256:a7975ba8…`（blob 510 B），config `sha256:f824994d…`，manifest `sha256:25aacfe0…`，diff_id `sha256:4260cde3…`，gunzip 311296 B。
- v3：layer 仍 `sha256:0c5d8972…`（493 B），diff_id 仍 `sha256:1b949938…`，config `sha256:a18c977e…`，manifest `sha256:a09bcd14…`。
- E3：改写 v1 的 gzip manifest 后，manifest digest 从 `sha256:f37e980a…` 变成 `sha256:80387010…`。diff_ids 不变，未压缩 tar 310784 B。

### E4 模拟：chunk 几乎全复用，整层 sha256 仍然改变

E4 的结论是 chunk 几乎全复用、整层 sha256 仍然改变，但它只是模拟：用自写的 gear-hash 做内容定义分块，不是 xet-core 的真实分块算法，不能用来宣称 cr.hf.co 的真实字节节省。

```bash
python3 - <<'PY'
import hashlib, random, tarfile, io
random.seed(0)
data = bytes(random.getrandbits(8) for _ in range(2*1024*1024))
v2   = data[:1000*1024] + b'\x00'*4096 + data[1000*1024+4096:]
def tarbytes(payload):
    buf=io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w', format=tarfile.PAX_FORMAT) as t:
        info=tarfile.TarInfo('data.bin'); info.size=len(payload)
        t.addfile(info, io.BytesIO(payload))
    return buf.getvalue()
t1, t2 = tarbytes(data), tarbytes(v2)
print('tar sha256 differ:', hashlib.sha256(t1).hexdigest()!=hashlib.sha256(t2).hexdigest(),
      '| sizes:', len(t1), len(t2))
def cdc(b, avg=8192, mn=2048, mx=65536):
    MASK=avg-1; chunks=[]; i=0
    while i < len(b):
        h=0; j=i
        while j < len(b) and j-i < mx:
            h=((h<<1)+b[j]) & 0xFFFFFFFF
            j+=1
            if j-i>=mn and (h & MASK)==0: break
        chunks.append(b[i:j]); i=j
    return chunks
c1, c2 = cdc(t1), cdc(t2)
s1=set(c1)
reused=[c for c in c2 if c in s1]
print('chunks:', len(c1), len(c2), '| reused:', len(reused), '| ratio chunks:',
      round(len(reused)/len(c2)*100,1), '| ratio bytes:',
      round(sum(map(len,reused))/sum(map(len,c2))*100,1))
PY
```

这段生成 2 MiB 确定性数据，把中间 4 KB 替换掉。再分别打成 PAX tar 并比较 sha256 与分块复用率。复跑结果：两份 tar 各 2099200 B，sha256 不同。chunks 为 210 / 212，reused 209；chunk 复用率 98.6%，字节复用率 99.1%。chunk 复用再高也拦不住整层 sha256 改变。这组数字是模拟结果，不是 xet-core 实测。

### E5 匿名只读：线上层都是未压缩 tar，40/40 与 37/37 层 digest 等于 diff_id

E5 只从线上读取 manifest 与 config，就能证明层都是未压缩 tar 且 descriptor digest 等于 diff_id。全程匿名、不下载 layer 正文。

```bash
cd /tmp/xet-exp
TAG=${TAG:-v0.34.0-x86_64-zstd}
RECORDED_INDEX=sha256:c7fd8911ee509d3bb52a91739990e3f639d5e7ce2d794e07de6aa431517110c0
TOKEN=$(curl -s "https://huggingface.co/api/registry/token?service=https%3A%2F%2Fcr.hf.co&scope=repository%3Avllm%2Fvllm%3Apull" | jq -r .token)
curl -s -D hdr-index.txt -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json' \
  "https://cr.hf.co/v2/vllm/vllm/manifests/$TAG" -o index.json
grep -i '^docker-content-digest' hdr-index.txt
sha256sum index.json
# tag 漂移或 404 MANIFEST_UNKNOWN 时，改用记录在案的 digest 直接抓
# curl -s -D hdr-index.txt -H "Authorization: Bearer $TOKEN" \
#   -H 'Accept: application/vnd.oci.image.index.v1+json' \
#   "https://cr.hf.co/v2/vllm/vllm/manifests/$RECORDED_INDEX" -o index.json
MAN=$(jq -r '.manifests[] | select(.platform.architecture=="amd64" and .platform.os=="linux") | .digest' index.json | head -1)
curl -s -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
  "https://cr.hf.co/v2/vllm/vllm/manifests/$MAN" -o manifest.json
CFG=$(jq -r .config.digest manifest.json)
curl -sL -H "Authorization: Bearer $TOKEN" "https://cr.hf.co/v2/vllm/vllm/blobs/$CFG" -o config.json
sha256sum config.json
python3 - <<'PY'
import json
m=json.load(open('/tmp/xet-exp/manifest.json')); c=json.load(open('/tmp/xet-exp/config.json'))
diffs=c['rootfs']['diff_ids']; L=m['layers']
print('layers:', len(L), 'diff_ids:', len(diffs))
print('all mediaType tar:', all(l['mediaType']=='application/vnd.oci.image.layer.v1.tar' for l in L))
print('digest==diff_id  :', sum(l['digest']==d for l,d in zip(L,diffs)), '/', len(L))
PY
```

这段先向 `huggingface.co` 的 token 端点要一个只带 pull 权限的匿名 token。再拿它去数据面 `cr.hf.co` 读 index、amd64 manifest 和 config。全程不登录、不写入、不下载任何 layer 正文。`grep docker-content-digest` 和 `sha256sum index.json` 应当一致。这是顶层 index digest 等于响应体字节 sha256 的校验。若 tag 被重指向或返回 404，就改用记录在案的 index digest `sha256:c7fd8911…` 或 amd64 manifest `sha256:d88581b6…` 直接抓。判据仍是层数 N/N 与 mediaType 全等。复跑记录：index digest `sha256:c7fd8911…`（667 B），amd64 manifest `sha256:d88581b6…`（6329 B），config `sha256:ed4090fb…`（46292 B，下载字节 sha256 与它一致）。`v0.34.0-x86_64-zstd` 40/40 层都是 `application/vnd.oci.image.layer.v1.tar` 且 digest 等于 diff_id；`v0.29.0` 为 37/37。`x-xet-hash` 响应头是整个文件在 Xet 里的哈希，不是 OCI digest。<sup><a href="#ref-15">&#91;15&#93;</a></sup>

### E6 代码推断：固定提交的每一行都对应默认 push 与 preserve 的分叉

E6 的结论来自固定提交源码推演，不是实测。push、注册仓库、manifest PUT 与 `--preserve-digests` 的服务端行为都需要 HF 写权限。匿名 token 请求 `pull,push` 会被降级为 `pull`；`_hf/xet-token?op=write` 返回 401 insufficient_scope。所以 E6 只能固定在提交 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441` 上读码推演，不能写成实测。

```bash
git init --quiet hf-containers && cd hf-containers
git remote add origin https://github.com/huggingface/hf-containers
git fetch --quiet --depth 1 origin d84c46eb55d7c9fabc7f35201f6fd7ef07d39441
git checkout --quiet FETCH_HEAD
git rev-parse HEAD
sed -n '178,195p' helper/src/oci.rs      # Manifest::to_tar
sed -n '329p'     helper/src/push.rs     # preserve_digests 分叉
sed -n '423,430p' helper/src/push.rs     # unchanged()：no-op 复用原字节
sed -n '538,544p' helper/src/push.rs     # preserve()：逐字节上传
sed -n '639,668p' helper/src/push.rs     # layer()：HEAD /blobs/<diff_id> 探针
sed -n '315,328p' helper/src/registry.rs # digest = sha256(bytes)
sed -n '840,882p' helper/src/push.rs     # 固化语义的三个单测
```

这段先拉取固定提交，并确认 `git rev-parse HEAD` 等于 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`。再用 `sed` 读出七个关键位置。包括 `to_tar()` 的字段改写、`push.rs:329` 的 convert/preserve 分叉、`unchanged()` 的 no-op 复用原字节。还有 `preserve()` 的逐字节上传、`layer()` 按 diff_id 做 HEAD 探针、`registry.rs` 的 digest=sha256(bytes)，以及三个固化上述语义的官方单测。

<div class="table-scroll">

| 步 | 文件:行 @ `d84c46e…` | 读到的语句要点 | 推出 |
|---|---|---|---|
| 1 | `helper/src/push.rs:329` | `if opts.preserve_digests { ctx.preserve().await } else { ctx.convert().await }` | 只有两条路径：默认转换、`--preserve-digests` 原样 |
| 2 | `helper/src/push.rs:546-559` | `image()` 读 config、解析 diff_ids、逐层 `layer()`、`to_tar()`、`Plan::unchanged(bytes, …)` | 默认路径会重写 manifest；config 按原 digest 上传 |
| 3 | `helper/src/oci.rs:178-195` | `to_tar()`：layer mediaType→`OCI_LAYER_TAR`、digest→diff_id、size→未压缩大小；config/manifest 类型统一为 OCI | 层 descriptor 字段改写，manifest 字节变 |
| 4 | `helper/src/push.rs:639-668`、`helper/src/registry.rs:350-362` | `layer()` 先 `HEAD /blobs/<diff_id>`；命中就不读本地层；否则解压流现场算 sha256，与 config 不符即报错 | 去重探针按 diff_id；省上传发生在上传层，不改 manifest 字节 |
| 5 | `helper/src/push.rs:423-430` | `unchanged()`：转换前后 JSON 语义相等才复用原始 bytes | 只有无实际改写的 no-op 才保住 digest |
| 6 | `helper/src/registry.rs:315-328`、`helper/src/push.rs:344-364` | `digest = sha256(&bytes)`；`put_manifest` 返回 `sha256(bytes)`；最终打印顶层 manifest 的返回值 | manifest digest 是提交字节的 SHA-256，无规范化 |
| 7 | `helper/src/push.rs:478-536`（含 503、518-522） | 子 manifest digest 重算；attestation 的 `vnd.docker.reference.digest` 注解被改写 | 多 arch：子 manifest 变 → index 的 `manifests[].digest` 变 → index digest 变 |
| 8 | `helper/src/push.rs:538-544`、`576-602` | `preserve()` 走 `Plan::verbatim` + `raw_blob`；`Registration` 批量注册 | `--preserve-digests` 逐字节上传，digest 与 `docker push` 一致 |
| 9 | `helper/src/push.rs:396-399`、`840-882` | 缺平台报错 `cannot preserve digests: ... missing locally`；三个单测断言压缩层改写、verbatim 原样、缺平台拒绝 | 多 arch 保 digest 需本地集齐所有平台 manifest |
| 10 | `helper/src/xet.rs:82-92`、`src/hf_container/cli.py:245-249/268-272`、官方文档 L80/L93/L211/L222/L224-227 | chunk cache 默认 0；帮助文案 compressed layers don't dedupe；docs 说明 different digests、代价、GC 留 tag 与计费按推送大小 | 代价与边界有一手文档支撑，不是推论 |

</div>

*表：E6 固定提交代码推断十步表（全部为读码推演，非实测；行号可用上面的 `sed` 命令核对）。*

### manifest/diff_id 细节与变体矩阵：四类 digest 各算各的字节

上层对下层敏感的只有字节。layer blob digest 是 registry 里存的 blob 字节的 SHA-256。diff_id 是解压后未压缩 tar 的 SHA-256。manifest digest 是 manifest JSON 原始字节的 SHA-256。config digest 是 config JSON 原始字节的 SHA-256。同一份 JSON 字段重排后语义相等、字节不同，digest 就不同。这说明没有 canonicalization。v0 基线四个值分别是 layer `sha256:0c5d8972…`（493 B）、diff_id `sha256:1b949938…`、manifest `sha256:f37e980a…`、config `sha256:1ff4760f…`。它们对应四个不同对象，不能互相替代。

<div class="table-scroll">

| 变体 | 操作 | 受影响的 digest | 依据 |
|---|---|---|---|
| V0 | 基线：buildx gzip 导出小镜像 | layer `sha256:0c5d8972…`（493 B）<br>config `sha256:1ff4760f…`<br>manifest `sha256:f37e980a…`<br>单平台导出无独立 index 对象；`index.json` 的 `manifests[0].digest` 即该 manifest digest | 本地实测 E2 |
| V1 | 相同内容重建 | layer、config、manifest、index 均与 v0 一致 | 本地实测 E2 |
| V2 | `big.bin` 追加 12 字节 | layer 变（`sha256:a7975ba8…`，510 B）<br>config 变（`sha256:f824994d…`，因 diff_ids 变）<br>manifest 变（`sha256:25aacfe0…`）<br>index 变 | 本地实测 E2 |
| V3 | 仅 ENV/LABEL | layer 不变（`sha256:0c5d8972…`，493 B）<br>config 变（`sha256:a18c977e…`）<br>manifest 变（`sha256:a09bcd14…`）<br>index 变；diff_id 仍 `sha256:1b949938…` | 本地实测 E2 |
| V4 | 仅压缩表示变化（同一 tar：gzip ↔ 未压缩） | layer 变（gzip digest ↔ diff_id）<br>config 不变<br>manifest 变<br>index 变 | 本地实测 E2/E3 |
| V5 | hf containers push 默认（to_tar 改写、mediaType 统一 OCI） | layer 变（换成 diff_id）<br>config 通常不变（除非 diff_ids 本就变）<br>manifest 变<br>index 变（多 arch 时） | 代码推断 E6；只读侧证 E5（40/40、37/37） |
| V6 | `--preserve-digests` | layer、config、manifest、index 均与源一致（多 arch 需本地集齐全部平台 manifest） | 代码推断 E6；官方文档 L80 |
| V7 | 多 arch index（含 attestation） | layer 同 V5<br>config 同 V5<br>子 manifest 变<br>index 变，且 attestation 注解 `vnd.docker.reference.digest` 被改写 | 代码推断 push.rs:478-536 |
| V8 | 源本身已是未压缩 OCI tar 且 manifest 语义无需改写 | layer、config、manifest、index 均与源一致（`unchanged()` no-op） | 代码推断 push.rs:423-430 |

</div>

*表：变体与受影响的 digest（V0-V4 为 2026-12-21 本地复跑实测，V5-V8 为固定提交代码推断；hash 随环境可不同，以复跑实读为准；E5 只读侧证 V5 的线上形态）。*

### 边界与未验证：只读探测证明存储形态，证明不了速度与去重

只读探测与代码推断只能证明存储形态和分叉逻辑，速度与去重收益仍属未验证；边界清单里有些是官方声明，有些是本文没跑过的推送、上传操作。

- OCI 工具链兼容（Docker、Podman、containerd、Kubernetes、crane、skopeo、ORAS、Helm、cosign）只有官方文档 L18 的说明。本机没有这些工具，列在这里作未验证项。<sup><a href="#ref-1">&#91;1&#93;</a></sup>
- push、注册仓库、manifest PUT、GC 与 `--preserve-digests` 的服务端结果需要 HF 写权限，本文没有运行。匿名 token 请求 `pull,push` 会被降级为 `pull`；`_hf/xet-token?op=write` 返回 401 insufficient_scope。
- 服务端去重实现、xet-core 真实分块算法、`/_hf/blobs` 的 created 语义、GC 触发时延、镜像页 `Xet deduplication` 字段的统计公式都未验证。vllm/vllm 页面显示 56.5%（截取时间 2026-12-20 14:48:53 GMT）。这是页面字段、公式未公开，不能当作 Hugging Face 官方 benchmark 结论。<sup><a href="#ref-16">&#91;16&#93;</a></sup>
- `x-xet-hash` 是 cr.hf.co 对 blob 的响应头，表示整个文件在 Xet 里的哈希，不是 OCI digest。<sup><a href="#ref-15">&#91;15&#93;</a></sup>
- hf-containers 仓库访问时是 0 个 open issue，没有公开踩坑 issue 可引；这只能说明没有公开记录，不等于没有问题。<sup><a href="#ref-11">&#91;11&#93;</a></sup>
- 匿名只读证明的是线上存储形态（层为未压缩 tar、descriptor digest 等于 diff_id）。它不能推出下载速度或服务端去重收益。tag 被重指向或删除时改用记录在案的 index digest `sha256:c7fd8911…` 或 amd64 manifest `sha256:d88581b6…` 抓取。判据仍是层数 N/N 与 mediaType 全等。<sup><a href="#ref-1">&#91;1&#93;</a></sup>
- 文件名与行号固定在 `huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`。官方文档若改口（preserve 语义、chunk cache 默认值、GC 行为），需要重跑实验再改结论。<sup><a href="#ref-11">&#91;11&#93;</a></sup>

## 参考资料

- <a id="ref-1"></a>&#91;1&#93; Hugging Face Containers 官方文档（digest 与 --preserve-digests、GC、计费、限额）: https://huggingface.co/docs/hub/containers
- <a id="ref-2"></a>&#91;2&#93; PyTorch / vLLM / Hugging Face 合作声明（pytorch.org，2026-12-18）: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
- <a id="ref-3"></a>&#91;3&#93; hf-containers PR #34：pull 默认整层下载的官方更正（2026-12-01 合入）: https://github.com/huggingface/hf-containers/pull/34
- <a id="ref-4"></a>&#91;4&#93; 固定提交 helper/src/xet.rs（HF_CONTAINER_CHUNK_CACHE_BYTES 默认 0）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
- <a id="ref-5"></a>&#91;5&#93; 固定提交 README.md（2 GB/100 MB 示例、chunk cache 默认关闭）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
- <a id="ref-6"></a>&#91;6&#93; hf-containers PR #18：chunk cache 默认关闭与冷 pull 实测: https://github.com/huggingface/hf-containers/pull/18
- <a id="ref-7"></a>&#91;7&#93; 固定提交 src/hf_container/cli.py（--preserve-digests 帮助文案）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
- <a id="ref-8"></a>&#91;8&#93; 固定提交 helper/src/push.rs（分叉、preserve、layer 探针、单测）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
- <a id="ref-9"></a>&#91;9&#93; Hugging Face Xet 概览: https://huggingface.co/docs/hub/xet/index
- <a id="ref-10"></a>&#91;10&#93; Hugging Face Xet 去重文档（CDC 约 64 KB、64 MB block）: https://huggingface.co/docs/hub/xet/deduplication
- <a id="ref-11"></a>&#91;11&#93; huggingface/hf-containers 仓库（Apache-2.0）: https://github.com/huggingface/hf-containers
- <a id="ref-12"></a>&#91;12&#93; Hugging Face Changelog：Enable Container Repos（2026-12-04）: https://huggingface.co/changelog/enable-container-repos
- <a id="ref-13"></a>&#91;13&#93; 固定提交 helper/src/oci.rs（to_tar、sha256）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
- <a id="ref-14"></a>&#91;14&#93; OCI image-spec config.md（DiffID 与 layer digest 的区别）: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
- <a id="ref-15"></a>&#91;15&#93; 固定提交 helper/src/registry.rs（manifest digest = sha256(bytes)、x-xet-hash）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
- <a id="ref-16"></a>&#91;16&#93; vllm/vllm Container Repo 示例页（页面字段 56.5%）: https://huggingface.co/containers/vllm/vllm

[1]: https://huggingface.co/docs/hub/containers
[2]: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
[3]: https://github.com/huggingface/hf-containers/pull/34
[4]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
[5]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
[6]: https://github.com/huggingface/hf-containers/pull/18
[7]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
[8]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
[9]: https://huggingface.co/docs/hub/xet/index
[10]: https://huggingface.co/docs/hub/xet/deduplication
[11]: https://github.com/huggingface/hf-containers
[12]: https://huggingface.co/changelog/enable-container-repos
[13]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
[14]: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
[15]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
[16]: https://huggingface.co/containers/vllm/vllm
