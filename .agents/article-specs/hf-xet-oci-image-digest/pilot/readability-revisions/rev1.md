---
layout: post
title: "Hugging Face 镜像仓库：只拉镜像能直接用，常发大镜像省上传"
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
description: "只拉镜像的人：现有 Docker 和 K8s 能直接用，但默认拉法不会更省流量，开了本地缓存也要本地已有块才可能少下。经常发大镜像的人：反复重建只传改过的那部分层，存储仍按解压后的大小算，发布越频繁越值得试。两种情况都写清了各自的下一步和什么时候先别迁。"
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
**只拉镜像的人：能直接用，想更省得先开缓存。**

现有 Docker、K8s 不用改，照常拉。默认拉法和现在一样是整层下载，流量不会更省；只有开了本地块缓存、而且本地已经存过一些块，才可能只补变化的那点。冷启动时开缓存反而更慢。如果你的部署或签名把镜像按指纹（digest）写死了，换之前先想好是重签，还是保住原来的指纹。

**经常发大镜像的人：反复重建才省上传，值得试。**

同一个大镜像隔几天发一版、大部分内容没变，就只有改了的那部分要重传；存好几个版本也能共用没变的层。存储还是按解压后的大小计费，所以发布越频繁、层复用越多，省得越明显。先数一下最近发了几版、每版改了多少，再决定要不要迁。

**先别迁的情况：** 只推一次、单版本的小镜像，没有旧层可复用，省不到多少上传。

**下一步：** 只拉镜像的人，先确认自己的 Docker 和缓存设置；经常发大镜像的人，先统计发布频率和层复用。

![封面示意图](cover.webp)

*封面示意图（依据 helper/src/oci.rs:178-195 与 helper/src/push.rs:329；示意流程，非实测）。*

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

先给一条阅读路径：只拉镜像的人看前两节，经常发大镜像的人看第三、四节，想知道「为什么」看第五节，要复跑实验直接跳附录。

文中的数字有三种来源：pytorch.org 和官方文档的公开数据、本机跑的小实验、按固定提交源码（完整哈希在附录）做的推断。需要写权限的推送和上传，本文没有跑；凡是对它的说法都标了「官方声明」或「从代码看」。

## 我只拉镜像：客户端不用改，但默认拉法不会更省

现有的 Docker、K8s 换到 Hugging Face 的镜像仓库（地址是 cr.hf.co）不用改配置，也不用装插件。官方文档说它是按行业标准（OCI）做的镜像仓库：Docker、Podman、containerd、Kubernetes、crane、skopeo、ORAS、Helm、cosign 都能原样用，多架构镜像和挂在镜像旁的签名、软件物料清单这类附属物（referrers）也支持<sup><a href="#ref-1">&#91;1&#93;</a></sup>。这份清单是官方说明，本文没有挨个客户端做兼容测试。仓库页面和登录还是走 huggingface.co，它和 cr.hf.co 是两件事，别把前者当成仓库地址<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

### 标准客户端可以直接用，官方清单里 Docker、K8s 都在

pytorch.org 的合作声明里有一句对拉取的人更要紧：`docker pull cr.hf.co/...` 也能用，只是更慢<sup><a href="#ref-2">&#91;2&#93;</a></sup>。原因是层没压缩，Docker 要下的数据更多，而且每层只走一条连接<sup><a href="#ref-2">&#91;2&#93;</a></sup>。

以前从 Hub 取 AI 产物，多半停在下载模型文件，比如 [stable-diffusion-webui 的使用和配置](/2023/08/29/stable-diffusion-webui/)；镜像是另一层东西，多了一次仓库分发和解包，路径不一样，下载量自然也不一样。

### 想少下载得开块缓存，而且本地已经存过块

默认拉法不会只下变化的那点：不管用 `docker pull` 还是官方客户端 hf containers（`hf` 命令的扩展），每个缺的层都是整层下载<sup><a href="#ref-3">&#91;3&#93;</a></sup>。官方在 PR #34 里专门更正过：README 早先说重建层只下变化部分，那只有设了块缓存（chunk cache）才成立，而它默认是关的<sup><a href="#ref-3">&#91;3&#93;</a></sup> <sup><a href="#ref-4">&#91;4&#93;</a></sup>。

