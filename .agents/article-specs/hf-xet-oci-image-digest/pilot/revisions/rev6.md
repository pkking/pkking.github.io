---
layout: post
title: "只改了一小块 chunk，digest 为何全变？——Xet OCI 镜像 digest 机制与保留判据"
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
description: "从 cr.hf.co 的 Xet 分块去重讲起：为什么只改一小块 chunk 也会换掉镜像 digest，hf containers 默认改了 manifest 的哪些字段，以及什么时候才值得用 --preserve-digests 保住 digest、要付出什么代价。"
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

![封面示意图：只改一小块 chunk，manifest 被改写后整张 digest 印章变色；示意，依据 oci.rs 的 to_tar 与 push.rs 分叉，非实测](cover.webp)

<style>
.post-body .code-container { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.post-body .mermaid svg { max-width: 100%; height: auto; }
.post-body sup { font-size: 0.72em; line-height: 0; vertical-align: super; }
.post-body sup a { text-decoration: none; color: inherit; }
.post-body sup a:hover { text-decoration: underline; }
@media (max-width: 768px) {
  .post-body table { display: block; width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; white-space: nowrap; }
}
</style>

把镜像迁到 Hugging Face 的 cr.hf.co 之前，多数人先注意到的是 hf containers 的卖点：同一个镜像改一个依赖文件，上传时只传变化的那一小块，不用把整层重新推一遍<sup><a href="#ref-1">&#91;1&#93;</a></sup>。听起来确实省事，但真正 push 完，往往会遇到另一幕：流水线里的 cosign 验签开始报 digest 不匹配，Kubernetes 里按 digest 固定写死的 image 拉不下来，跨 registry 复制后的 digest 也和源仓库对不上。

你明明只改了一小块，为什么整张“身份证”都换了？

先把结论放在前面：镜像 digest 是 manifest（描述镜像的那份 JSON）原始字节的 SHA-256，chunk 不在这个计算公式里<sup><a href="#ref-2">&#91;2&#93;</a></sup><sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-4">&#91;4&#93;</a></sup>。hf containers 为了让 Xet 能按 chunk 去重，默认会把镜像层改成未压缩的 tar，并顺手改写 manifest 里的几个字段——layer descriptor 的 digest 换成 config 里的 diff_id、size 换成未压缩大小、mediaType 统一成 OCI<sup><a href="#ref-3">&#91;3&#93;</a></sup>。manifest 的字节变了，digest 自然整份换掉。chunk 改了多少只决定上传和存储省多少，不决定 digest 变不变；内容改动是通过“整层字节变 → manifest 字节变 → digest 变”这条间接链条影响 digest 的，不会按改动比例缩放。

所以要不要加 `--preserve-digests`，判断标准其实只有一条：digest 有没有被外部系统当作镜像身份来引用，以及这些引用能不能对现有镜像重新签一遍。能重签就重签，不能重签才保 digest；代价是放弃压缩层的 chunk 去重、改动层整层上传、pull 端要解压<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-5">&#91;5&#93;</a></sup>。下面把这条判断从头拆开讲清楚。

文中会把证据分成几类来说：官方文档与固定提交源码、匿名只读探测、本地复跑，以及明确标注的模拟。涉及写路径（push、manifest PUT、`--preserve-digests` 的服务端行为）的部分没有 HF 写权限，只能按固定提交 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441` 的代码推演，哪些是实际跑过的、哪些是从代码读出来的，文中会分开写。

## 只改了一小块 chunk，digest 为什么还是全变？先看清 digest 到底对什么敏感

先说清楚 digest 到底在算什么东西。一个 OCI 镜像可以理解成几层叠加的文件系统：每一层是一个 tar 包，config 里记录每层解压后的哈希（diff_id），manifest 则是一份 JSON，列出每层在 registry 里实际存储的 blob 的 digest、大小和 mediaType，以及 config 的 digest<sup><a href="#ref-2">&#91;2&#93;</a></sup>。你平时在 `docker pull` 或镜像页看到的 digest，通常是 manifest 这份 JSON 原始字节的 SHA-256；客户端打印它，Kubernetes 按它固定镜像，registry 返回的 `docker-content-digest` 也是它<sup><a href="#ref-4">&#91;4&#93;</a></sup>。

这个计算不做字段排序或规范化。同样的 JSON 换一下字段顺序，语义一样，字节不同，digest 就不同。hf containers 里的 `sha256()` 就是裸 SHA-256，`is_digest()` 只认 `sha256:` 加 64 位小写十六进制；manifest 读回和写入都用 `sha256(bytes)`<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-4">&#91;4&#93;</a></sup>。本地也验证过：同一份 JSON 字段重排后语义相等、digest 不同。

层这里容易混两个哈希。layer descriptor digest 是 registry 里真正存的那个 blob 文件的哈希，diff_id 是把这层解压后得到的未压缩 tar 的哈希；层被压缩存储时两者不同，未压缩存储时两者相同。OCI 规范专门提醒过不要把这俩混为一谈<sup><a href="#ref-2">&#91;2&#93;</a></sup>。多平台镜像还会多一层 index：一份清单列出各平台 manifest 的 digest，index 自己也有 digest<sup><a href="#ref-2">&#91;2&#93;</a></sup>。

| 名字 | 对什么字节算 SHA-256 | 什么时候会变 |
|---|---|---|
| layer descriptor digest | registry 里实际存的层 blob | 压缩/未压缩表示变化，或层内容变化 |
| diff_id | 层解压后的未压缩 tar 字节 | 只有层内容变化 |
| manifest digest | manifest JSON 原始字节 | manifest 里任何字段或字节变化，比如 mediaType、digest、size |

*表 1｜三个 digest 概念对照（整理示意表，非实测；依据 OCI image-spec config.md 与 registry.rs:315-328）。*

另一条线是搬运和存储。Xet 使用 CDC（内容定义分块），大约每 64 KB 按内容切块，相同字节在不同文件里会切出同样的块，重复的 chunk 会被跳过，不再重传，新 chunk 聚成 64 MB 的 block 上传<sup><a href="#ref-6">&#91;6&#93;</a></sup><sup><a href="#ref-7">&#91;7&#93;</a></sup>。这套机制作用在层文件怎么存、怎么传，跟 manifest 里写什么 digest 是两件事。cr.hf.co 是 Hugging Face 的 OCI registry 数据面，huggingface.co 是控制面（仓库页、token 端点）；hf containers 是 hf CLI 的扩展客户端，负责 build、push、pull、copy<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-8">&#91;8&#93;</a></sup>。

```mermaid
flowchart TB
    subgraph Classic["路径 A：docker push"]
        A1["manifest 原样提交"] --> A2["digest 不变"]
    end
    subgraph Hf["路径 B：hf containers 默认"]
        B1["to_tar 改写 manifest<br/>digest→diff_id，size→tar"] --> B2["digest 变"]
        B1 --> B3["解压上传<br/>Xet 按 chunk 去重"]
        B3 --> B4["只影响上传与存储"]
    end
    A2 ~~~ B1
```

*图 1｜全景示意图：两条推送路径与两个落点。依据 helper/src/oci.rs:178-195 与 helper/src/push.rs:329、538-544、639-668 绘制；示意流程，不是实测流程。*

看这张图抓住两个落点就够了：路径 A 把 manifest 原样提交；路径 B 在 to_tar 这一步改写了 manifest 字段，所以 digest 变了；chunk 去重发生在路径 B 的上传环节，只影响上传量和存储量。两件事在同一次 push 里同时发生，但因果上互不相干。

这些不只是纸上推演。这次在 Docker 29.10.2 / buildx 0.39.1 上构建了一个 `FROM scratch` 的约 300 KB 小镜像，导出 OCI layout 后得到四个互不相同的哈希：layer blob digest `sha256:0c5d8972…`（gzip blob 493 B）、diff_id `sha256:1b949938…`、manifest digest `sha256:f37e980a…`、config digest `sha256:1ff4760f…`。把层 gunzip 后是 310784 B（比原始 big.bin 的 307200 B 多出 tar 头和填充），它的 sha256 正好等于 diff_id；同样内容再构建一次，四个 digest 完全一致。这是本次本地实测的结果，hash 会随环境略有不同，但四个对象的区分不会变。

如果你对 OCI 规范的来龙去脉感兴趣，可以先看[OCI 运行时规范与 runc 的位置](/2017/05/11/analysis-1/)。

## hf containers 默认到底改了 manifest 的哪几个字段？（附 cr.hf.co 线上只读证据）

再看客户端到底改了哪几个字段。hf-containers 固定在提交 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`，核心改写发生在 `helper/src/oci.rs:178-195` 的 `Manifest::to_tar()`：

```rust
// huggingface/hf-containers @ d84c46eb55d7c9fabc7f35201f6fd7ef07d39441
// helper/src/oci.rs:178-195
impl Manifest {
    /// Sets the layers to their tar (digest = diff_id, the given sizes), with OCI media types.
    pub fn to_tar(&mut self, diffs: &[String], sizes: Vec<u64>) {
        for ((l, diff), size) in self.layers.iter_mut().zip(diffs).zip(sizes) {
            if is_layer(&l.media_type) {
                l.media_type = OCI_LAYER_TAR.into();   // application/vnd.oci.image.layer.v1.tar
                l.digest = diff.clone();               // 层 descriptor 的 digest 换成 config 的 diff_id
            }
            l.size = size;                             // 未压缩 tar 的字节数
            if let Some(a) = l.annotations.as_mut() {
                a.retain(|k, _| !k.starts_with("containerd.io/"));
            }
        }
        if self.config.media_type == DOCKER_CONFIG {
            self.config.media_type = OCI_CONFIG.into();
        }
        self.media_type = Some(OCI_MANIFEST.into());
    }
}
```

这段代码决定默认 push 交出去的 manifest 长什么样。它把每个层的 mediaType 改成未压缩 tar，把 layer descriptor 的 digest 直接换成 diff_id，size 换成未压缩 tar 的字节数，顺手删掉 `containerd.io/*` 注解，并把 docker 类型统一成 OCI。最终写出去的 JSON 字节序列和源镜像不一样了，所以 manifest digest 也跟着变。

同一提交的 `push.rs:329` 是唯一分叉，`push.rs:423-430` 是唯一保住原字节的例外：

```rust
// helper/src/push.rs:329
let planned = if opts.preserve_digests { ctx.preserve().await } else { ctx.convert().await };

// helper/src/push.rs:423-430
fn unchanged(original: &Bytes, converted: Vec<u8>) -> Bytes {
    let parse = |b: &[u8]| serde_json::from_slice::<serde_json::Value>(b).ok();
    match (parse(original), parse(&converted)) {
        (Some(a), Some(b)) if a == b => original.clone(),
        _ => converted.into(),
    }
}
```

不传 `--preserve-digests` 就走 `convert()`，也就是上面的 to_tar 改写；传了就走 `preserve()`，逐字节原样上传。`unchanged()` 只在转换前后 JSON 语义完全相等、等于什么都没改时才复用原始字节，比如源本身已经是未压缩 OCI tar 且没有字段需要改，digest 才能天然一致。上传前的去重探针则发生在 `push.rs:639-668` 的 `layer()` 里：拿 diff_id 去问 registry 有没有这个 blob，命中就标成 exists、直接跳过读取本地层，省的是上传字节；它不会重新计算 manifest，也不改 manifest 字段。

改动的传导链是这样：层被改写 → manifest 字节变 → manifest digest 变 → 多平台 index 的 `manifests[].digest` 变 → attestation 的 `vnd.docker.reference.digest` 也被改写<sup><a href="#ref-9">&#91;9&#93;</a></sup>。单层改写会让 manifest digest 变，这一点本地 E3 直接验证过：拿 v1 的 gzip manifest 按 to_tar 规则只改表示层，manifest digest 从 `f37e980a…` 变成 `80387010…`，diff_ids 没变，未压缩 tar 仍是 310784 B。内容一个字节没动，只是描述方式变了，digest 就换了。

线上也能看到侧证。2026-12-21 用匿名 pull token 读取 cr.hf.co 上 vllm/vllm 的 `v0.34.0-x86_64-zstd`，全程没登录、没注册、没写入、也没下载任何 layer 正文。顶层 index digest 是 `sha256:c7fd8911…`（667 B），amd64 manifest 是 `sha256:d88581b6…`（6329 B），config 是 `sha256:ed4090fb…`（46292 B）；40 个 layer 全是 `application/vnd.oci.image.layer.v1.tar`，40/40 层的 descriptor digest 等于 diff_id。`v0.29.0` 是 37/37<sup><a href="#ref-10">&#91;10&#93;</a></sup>。这和 to_tar 的改写结果一致，说明线上确实按未压缩 tar 存。

顺带说一句，`registry.rs:350-362` 会读一个 `x-xet-hash` 响应头，那是整个文件在 Xet 里的哈希，不是 OCI digest；Xet 自己的分块参数（约 64 KB chunk、重复 chunk 跳过、新 chunk 聚成 64 MB block）也不会写进 manifest，所以进不了 digest 的计算<sup><a href="#ref-4">&#91;4&#93;</a></sup><sup><a href="#ref-6">&#91;6&#93;</a></sup><sup><a href="#ref-7">&#91;7&#93;</a></sup>。

## 上传省了，pull 也省吗？——四个误区与几条不能越过的数据边界

上传省了，pull 就一定省吗？不一定。先把三条推送路径摆在一起看：

| 维度 | docker push / 经典 OCI 客户端 | hf containers push（默认） | hf containers push --preserve-digests |
|---|---|---|---|
| 层字节 | gzip 或 zstd 压缩层 | 未压缩 tar | 与源一致，压缩层仍压缩 |
| layer descriptor digest | 压缩 blob 的 sha256，与 diff_id 不同 | config 的 diff_id | 源 digest |
| manifest mediaType | docker v2 或 OCI，原样 | 统一改写为 OCI | 原样 |
| 上传节省 | 无 chunk 级 | 有，Xet 按 chunk | 无，压缩层不按 chunk 去重 |
| 存储计费大小 | 压缩后字节 | 未压缩字节，更大 | 与源一致 |
| pull 行为 | 整层下载后解压 | 默认整层下载，开 chunk cache 才补变化块 | 与 docker push 一样要解压 |

*表 2｜三条推送路径对照（整理示意表，非实测；依据官方文档 Pushing and Pulling / Pricing 小节<sup><a href="#ref-1">&#91;1&#93;</a></sup>、cli.py:245-249、oci.rs:178-195）。*

官方文档举过一个假设性例子（原文是 `say you rebuild` 的举例，不是实测）：重建一个 2 GB 的层、其中改了 100 MB 依赖，hf containers 能复用另外 1.9 GB 的 chunk，上传约 100 MB；但这一层仍按 2 GB 的未压缩大小计入组织存储，计费按推送时大小算一次<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-11">&#91;11&#93;</a></sup>。

上传省下来的量在 pytorch.org 2026-12-18 的博客里有四组实测，不过它只适用于 hf containers 默认路径——未压缩 tar、未开 chunk cache——对比经典 registry：push 侧 PyTorch 5.3 GB 对 14.2 GB（−62%），vLLM 6.2 GB 对 9.8 GB（−36%）；六个 nightly 的存储 PyTorch 33.2 对 85.0 GB，vLLM 37.9 对 58.9 GB；下载 PyTorch 10.0 对 10.2 GB，vLLM 经典 10.0 GB、默认 13.4 GB、开 chunk cache 7.2 GB（PyTorch 开 cache 是 7.8 GB）；本地盘 PyTorch 114/139/193 GB，vLLM 211/305/405 GB。`--preserve-digests` 路径没有公开实测，这些数字不能挪到 preserve 场景<sup><a href="#ref-12">&#91;12&#93;</a></sup>。

这里要拆掉几个很常见的误会。第一个是“pull 只下变化的 chunk”：这不对。chunk cache 默认关闭（`HF_CONTAINER_CHUNK_CACHE_BYTES=0`）<sup><a href="#ref-13">&#91;13&#93;</a></sup><sup><a href="#ref-11">&#91;11&#93;</a></sup>，PR #34 已经更正过，只有显式设置 cache 才只下变化块，默认是整层下载；注意 PR #34 原文用的是旧名 `HF_IMAGE_CHUNK_CACHE_BYTES`，固定提交里已经改成 `HF_CONTAINER_CHUNK_CACHE_BYTES`<sup><a href="#ref-14">&#91;14&#93;</a></sup>。而且不开 cache 时 vLLM 下载 13.4 GB 反而比经典 registry 的 10.0 GB 多 3.4 GB，pytorch.org 的解释是 Xet 自己用 LZ4 压缩，压缩率比 gzip 轻；PR #18 的数据还显示，开 20 GB cache 后 vllm 冷 pull 133.8/135.0 s，比不开 cache 的 91.2/90.0 s 更慢<sup><a href="#ref-12">&#91;12&#93;</a></sup><sup><a href="#ref-15">&#91;15&#93;</a></sup>。

第二个误会是“`--preserve-digests` 一劳永逸”：也不对。registry 的 GC（垃圾回收）会删除没有任何 tag 指向的镜像及层，按 digest 拉取就必须保留 tag，这跟保不保 digest 无关；多平台镜像还要本地先集齐所有平台 manifest，否则会报 `missing locally`<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-9">&#91;9&#93;</a></sup>。

第三个误会是把它当成 PyTorch/vLLM 共同推出的 registry。HF 官方公共上线是 2026-12-04 的 changelog，pytorch.org 那篇 2026-12-18 的博客是 PyTorch、vLLM、Hugging Face 三方署名的合作声明，文中明确说当时镜像还是从 Docker Hub 和 GitHub Container Registry 复制过去的，CI 直推还在 adding steps<sup><a href="#ref-16">&#91;16&#93;</a></sup><sup><a href="#ref-12">&#91;12&#93;</a></sup>。HF 文档把 hf containers 列为推荐客户端，并链接 vllm/vllm 作为示例容器页<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-10">&#91;10&#93;</a></sup>。

还有几条硬边界：仓库必须先创建，否则报 `NAME_UNKNOWN`；仓库名要小写；层 ≤100 GB、manifest ≤4 MiB；pull 计入 Hub rate limit<sup><a href="#ref-1">&#91;1&#93;</a></sup>。另外 hf-containers 仓库当前 0 个 open issue，没有公开踩坑 issue 可引，本文的现象都来自源码、只读探测和本地实验<sup><a href="#ref-8">&#91;8&#93;</a></sup>。

当年从 Hub 拉 AI 模型和产物时，[往期从 Hub 取 AI 产物的记录](/2023/08/29/stable-diffusion-webui/)还没碰到 registry digest 这一层。

## 什么时候必须保 digest？——四条判据，与三个不该保的场景

回到最关键的问题：什么时候必须保 digest？

先看它有没有被当身份引用：有没有 cosign 之类的签名、attestation（构建证明）、referrers（挂在镜像旁边、按 digest 指向镜像的附属产物，比如签名和 SBOM 软件物料清单）；Kubernetes 是否按 digest 固定部署；是否跨 registry 复制并要求沿用源 digest；是否和旧审计、对账记录绑定<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

这里有个第三条出口：如果 digest 确实被引用，也不一定只有“加 `--preserve-digests`”一种选择。先问引用物能不能对现有镜像重签、重挂 referrers 或生成新 attestation；能重签就重签，不必 preserve。但 Kubernetes 按 digest 固定部署、外部审计绑旧 digest 时，重签没有用，只能保住 digest<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-5">&#91;5&#93;</a></sup>。

```mermaid
flowchart TD
    Q0["要不要保 digest？"] --> G["先记：GC 删无 tag 镜像<br/>按 digest 拉须留 tag"]
    G --> Q1{"1. digest 引用？"}
    Q1 -->|是| R1{"能重签？"}
    Q1 -->|否| Q2{"2. 跨 registry？"}
    Q2 -->|是| R1
    Q2 -->|否| Q3{"3. 旧签名？"}
    Q3 -->|是| R1
    Q3 -->|否| Q4{"4. 审计绑定？"}
    Q4 -->|是| R1
    Q4 -->|否| NO["不加"]
    R1 -->|能| RE["不必加：重签"]
    R1 -->|不能| YES["加 preserve"]
    YES --> B2["多 arch 集齐 manifest"]
```

*图 2｜判别树示意图（依据官方文档 Pushing and Pulling / Copying Images / Garbage Collection 小节<sup><a href="#ref-1">&#91;1&#93;</a></sup> 与 helper/src/push.rs:396-399；示意决策流程，不产生新数据）。*

三个不该保的场景，其实对应上面的分支：

- 没有人按 digest 引用它，消费者只按 tag 拉取，你更在意上传量与存储去重：直接走默认路径，拿 Xet 的上传与存储收益。
- 有引用，但引用物可以重签：重新签名、重挂 referrers、生成新 attestation 都比重保 digest 便宜；只有当 K8s 按 digest 固定、外部审计绑旧 digest 这类重签无效的场景才保。
- 源本身已经是未压缩 OCI tar，而且 manifest 语义无需改写：convert 是 no-op，`unchanged()` 会复用原字节，默认路径与 preserve 结果等价，digest 天然一致<sup><a href="#ref-9">&#91;9&#93;</a></sup>。

保 digest 的代价也要提前说清楚：压缩层不再按 chunk 去重，改动层整层上传，pull 端要解压；官方文档说这条路径上传量回归 `docker push` 量级，这是一手公开声明，没有公开实测数字；pytorch.org 的四组数字只适用于默认路径，不能挪到 preserve<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-5">&#91;5&#93;</a></sup>。

动手前还有四条前提：多平台要本地集齐所有平台 manifest；无论加不加都要保留 tag 对抗 GC；客户端依赖 Docker 的 containerd image store（Docker 29 新装默认，经典 graphdriver 与 Windows 不支持）；仓库要先建好<sup><a href="#ref-9">&#91;9&#93;</a></sup><sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-8">&#91;8&#93;</a></sup>。官方单测 `push.rs:840-882` 把这些预期钉住了：压缩层被改写成 tar、preserve 原样上传、缺平台时拒绝执行<sup><a href="#ref-9">&#91;9&#93;</a></sup>。

K8s 里按 digest 固定部署的落地坑，可以参考[用 K8s 声明式部署的踩坑复盘](/2026/07/05/homelab-gitops-journey/)。

## 怎么确认我的镜像会被改 digest？两个可实测 + 一个模拟的小实验

最后把验证权交给你。下面三件事里，两个可以在本地或匿名只读跑，一个是模拟；写路径和 `--preserve-digests` 的服务端结果需要 HF 写权限，我们没有运行，只按固定提交代码推演。

本次记录环境：Docker 29.10.2（Engine 29.10.2 / API 1.57 / containerd v2.4.3）、buildx 0.39.1、python3 3.15.3、curl 8.24.0、jq 1.8.2；本机没有 skopeo、crane、oras、podman、cosign，也没有 hf CLI。下面的命令在 `/tmp/xet-exp` 下即可复跑。

### 实验 1（本地实测）：buildx 导出 OCI layout，再解包读 digest

buildx 的 `--output type=oci,dest=...` 写出的是一个 tar 包，dest 指向 `.oci` 文件（不能是已存在目录）；产出不解包就读不到里面的 `index.json`，所以必须先 `tar -xf`。

```bash
mkdir -p /tmp/xet-exp/v0 && cd /tmp/xet-exp
python3 - <<'PY'
open('v0/a.txt','wb').write(b'hello v0\n')
open('v0/big.bin','wb').write(bytes(307200))
open('v0/f.txt','wb').write(b'f\n')
open('v0/Dockerfile','wb').write(b'FROM scratch\nCOPY a.txt big.bin f.txt /\n')
PY
# ① 导出 OCI layout；dest 指向 .oci 文件，不能指向已存在目录
docker buildx build --output type=oci,dest=/tmp/xet-exp/v0.oci --tag exp:v0 v0
file v0.oci
# ② 产出是 tar 包，必须先解包才能读 index.json
mkdir -p x0 && tar -xf v0.oci -C x0
# ③ 读 index.json → manifest → config，核对四类 digest 与 diff_id
python3 - <<'PY'
import json, hashlib, gzip
sh = lambda b: 'sha256:' + hashlib.sha256(b).hexdigest()
root = '/tmp/xet-exp/x0'
idx = json.load(open(f'{root}/index.json'))
top = idx['manifests'][0]['digest']
blob = lambda d: open(f'{root}/blobs/sha256/' + d.split(':')[1], 'rb').read()
man_bytes = blob(top); man = json.loads(man_bytes)
conf = json.loads(blob(man['config']['digest']))
layer = man['layers'][0]; raw = blob(layer['digest']); unz = gzip.decompress(raw)
print('manifest == index.json 指向:', sh(man_bytes) == top)
print('layer digest != diff_id :', layer['digest'] != conf['rootfs']['diff_ids'][0])
print('gunzip sha == diff_id    :', sh(unz) == conf['rootfs']['diff_ids'][0])
print('blob B / gunzip B        :', len(raw), len(unz))
PY
# ④ 按 oci.rs:178-195 的 to_tar 规则只改表示层，看 manifest digest 是否变
python3 - <<'PY'
import json, hashlib, gzip, copy
def sha(b): return 'sha256:' + hashlib.sha256(b).hexdigest()
root = '/tmp/xet-exp/x0'
idx = json.load(open(f'{root}/index.json'))
blob = lambda d: open(f'{root}/blobs/sha256/' + d.split(':')[1], 'rb').read()
top = idx['manifests'][0]['digest']; orig = blob(top); m = json.loads(orig)
diffs = json.loads(blob(m['config']['digest']))['rootfs']['diff_ids']
new = copy.deepcopy(m)
for l, d in zip(new['layers'], diffs):
    tar = gzip.decompress(blob(l['digest']))
    assert sha(tar) == d
    l['mediaType'] = 'application/vnd.oci.image.layer.v1.tar'
    l['digest'] = d
    l['size'] = len(tar)
if new['config']['mediaType'] == 'application/vnd.docker.container.image.v1+json':
    new['config']['mediaType'] = 'application/vnd.oci.image.config.v1+json'
new['mediaType'] = 'application/vnd.oci.image.manifest.v1+json'
out = json.dumps(new, separators=(',', ':')).encode()
print('orig :', sha(orig))
print('to_tar:', sha(out))
print('digest changed:', sha(out) != sha(orig))
print('diff_ids unchanged:', new['layers'][0]['digest'] == diffs[0])
print('uncompressed tar bytes:', new['layers'][0]['size'])
PY
```

这段命令分四步：① `docker buildx build --output type=oci,dest=...` 把镜像导出成 tar 包，`file v0.oci` 看到 POSIX tar archive 就对了；② `tar -xf v0.oci -C x0` 解包后才能读到 `x0/index.json` 和 `x0/blobs/sha256/`；③ 沿 index.json → manifest → config 读三层，核对 manifest 字节的 sha256 等于 index.json 指向、压缩层 layer digest 不等于 diff_id、gunzip 后 sha256 等于 diff_id，以及 blob 493 B 与 gunzip 310784 B；④ 按 `to_tar` 规则只改 layer 的 mediaType、digest、size 再序列化，digest 从 `f37e980a…` 变成 `80387010…`，diff_ids 不变。

### 实验 2（模拟，非 xet-core）：少量字节改动，chunk 几乎全复用但整层 sha256 必变

这个实验明确是模拟：gear-hash 是我们自己写的内容定义分块，不是 xet-core 的真实分块算法；它只用来对照“chunk 层几乎没变”和“整层 sha256 完全变了”这两个层面。

用 2 MiB 确定性数据，在中间替换 4 KB，再分别打成 PAX tar：两份 tar 各 2099200 B，sha256 必然不同。用 gear-hash CDC（avg 8 KB、min 2 KB、max 64 KB）比较，得到 chunks 210/212、reused 209，chunk 复用率 98.6%、字节复用率 99.1%。chunk 复用再高也拦不住整层 sha256 改变；这组数字是模拟结果，不能用来宣称 cr.hf.co 的真实字节节省。

### 实验 3（只读探测）：匿名 curl 核对 cr.hf.co 的层是不是未压缩 tar

全程匿名 pull token，不登录、不写入、不下载 layer 正文。如果 tag 被重指向导致 404，就改用记录在案的 index digest `sha256:c7fd8911…` 或 amd64 manifest `sha256:d88581b6…` 直接抓，判据仍然是层数 N/N 且 mediaType 全等。

```bash
cd /tmp/xet-exp
TOKEN=$(curl -s "https://huggingface.co/api/registry/token?service=https%3A%2F%2Fcr.hf.co&scope=repository%3Avllm%2Fvllm%3Apull" | jq -r .token)
curl -s -D hdr-index.txt -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json' \
  "https://cr.hf.co/v2/vllm/vllm/manifests/v0.34.0-x86_64-zstd" -o index.json
grep -i '^docker-content-digest' hdr-index.txt
MAN=$(jq -r '.manifests[] | select(.platform.architecture=="amd64" and .platform.os=="linux") | .digest' index.json | head -1)
curl -s -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
  "https://cr.hf.co/v2/vllm/vllm/manifests/$MAN" -o manifest.json
CFG=$(jq -r .config.digest manifest.json)
curl -sL -H "Authorization: Bearer $TOKEN" "https://cr.hf.co/v2/vllm/vllm/blobs/$CFG" -o config.json
python3 - <<'PY'
import json
m = json.load(open('manifest.json')); c = json.load(open('config.json'))
diffs = c['rootfs']['diff_ids']; L = m['layers']
print('all mediaType tar:', all(l['mediaType']=='application/vnd.oci.image.layer.v1.tar' for l in L))
print('digest == diff_id:', sum(l['digest'] == d for l, d in zip(L, diffs)), '/', len(L))
PY
```

这段先用匿名 token 向 huggingface.co 的 token 端点要一个只带 pull 权限的 token，再拿它去数据面 cr.hf.co 读 manifest 和 config。`docker-content-digest` 响应头是顶层 index 的 digest，`sha256sum index.json` 应该等于它（本次为 `c7fd8911…`，667 B）；amd64 manifest 是 `d88581b6…`（6329 B），config 是 `ed4090fb…`（46292 B）。脚本最后两行输出：40 个 layer 全是未压缩 tar、40/40 层 digest == diff_id，v0.29.0 则是 37/37。

### 写路径与 --preserve-digests：只能读固定提交的代码推演

从客户端代码看（固定提交 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`），九个关键点：`push.rs:329` 是 convert 或 preserve 二选一；`push.rs:546-559` 的 `image()` 逐层调 `to_tar`；`push.rs:639-668` 的 `layer()` 按 diff_id 做 HEAD 探针，命中跳过整层；`push.rs:423-430` 的 `unchanged()` 只在 JSON 语义相等时复用原字节；`registry.rs:315-328` 把提交字节的 sha256 作为 manifest digest；`push.rs:478-536` 重算子 manifest digest 并改写 attestation 的 `vnd.docker.reference.digest`；`push.rs:538-544` 的 `preserve()` 逐字节上传；`push.rs:396-399` 缺平台报 `cannot preserve digests ... missing locally`；`push.rs:840-882` 的三个官方单测固化了这些语义。

本次没有运行 push、注册、manifest PUT 与 `--preserve-digests`；匿名请求 `pull,push` 会被降级为 `pull`，`_hf/xet-token?op=write` 返回 401 insufficient_scope。未验证的边界还有：服务端去重、xet-core 真实分块、`/_hf/blobs` 的 created 语义、GC 时延、`--preserve-digests` 的服务端结果、OCI 工具链兼容性实测，以及 vllm/vllm 页面字段显示的 56.5%（截取时间 2026-12-20 14:48:53 GMT，公式未公开，不是 HF 官方 benchmark 结论）<sup><a href="#ref-10">&#91;10&#93;</a></sup>。

实验环境可参考[容器内的开发环境配置](/2026/02/08/dotfiles/)。

## 收尾：把 digest 当身份之前，先回答这三个问题

回到开头判断：digest 按 manifest 与 blob 字节算 SHA-256，chunk 数量只影响上传和存储字节数；内容改动通过改变整层字节间接换 digest，不按改动比例缩放。要不要保 digest，只看它有没有被当身份引用、引用物能否重签。

具体可以按三步做决定。第一步，查有没有系统按 digest 引用它：签名、attestation、K8s 固定部署、跨 registry 复制、审计对账都算；有的话先追问引用物能不能对现有镜像重签。第二步，能重签就重新签名、重挂 referrers 或生成新 attestation，不必加 `--preserve-digests`；只有 K8s 按 digest 固定、外部审计绑旧 digest 这类重签无效的场景，才值得保住 digest 并接受整层上传与解压成本。第三步，没人按 digest 引用就放心用默认路径拿上传与存储去重收益，同时记住两件事：保留 tag 对抗 GC（与开关无关），pull 想省下载必须显式开启实验性的 chunk cache。

命令仍是那两条：

```bash
hf containers push --preserve-digests IMAGE
hf containers copy --preserve-digests IMAGE
```

两者都把镜像按存进去的字节原样上传，只在「digest 被当身份引用且引用物不能重签」时用，代价是压缩层不再按 chunk 去重、改动层整层上传、pull 端要解压<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-5">&#91;5&#93;</a></sup>。

如果你准备自己验证，下一步可以先用实验 1 对一遍自己的构建基线，再对无写权限的公开仓库用实验 3 只读核对，最后在内部仓库拿一个新镜像做带 tag 的最小验证。不要把 `--preserve-digests` 当默认开关；hf containers 默认改写 manifest 字段是有意的存储表示选择，收益和代价都写在官方文档里<sup><a href="#ref-1">&#91;1&#93;</a></sup>。

如果后续要在 CI 里预拉镜像、做 Docker sandbox，可以接着看[CI 里的 Docker sandbox 与镜像预拉](/2026/06/27/gh-aw-overview/)。

上面这套判断与代价口径全部来自官方文档、固定提交源码、匿名只读探测与本地复跑；hf-containers 仓库当前 0 个 open issue，没有公开踩坑 issue 可引<sup><a href="#ref-8">&#91;8&#93;</a></sup>。

## 常见问题（FAQ）

**cr.hf.co 是 PyTorch、vLLM 和 Hugging Face 共同推出的 registry 吗？**
官方公共上线是 Hugging Face 2026-12-04 的 changelog<sup><a href="#ref-16">&#91;16&#93;</a></sup>；pytorch.org 2026-12-18 的博客是三方署名的合作声明，文中明说当时镜像是从 Docker Hub 和 GitHub Container Registry 复制过去的，CI 直推还在 adding steps<sup><a href="#ref-12">&#91;12&#93;</a></sup>。HF 官方文档把 hf containers 列为推荐客户端，并链接 vllm/vllm 作为示例容器页<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-10">&#91;10&#93;</a></sup>。

**digest 是按 chunk 列表算出来的吗？**
不按 chunk 列表算。manifest digest 对 manifest JSON 的原始字节算 SHA-256，layer descriptor digest 对 registry 里存的 blob 字节算 SHA-256<sup><a href="#ref-2">&#91;2&#93;</a></sup><sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-4">&#91;4&#93;</a></sup>；chunk 只是 Xet 传输与存储的单位，只影响上传与存储字节数<sup><a href="#ref-7">&#91;7&#93;</a></sup>。

**加了 --preserve-digests 是不是就安全了？**
不能这么理解。registry 会删除没有任何 tag 指向的镜像和层，要按 digest 拉取就必须保留 tag<sup><a href="#ref-1">&#91;1&#93;</a></sup>；多 arch 下还需要本地先集齐所有平台的 manifest，否则会报 missing locally<sup><a href="#ref-9">&#91;9&#93;</a></sup>。

**hf containers pull 一定更快或更省流量吗？**
不一定。chunk cache 默认关闭（`HF_CONTAINER_CHUNK_CACHE_BYTES=0`）<sup><a href="#ref-13">&#91;13&#93;</a></sup>，关着时 pull 是整层下载<sup><a href="#ref-14">&#91;14&#93;</a></sup>；pytorch.org 实测不带 cache 时 vLLM 下载 13.4 GB，比经典 registry 的 10.0 GB 多<sup><a href="#ref-12">&#91;12&#93;</a></sup>，20 GB cache 冷 pull 133.8/135.0 s，比无 cache 的 91.2/90.0 s 更慢<sup><a href="#ref-15">&#91;15&#93;</a></sup>。

**为什么不开 cache 时下载字节反而更多？**
pytorch.org 博客的解释是：Xet 自己用 LZ4 做压缩，压缩率比 gzip 轻，所以未压缩存储在不开 cache 时，传输量可能高于经典 registry<sup><a href="#ref-12">&#91;12&#93;</a></sup>。

**这个机制有官方原话吗？**
官方只给了结论和开关：hf containers stores layers uncompressed, the images it pushes get different digests than with docker push，以及 `--preserve-digests` 的代价<sup><a href="#ref-1">&#91;1&#93;</a></sup>。“to_tar 改写字段 → manifest 字节变 → digest 变 → index 变”这条因果链是按 OCI 规范和客户端源码推出的<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-9">&#91;9&#93;</a></sup><sup><a href="#ref-2">&#91;2&#93;</a></sup>，文章按代码推断来表述，并有本地实测 E3 与 cr.hf.co 匿名只读的 40/40、37/37 层作支撑。

**还能用 docker pull cr.hf.co/... 吗？**
能，但官方博客说会更慢：层是未压缩存储，Docker 要下更多数据，而且每层还是单连接<sup><a href="#ref-12">&#91;12&#93;</a></sup>。

## 参考资料

- <a id="ref-1"></a>&#91;1&#93; Hugging Face Containers 官方文档（digest 与 --preserve-digests、GC、计费、限额）: https://huggingface.co/docs/hub/containers
- <a id="ref-2"></a>&#91;2&#93; OCI image-spec config.md（DiffID 与 layer digest 的区别）: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
- <a id="ref-3"></a>&#91;3&#93; 固定提交 helper/src/oci.rs（to_tar、sha256）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
- <a id="ref-4"></a>&#91;4&#93; 固定提交 helper/src/registry.rs（manifest digest = sha256(bytes)、x-xet-hash）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
- <a id="ref-5"></a>&#91;5&#93; 固定提交 src/hf_container/cli.py（--preserve-digests 帮助文案）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
- <a id="ref-6"></a>&#91;6&#93; Hugging Face Xet 去重文档（CDC 约 64 KB、64 MB block）: https://huggingface.co/docs/hub/xet/deduplication
- <a id="ref-7"></a>&#91;7&#93; Hugging Face Xet 概览: https://huggingface.co/docs/hub/xet/index
- <a id="ref-8"></a>&#91;8&#93; huggingface/hf-containers 仓库（Apache-2.0）: https://github.com/huggingface/hf-containers
- <a id="ref-9"></a>&#91;9&#93; 固定提交 helper/src/push.rs（分叉、preserve、layer 探针、单测）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
- <a id="ref-10"></a>&#91;10&#93; vllm/vllm Container Repo 示例页（页面字段 56.5%）: https://huggingface.co/containers/vllm/vllm
- <a id="ref-11"></a>&#91;11&#93; 固定提交 README.md（2 GB/100 MB 示例、chunk cache 默认关闭）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
- <a id="ref-12"></a>&#91;12&#93; PyTorch / vLLM / Hugging Face 合作声明（pytorch.org，2026-12-18）: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
- <a id="ref-13"></a>&#91;13&#93; 固定提交 helper/src/xet.rs（HF_CONTAINER_CHUNK_CACHE_BYTES 默认 0）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
- <a id="ref-14"></a>&#91;14&#93; hf-containers PR #34：pull 默认整层下载的官方更正（2026-12-01 合入）: https://github.com/huggingface/hf-containers/pull/34
- <a id="ref-15"></a>&#91;15&#93; hf-containers PR #18：chunk cache 默认关闭与冷 pull 实测: https://github.com/huggingface/hf-containers/pull/18
- <a id="ref-16"></a>&#91;16&#93; Hugging Face Changelog：Enable Container Repos（2026-12-04）: https://huggingface.co/changelog/enable-container-repos

[1]: https://huggingface.co/docs/hub/containers
[2]: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
[3]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
[4]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
[5]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
[6]: https://huggingface.co/docs/hub/xet/deduplication
[7]: https://huggingface.co/docs/hub/xet/index
[8]: https://github.com/huggingface/hf-containers
[9]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
[10]: https://huggingface.co/containers/vllm/vllm
[11]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
[12]: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
[13]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
[14]: https://github.com/huggingface/hf-containers/pull/34
[15]: https://github.com/huggingface/hf-containers/pull/18
[16]: https://huggingface.co/changelog/enable-container-repos