开关叫 `HF_CONTAINER_CHUNK_CACHE_BYTES`，不设就是 0<sup><a href="#ref-5">&#91;5&#93;</a></sup>；PR #34 原文里的 `HF_IMAGE_CHUNK_CACHE_BYTES` 是旧名，只当引文看，别照旧名去设<sup><a href="#ref-3">&#91;3&#93;</a></sup>。

开了缓存也不等于马上省。得本地已经有一部分块，重建时才会只补变化的那点；本地是空的（冷启动）时，开缓存反而更慢。PR #18 的冷拉测试里，vllm 带 20 GB 缓存用了 133.8 / 135.0 秒，不带缓存是 91.2 / 90.0 秒；gradio 两组都在 10.3 秒上下<sup><a href="#ref-6">&#91;6&#93;</a></sup>。

数字长什么样，看你是哪种拉法。下面这组是 pytorch.org 2026-12-18 的公开数据，条件是那篇文章的作者用家里光纤下的笔记本连拉 nightly（每天构建的版本）镜像，只代表那篇的条件，不是本文的实测<sup><a href="#ref-2">&#91;2&#93;</a></sup>：

- **用 docker pull 从传统仓库拉**（按压缩层存，比如 Docker Hub、GHCR）：PyTorch 10.2 GB、vLLM 10.0 GB；本地盘分别占 114 GB 和 211 GB。
- **用 hf containers 默认拉**：PyTorch 10.0 GB、vLLM 13.4 GB；本地盘分别占 139 GB 和 305 GB。vLLM 反而比传统仓库多下了 3.4 GB，因为 Xet（Hugging Face 的存储后端）压得比 gzip 松，用的 LZ4 是更轻的压缩算法<sup><a href="#ref-2">&#91;2&#93;</a></sup>。
- **开了块缓存再拉**：PyTorch 7.8 GB（−24%）、vLLM 7.2 GB（−28%）；本地盘涨到 193 GB 和 405 GB。缓存还是实验性的，默认关闭<sup><a href="#ref-2">&#91;2&#93;</a></sup>。

所以只拉镜像的人只要知道：不改缓存设置，下载量不会比现在更省；要省，就得接受本地盘变大、冷启动变慢。

## 我只拉镜像：按指纹锁定的部署和签名，能重签就别保指纹

如果你的 K8s 部署、签名工具 cosign 的签名或者审计对账是按指纹（digest）锁死镜像的，换仓库前得先做这个决定：能重签就重签；只有重签不了，才用 `--preserve-digests` 保住原指纹。

指纹是这么来的：把镜像的描述文件（manifest，一个列着每层是谁、多大、什么类型的 JSON）按原始字节算一遍 SHA-256，得到的字符串就是指纹；按指纹部署，就是把镜像地址写成 `repo@sha256:...`，集群只认这一份字节<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-7">&#91;7&#93;</a></sup>。官方文档说，hf containers 为了做去重把层按没压缩保存，所以它推上去的指纹和 `docker push` 不一样<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

指纹一变，签名、挂在旁边的附属文件、构建证明（attestation）就全指空了<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

### 能重签就重签，指纹被 K8s 或审计锁死时才保

签名、附属文件、K8s 里写死的地址，都是按指纹指向镜像的；指纹一换，它们指向的字节就不存在了<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

先问能不能重做：cosign 签名、构建证明、附属文件如果能对着新镜像重新生成，或者 K8s 并没有写死指纹，就重签，照样走默认路径，去重收益也留着<sup><a href="#ref-1">&#91;1&#93;</a></sup>。重签不了的情况不多，但每种都很硬：K8s 按指纹固定部署、外部审计或对账绑着旧指纹、跨仓库复制要求沿用源指纹。这时候用 `hf containers push --preserve-digests`，或者 `hf containers copy --preserve-digests`，按存进去的字节原样上传，指纹和 `docker push` 一致<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-8">&#91;8&#93;</a></sup>。

按自己的情况对一下：

- **签名或附属文件能重做**：重签就行，不加 `--preserve-digests`，去重收益留着。
- **K8s 锁死指纹、审计绑着旧指纹**：加 `--preserve-digests` 保指纹，接受下一段说的代价。
- **只按标签（tag）拉、没人引用指纹**：走默认路径，不用管指纹这回事。

### 保指纹的代价是放弃压缩层去重，还要留标签、集齐多平台

`--preserve-digests` 的代价，官方文档和命令行帮助都写了：压缩层不再去重，改过的层整层上传，拉的时候还要解压<sup><a href="#ref-4">&#91;4&#93;</a></sup>。帮助原文是「digests match `docker push`, compressed layers don't dedupe」<sup><a href="#ref-8">&#91;8&#93;</a></sup>。

上传量会回到 `docker push` 的量级。这是官方的公开说法，没有公开的实测数字；pytorch.org 那几组数据不能挪到这里用<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

还有两个容易漏的边界。一个是 GC（清理没有被标签指向的镜像）：它会把没有标签指着的镜像和层删掉，这跟加不加 `--preserve-digests` 无关；想一直按指纹拉，就得给镜像留一个标签<sup><a href="#ref-1">&#91;1&#93;</a></sup>。另一个是多平台镜像要保指纹，本地得先集齐所有平台的 manifest，缺一个就报 `missing locally`，官方单测也钉住了这条语义<sup><a href="#ref-9">&#91;9&#93;</a></sup>。

如果你在 K8s 里用声明式方式管部署，可以参考[用 K8s 声明式部署的踩坑复盘](/2026/07/05/homelab-gitops-journey/)。

## 我经常发大镜像：反复重建才省上传，存储按解压后大小算

如果同一个大镜像隔几天就重建、重发一次，hf containers 能省两块：只上传没变的那部分层，多个版本之间还能共用没变的块<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-10">&#91;10&#93;</a></sup>。代价是存储按解压后的大小计费，只发一次的小镜像省不出多少。

### 去重只在没压缩的层上生效，官方 2 GB 的例子是上传 100 MB、存储仍记 2 GB

省上传靠的是 Xet：它把没压缩的层按内容切成小块（chunk），切点看内容定，大约 64 KB 一块，所以同样的字节切出来的块也一样；重复的块直接跳过，新块攒到 64 MB 再一起上传<sup><a href="#ref-11">&#91;11&#93;</a></sup> <sup><a href="#ref-10">&#91;10&#93;</a></sup>。

为什么非得是没压缩的层：gzip 压出来的字节流顺序被搅乱了，两个几乎一样的层压完看着完全不同，去重就做不了<sup><a href="#ref-2">&#91;2&#93;</a></sup>。

官方文档里的 2 GB 是假设的例子：重建一个 2 GB 的层、改了 100 MB 依赖，能复用其余 1.9 GB 的话，上传大约 100 MB；可这一层仍然按 2 GB 的没压缩大小算进组织存储<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-4">&#91;4&#93;</a></sup>。计费按推送时的大小算一次：`docker push` 按压缩后的字节，hf containers 按没压缩的字节<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

### pytorch.org 的公开对比只适用默认路径，值不值得迁看发布节奏

这组是 pytorch.org 2026-12-18 的公开数据，对比的是把同样的镜像交给传统仓库（gzip 层）。条件只覆盖 hf containers 默认路径、没开块缓存；`--preserve-digests` 那条路径没有公开实测，不能套用<sup><a href="#ref-2">&#91;2&#93;</a></sup>。

- 每个 nightly 上传：PyTorch 14.2 GB → 5.3 GB（−62%）；vLLM 9.8 GB → 6.2 GB（−36%）。
- 六个 nightly 累计存储：PyTorch 85.0 GB → 33.2 GB（−61%）；vLLM 58.9 GB → 37.9 GB（−36%）。

按你的发布节奏分三种情况：

- **频繁重建、多个版本共享大量没变的层**：这是 Xet 最占便宜的场合，值得先拿默认路径试<sup><a href="#ref-2">&#91;2&#93;</a></sup>。
- **只推一次、单版本的小镜像**：上传端没有旧块可跳过，存储却按没压缩的大小算，为了尝鲜迁过去收益很薄<sup><a href="#ref-1">&#91;1&#93;</a></sup>。
- **因为签名或固定部署必须加 `--preserve-digests`**：压缩层不去重、改过的层整层传，上传收益基本回到 `docker push` 的量级，等于把 Xet 的好处放掉<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-8">&#91;8&#93;</a></sup>。

还有一件容易搞混的事：这次上线不是 PyTorch 和 vLLM 的联合发布。公共上线是 Hugging Face 2026-12-04 的 changelog<sup><a href="#ref-12">&#91;12&#93;</a></sup>；pytorch.org 那篇是三方署名的合作声明，里面写当时镜像是从 Docker Hub 和 GitHub Container Registry 复制过去的，CI 直推还在加步骤<sup><a href="#ref-2">&#91;2&#93;</a></sup>。规划迁移按现状算，别以为官方示例镜像已经是 CI 直推。

## 我经常发大镜像：迁移要一次配齐客户端、仓库和签名

要把 CI 和签名流程迁到 cr.hf.co，多出来的活分三块：客户端前提、仓库边界、签名和直推。哪块没配齐，push 会直接失败<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-13">&#91;13&#93;</a></sup>。

### 官方客户端依赖 Docker 的新镜像存储，仓库、层大小、描述文件都有上限

hf containers 是 `hf` 命令的扩展，负责 build、push、pull、copy 镜像；代码是 Apache-2.0 开源，Python 命令行在下面驱动 Docker 和一个 Rust 写的底层程序<sup><a href="#ref-13">&#91;13&#93;</a></sup>。

它对 Docker 有要求：得用 containerd image store，也就是 Docker 新的镜像存储方式，Docker 29 新装默认就是它；老的 graphdriver（旧的存储驱动）和 Windows 不支持<sup><a href="#ref-13">&#91;13&#93;</a></sup>。

仓库这边也有硬前提：先建好仓库再推，推到不存在的仓库会报 `NAME_UNKNOWN`；仓库名要小写；单层最大 100 GB，描述文件（manifest）最大 4 MiB；拉取会算进 Hub 的配额，登录之后按账号算，不按 IP 算<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

多平台镜像如果要加 `--preserve-digests`，本地得先集齐所有平台的 manifest，缺一个就报 `missing locally`<sup><a href="#ref-9">&#91;9&#93;</a></sup>；想按指纹拉，就得留标签对抗 GC，加不加 `--preserve-digests` 都一样<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

本地开发环境（包括在 Docker 容器里干活的那种），可以参考[容器内的开发环境配置](/2026/02/08/dotfiles/)；不过直推 cr.hf.co 要用的凭据和仓库，还得自己加进流程。

### 签名和 CI 直推都要多走一步，pytorch.org 当时也还在复制镜像

签名和验证工具本身能原样用到 cr.hf.co，多出来的步骤在指纹决策和 CI 直推<sup><a href="#ref-1">&#91;1&#93;</a></sup>。对已有签名流程来说，真正变的是指纹：默认 push 会换指纹，先按上一节决定重签还是保指纹<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

CI 直推也不是现成的：pytorch.org 2026-12-18 说当时镜像是 copied from Docker Hub and GitHub Container Registry，CI 直推还在 adding steps<sup><a href="#ref-2">&#91;2&#93;</a></sup>。

CI 用 GitHub Actions 的话，可以参考[用 Docker sandbox 隔离 Agent 工作流](/2026/06/27/gh-aw-overview/)安排构建隔离；直推 cr.hf.co 的凭据、仓库创建和 containerd image store 检查，都得自己加进流水线。

一个顺手的迁移顺序：先按附录在本地复跑构建基线，再对公开仓库做匿名只读核对，最后在内部仓库带标签做一次最小验证；验证过了，再决定默认路径还是给少数镜像开 `--preserve-digests`。

## 为什么省了上传不一定更快：指纹算整份字节，拉取默认整层下载

前面两类人的收益和代价，都落在同一个机制上：去重发生在没压缩的层字节上，所以默认 push 会把层写成没压缩的样子，顺手改掉描述文件里的字段，指纹跟着换掉；拉取那头默认整层下载，所以省下的上传不会自动变成更快的下载<sup><a href="#ref-14">&#91;14&#93;</a></sup> <sup><a href="#ref-1">&#91;1&#93;</a></sup>。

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

### 去重要求层没压缩，所以默认 push 会改写描述文件、换掉指纹

层有两种指纹，OCI 规范专门提醒别混：描述文件里写的那种，是仓库里存的那个文件字节的 SHA-256；另一种叫 diff_id，是这层解压之后字节的 SHA-256。层压过的时候两个值不同，没压的时候两个值一样<sup><a href="#ref-15">&#91;15&#93;</a></sup>。

hf containers 默认 push 时，先把层按没压缩的 tar 存，再交给 Xet 按块去重；同时客户端改写描述文件：层描述里的指纹换成 diff_id，大小换成没压缩的大小，类型统一成 OCI 的<sup><a href="#ref-14">&#91;14&#93;</a></sup> <sup><a href="#ref-1">&#91;1&#93;</a></sup>。

要紧的是这一句：指纹按整份字节算，不按块数算。改了多少块，只影响上传和存储的字节数；内容一变，整层的字节就变，描述文件的字节跟着变，指纹就换了一个，并不按改动的比例缩放<sup><a href="#ref-7">&#91;7&#93;</a></sup>。多平台时，各平台的子镜像指纹变了，最外层清单（index）的指纹也跟着变。

这套说法是从固定提交的客户端代码和 OCI 规范推出来的，没有官方原话，也没有跑真实的写操作<sup><a href="#ref-14">&#91;14&#93;</a></sup> <sup><a href="#ref-9">&#91;9&#93;</a></sup> <sup><a href="#ref-15">&#91;15&#93;</a></sup>。旁证有两条：本地复跑只改描述文件的写法，指纹就从 `sha256:f37e980a…` 变成 `sha256:80387010…`，层内容的指纹没变；匿名只读抓取 vllm/vllm 的镜像，40/40 层（另一个版本 37/37 层）都是没压缩的 tar，且层指纹等于 diff_id。完整的字段改写和源码行号在附录。

### 指纹只在被人当身份引用时才成为问题

指纹变了，镜像本身照样能跑，只按标签拉的人根本感觉不到<sup><a href="#ref-1">&#91;1&#93;</a></sup>。它变成问题，都是因为有人拿指纹当身份：K8s 按指纹固定部署、cosign 签名和附属文件指着旧指纹、跨仓库复制要沿用源指纹、审计对账绑着旧指纹<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

碰到这些才走「能重签就重签，重签不了才 `--preserve-digests`」；其余场景放心走默认路径，拿上传和存储的好处，记得留个标签对抗 GC<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-9">&#91;9&#93;</a></sup>。

想补 OCI 规范和 runc 的背景，可以看[OCI 运行时规范与 runc 的位置](/2017/05/11/analysis-1/)。

### 传得少不等于下得快，拉取还受缓存和客户端影响

拉取端的数字和开关在第一节，这里只说为什么两件事不能互相替代。上传省的是没变的块；下载受缓存命中、压缩率和客户端连接方式影响<sup><a href="#ref-2">&#91;2&#93;</a></sup>。

没开块缓存时每个缺的层都整层下，开了也只有本地存过块才可能少下，冷启动反而更慢<sup><a href="#ref-3">&#91;3&#93;</a></sup> <sup><a href="#ref-6">&#91;6&#93;</a></sup>。客户端差别也不小：用 `docker pull` 拉，层没压缩、每层一条连接，pytorch.org 说这样更慢；用官方客户端默认拉，vLLM 甚至比传统仓库多下一些，因为 Xet 的 LZ4 压得比 gzip 松<sup><a href="#ref-2">&#91;2&#93;</a></sup>。所以「上传少传了多少块」推不出「拉取快了多少」。

## 行动清单：先看有没有人引用指纹，再决定默认、重签还是迁移

按自己的情况挑着做，不用每一条都走一遍。

**只拉镜像的人**

1. 先列一下哪些地方按指纹引用镜像：cosign 签名、附属文件、K8s 固定部署、跨仓库复制、审计对账。一个都没有，直接走默认路径。
2. 有引用，先问能不能重做：能重签、能重新挂附属文件、能重新生成构建证明，就重签，不加 `--preserve-digests`。
3. 只有 K8s 固定指纹、审计绑旧指纹这类重签无效的情况，才加 `--preserve-digests`；同时接受整层上传、拉取要解压、上传量回到 `docker push` 量级；还要留标签对抗 GC，多平台先集齐 manifest。
4. 只按标签拉的话，默认就是整层下载；想只补变化块再开 `HF_CONTAINER_CHUNK_CACHE_BYTES`。它是实验性开关，冷启动可能更慢、本地盘更占。

**经常发大镜像的人**

1. 先统计反复发布的大镜像（nightly、频繁重建、多版本共享层）的上传和存储量。只有多版本重复发布才谈得上 Xet 的去重收益，单次小镜像别只为 Xet 迁。
2. 确认 Docker 用的是 containerd image store，先建一个小写仓库名，检查层 ≤100 GB、manifest ≤4 MiB；拉取计入 Hub 配额。
3. 签名和 CI 按「能重签就重签，重签不了才保指纹」选路径。CI 直推是新增步骤，pytorch.org 当时还在从 Docker Hub 和 GHCR 复制；多平台保指纹缺 manifest 会报 `missing locally`。
4. 先按附录在本地对齐构建基线，再对公开仓库做匿名只读核对，最后在内部仓库带标签做最小验证。别把 `--preserve-digests` 当默认开关。

**两边都适用**：没开块缓存时「传得少」不等于「下载一定更快」；`--preserve-digests` 也挡不住 GC。

## 常见问题：三个容易搞混的前提

**cr.hf.co 是 PyTorch 和 vLLM 一起运营的仓库吗？**

不是。公共上线是 Hugging Face 2026-12-04 的 changelog<sup><a href="#ref-12">&#91;12&#93;</a></sup>；pytorch.org 2026-12-18 那篇是 PyTorch、vLLM、Hugging Face 三方署名的合作声明，里面说当时镜像是从 Docker Hub 和 GitHub Container Registry 复制的，CI 直推还在加步骤<sup><a href="#ref-2">&#91;2&#93;</a></sup>。HF 文档把 hf containers 列为推荐客户端，vllm/vllm 是示例容器仓库页<sup><a href="#ref-1">&#91;1&#93;</a></sup> <sup><a href="#ref-16">&#91;16&#93;</a></sup>。

**指纹是按变了多少块算的吗？**

不是。描述文件（manifest）的指纹是这份 JSON 原始字节的 SHA-256，层的指纹是仓库里那个文件字节的 SHA-256；块只是 Xet 传输和存储的单位，只影响上传和存储的字节数<sup><a href="#ref-15">&#91;15&#93;</a></sup> <sup><a href="#ref-7">&#91;7&#93;</a></sup> <sup><a href="#ref-11">&#91;11&#93;</a></sup>。

**用 hf containers 拉镜像一定更快、更省流量吗？**

不一定。块缓存默认关闭（`HF_CONTAINER_CHUNK_CACHE_BYTES=0`），关着时每个缺的层都整层下；pytorch.org 的公开数据里，不带缓存的 vLLM 下了 13.4 GB，比传统仓库的 10.0 GB 还多；带 20 GB 缓存的冷 pull 又比不带缓存更慢<sup><a href="#ref-5">&#91;5&#93;</a></sup> <sup><a href="#ref-3">&#91;3&#93;</a></sup> <sup><a href="#ref-2">&#91;2&#93;</a></sup> <sup><a href="#ref-6">&#91;6&#93;</a></sup>。

## 附录：每个数字都能复跑或对到固定提交的源码

附录里的每个数字都能用下面的命令或固定提交行号复核。这些是后置材料；附录里的宽表在手机上可以左右滑动查看，正文不依赖它们。需要 HF 写权限的推送、上传这类写操作只能按 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441` 读码推演，不能算实测。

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

这段先向 `huggingface.co` 的 token 端点要一个只带 pull 权限的匿名 token。再拿它去数据面 `cr.hf.co` 读 index、amd64 manifest 和 config。全程不登录、不写入、不下载任何 layer 正文。`grep docker-content-digest` 和 `sha256sum index.json` 应当一致。这是顶层 index digest 等于响应体字节 sha256 的校验。若 tag 被重指向或返回 404，就改用记录在案的 index digest `sha256:c7fd8911…` 或 amd64 manifest `sha256:d88581b6…` 直接抓。判据仍是层数 N/N 与 mediaType 全等。复跑记录：index digest `sha256:c7fd8911…`（667 B），amd64 manifest `sha256:d88581b6…`（6329 B），config `sha256:ed4090fb…`（46292 B，下载字节 sha256 与它一致）。`v0.34.0-x86_64-zstd` 40/40 层都是 `application/vnd.oci.image.layer.v1.tar` 且 digest 等于 diff_id；`v0.29.0` 为 37/37。`x-xet-hash` 响应头是整个文件在 Xet 里的哈希，不是 OCI digest。<sup><a href="#ref-7">&#91;7&#93;</a></sup>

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
- `x-xet-hash` 是 cr.hf.co 对 blob 的响应头，表示整个文件在 Xet 里的哈希，不是 OCI digest。<sup><a href="#ref-7">&#91;7&#93;</a></sup>
- hf-containers 仓库访问时是 0 个 open issue，没有公开踩坑 issue 可引；这只能说明没有公开记录，不等于没有问题。<sup><a href="#ref-13">&#91;13&#93;</a></sup>
- 匿名只读证明的是线上存储形态（层为未压缩 tar、descriptor digest 等于 diff_id）。它不能推出下载速度或服务端去重收益。tag 被重指向或删除时改用记录在案的 index digest `sha256:c7fd8911…` 或 amd64 manifest `sha256:d88581b6…` 抓取。判据仍是层数 N/N 与 mediaType 全等。<sup><a href="#ref-1">&#91;1&#93;</a></sup>
- 文件名与行号固定在 `huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`。官方文档若改口（preserve 语义、chunk cache 默认值、GC 行为），需要重跑实验再改结论。<sup><a href="#ref-13">&#91;13&#93;</a></sup>

## 参考资料

- <a id="ref-1"></a>&#91;1&#93; Hugging Face Containers 官方文档（digest 与 --preserve-digests、GC、计费、限额）: https://huggingface.co/docs/hub/containers
- <a id="ref-2"></a>&#91;2&#93; PyTorch / vLLM / Hugging Face 合作声明（pytorch.org，2026-12-18）: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
- <a id="ref-3"></a>&#91;3&#93; hf-containers PR #34：pull 默认整层下载的官方更正（2026-12-01 合入）: https://github.com/huggingface/hf-containers/pull/34
- <a id="ref-4"></a>&#91;4&#93; 固定提交 README.md（2 GB/100 MB 示例、chunk cache 默认关闭）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
- <a id="ref-5"></a>&#91;5&#93; 固定提交 helper/src/xet.rs（HF_CONTAINER_CHUNK_CACHE_BYTES 默认 0）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
- <a id="ref-6"></a>&#91;6&#93; hf-containers PR #18：chunk cache 默认关闭与冷 pull 实测: https://github.com/huggingface/hf-containers/pull/18
- <a id="ref-7"></a>&#91;7&#93; 固定提交 helper/src/registry.rs（manifest digest = sha256(bytes)、x-xet-hash）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
- <a id="ref-8"></a>&#91;8&#93; 固定提交 src/hf_container/cli.py（--preserve-digests 帮助文案）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
- <a id="ref-9"></a>&#91;9&#93; 固定提交 helper/src/push.rs（分叉、preserve、layer 探针、单测）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
- <a id="ref-10"></a>&#91;10&#93; Hugging Face Xet 概览: https://huggingface.co/docs/hub/xet/index
- <a id="ref-11"></a>&#91;11&#93; Hugging Face Xet 去重文档（CDC 约 64 KB、64 MB block）: https://huggingface.co/docs/hub/xet/deduplication
- <a id="ref-12"></a>&#91;12&#93; Hugging Face Changelog：Enable Container Repos（2026-12-04）: https://huggingface.co/changelog/enable-container-repos
- <a id="ref-13"></a>&#91;13&#93; huggingface/hf-containers 仓库（Apache-2.0）: https://github.com/huggingface/hf-containers
- <a id="ref-14"></a>&#91;14&#93; 固定提交 helper/src/oci.rs（to_tar、sha256）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
- <a id="ref-15"></a>&#91;15&#93; OCI image-spec config.md（DiffID 与 layer digest 的区别）: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
- <a id="ref-16"></a>&#91;16&#93; vllm/vllm Container Repo 示例页（页面字段 56.5%）: https://huggingface.co/containers/vllm/vllm

[1]: https://huggingface.co/docs/hub/containers
[2]: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
[3]: https://github.com/huggingface/hf-containers/pull/34
[4]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
[5]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
[6]: https://github.com/huggingface/hf-containers/pull/18
[7]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
[8]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
[9]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
[10]: https://huggingface.co/docs/hub/xet/index
[11]: https://huggingface.co/docs/hub/xet/deduplication
[12]: https://huggingface.co/changelog/enable-container-repos
[13]: https://github.com/huggingface/hf-containers
[14]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
[15]: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
[16]: https://huggingface.co/containers/vllm/vllm
