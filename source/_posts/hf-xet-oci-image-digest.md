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
description: "digest 是 manifest 原始字节的 SHA-256，chunk 不参与；hf containers 默认把层改为未压缩 tar、layer digest 换成 diff_id，改一小块也会换掉整个 digest。只有 digest 被当身份引用且无法重签时才用 --preserve-digests。"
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

![封面示意图：右侧只改一小块，整体 digest 印章变色，中间 manifest 被改写。示意，依据 oci.rs 的 to_tar 与 push.rs 分叉，非实测](cover.webp)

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

结论：镜像 digest 是 manifest（描述镜像的 JSON）字节的 SHA-256<sup><a href="#ref-1">&#91;1&#93;</a></sup>，chunk（Xet 数据块）不参与计算<sup><a href="#ref-2">&#91;2&#93;</a></sup>。hf containers<sup><a href="#ref-3">&#91;3&#93;</a></sup>（推荐客户端）为让 Xet<sup><a href="#ref-4">&#91;4&#93;</a></sup>（Hub 存储后端）按 chunk 去重，默认把层改为未压缩 tar，layer digest 换成 diff_id（解压后 tar 的哈希）<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-5">&#91;5&#93;</a></sup>、size 换成未压缩大小[代码推断]。manifest 字节一变，digest 就换掉。

chunk 只影响上传和存储字节数；内容改动走“内容变 → 层字节变 → manifest 字节变 → digest 变”间接链条，不按改动比例缩放[本地实测] + [代码推断]。

要不要 --preserve-digests（push/copy 开关，让 blob（registry 里的层文件）和 manifest 逐字节照传，digest 同 docker push）<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-6">&#91;6&#93;</a></sup>，看三件事：

- digest 有没有被当身份引用；
- 引用物能不能对现有镜像重签；
- 消费者是不是只按 tag 拉<sup><a href="#ref-3">&#91;3&#93;</a></sup>。

能重签就重签；不能重签才保 digest，代价是放弃压缩层去重、改动层整层上传、pull 端解压<sup><a href="#ref-3">&#91;3&#93;</a></sup>。证据分四级：一手来源、只读探测、本地实测、代码推断；模拟单独标“模拟”。

把 AI 镜像迁到 cr.hf.co<sup><a href="#ref-3">&#91;3&#93;</a></sup>（HF 的 OCI registry），用 hf containers push<sup><a href="#ref-3">&#91;3&#93;</a></sup> 上传：2 GB 的层只改 100 MB 依赖，上传只传约 100 MB，比 docker push 划算——这是官方文档的假设性示例（原文 say you rebuild）<sup><a href="#ref-3">&#91;3&#93;</a></sup>。冲突在下游：cosign<sup><a href="#ref-3">&#91;3&#93;</a></sup> 验签报 digest 不匹配，K8s<sup><a href="#ref-3">&#91;3&#93;</a></sup>（Kubernetes）按 digest 固定的 image 拉不动，跨 registry 复制的 digest 与源对不上。必然还是可选，何时必须保？

## 只改了一小块 chunk，digest 为什么还是全变？先看清 digest 到底对什么敏感

结论：digest 只对字节敏感，不对 chunk 敏感。标题里“只改了一小块 chunk”是常见直觉，拆掉它再进代码会顺很多。

精确一点说：chunk 是传输/存储单位，不参与 digest 计算；内容变 → 层字节变 → 层 digest 变 → manifest 字节变 → manifest digest 变，不按改动比例缩放[代码推断]。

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

看这张图抓两个落点：路径 A 把 manifest 原样提交；路径 B 在 to_tar 这一步改写了 manifest 字段，所以 digest 换了；chunk 去重发生在路径 B 的上传环节，只影响上传量和存储量。两件事在同一次 push 里同时发生，因果关系互不相干[代码推断]。

把两件事拆成两条线。第一条是算哈希的字节层：OCI Image Manifest 是一份描述镜像的 JSON 文档<sup><a href="#ref-1">&#91;1&#93;</a></sup>，manifest digest 就是这份 JSON 原始字节的 SHA-256<sup><a href="#ref-5">&#91;5&#93;</a></sup><sup><a href="#ref-7">&#91;7&#93;</a></sup>；客户端打印的、K8s 里写的都是它。同一个层还有两个哈希：layer descriptor digest 是 registry 里实际存的 blob 字节的哈希，diff_id 是把它解压后得到的 tar 字节的哈希，压缩层两者不同、未压缩层两者相同<sup><a href="#ref-1">&#91;1&#93;</a></sup><sup><a href="#ref-5">&#91;5&#93;</a></sup>。

另一条线是搬运与存储的 chunk 层：CDC（内容定义分块）按内容而不是固定位置切块，大约 64 KB 一块，相同字节在不同文件里会切出相同的块<sup><a href="#ref-2">&#91;2&#93;</a></sup>；重复的 chunk 会被 Xet 跳过，不再重传<sup><a href="#ref-4">&#91;4&#93;</a></sup>。cr.hf.co 是 Hugging Face 的 OCI registry 数据面域名，huggingface.co 是 Hub 控制面（仓库页、token 端点），不是 registry<sup><a href="#ref-3">&#91;3&#93;</a></sup>。hf containers 负责 build、push、pull、copy<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-8">&#91;8&#93;</a></sup>。

多 arch（多架构）镜像用一份 index（索引清单）列出各平台的 manifest，index 自己也有 digest<sup><a href="#ref-1">&#91;1&#93;</a></sup>；下文说的 index digest 就是它。

| 名称 | 算什么字节的 SHA-256 | 谁引用它 | 压缩层与未压缩层的差别 |
|---|---|---|---|
| layer descriptor digest | registry 里实际存储的那个层 blob 字节 | manifest 的 layers[].digest | 压缩层是压缩 blob 的哈希；未压缩层与 diff_id 相同<sup><a href="#ref-1">&#91;1&#93;</a></sup> |
| diff_id（DiffID） | 层解压后得到的未压缩 tar 字节 | config 的 rootfs.diff_ids[] | 只有一种值，永远对未压缩 tar 算<sup><a href="#ref-1">&#91;1&#93;</a></sup> |
| manifest digest | manifest JSON 原始字节，不做任何规范化 | tag 指向它、repo@sha256:...、多 arch 时 index 的 manifests[].digest | 只要 manifest 字节变，它就变<sup><a href="#ref-7">&#91;7&#93;</a></sup> |

*表 1｜三个 digest 概念对照（整理示意表，非实测；依据 OCI image-spec config.md L28/L31 与 registry.rs:315-328；列较多，手机可左右滑动）。*

本地实测（E2，2026-12-21 复跑）：用 Docker 的 buildx（镜像构建插件）导出一个 FROM scratch（空基础镜像）小镜像，v0 的四个哈希对应四个不同对象——layer blob digest sha256:0c5d8972…（gzip blob 493 B）、diff_id sha256:1b949938…、manifest digest sha256:f37e980a…、config digest sha256:1ff4760f…。gunzip 后是 310784 B（比 big.bin 的 307200 B 更大，差值是 tar 头与填充），它的 sha256 正好等于 diff_id；重跑 v1，四项 digest 与 v0 完全一致[本地实测]。

客户端里的 sha256() 就是裸 SHA-256，is_digest() 只认 sha256: 加 64 位小写十六进制；manifest 读回和写入时都用 sha256(bytes)，没有 canonicalization（不做字段重排或归一化）[代码推断]。离线验证过：同一份 JSON 字段重排后语义相等、digest 不同[本地实测]。

想补前置概念，可以先看[OCI 运行时规范与 runc 的位置](/2017/05/11/analysis-1/)。

## hf containers 默认到底改了 manifest 的哪几个字段？（附 cr.hf.co 线上只读证据）

改的是 layer descriptor 的 mediaType、digest、size 三个字段，外加顶层 mediaType 和 config 的 mediaType。固定提交是 huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441；线上 cr.hf.co 的 vllm/vllm 镜像里，40 个层全是未压缩 tar，40/40 层 descriptor digest 等于 diff_id[只读探测]。

先看传导链，再看代码。

```mermaid
flowchart TB
    A["gzip 层<br/>layer digest ≠ diff_id"] --> B["to_tar 改写"]
    B --> C["manifest 字节变"]
    C --> D["manifest digest 变"]
    D --> E["子 manifest digest 变"]
    E --> F["index digest 变"]
    E --> G["attestation 引用改写"]
```

*图 2｜digest 传导链示意图（依据 helper/src/push.rs:478-536 与单测 push.rs:840-882；“单层改写换 manifest digest”这一环已由 E3 本地实测验证，其余走向为代码推断）。*

固定提交 d84c46eb55d7c9fabc7f35201f6fd7ef07d39441 上的 helper/src/oci.rs:178-195：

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

这段决定默认 push 交出去的 manifest 长什么样。它把每个层的 mediaType 改成未压缩 tar 的 application/vnd.oci.image.layer.v1.tar，把 layer descriptor 的 digest 直接换成 diff_id，size 换成未压缩 tar 的字节数。它顺手删掉 containerd.io/* 注解，并把 docker 类型统一成 OCI；写出去的是这份新 JSON 的字节，所以 manifest 的字节序列与源镜像不同[代码推断]。

同一个提交的 helper/src/push.rs:329 是唯一分叉，push.rs:423-430 是唯一保住原字节的例外：

```rust
// helper/src/push.rs:329
let planned = if opts.preserve_digests { ctx.preserve().await } else { ctx.convert().await };

// helper/src/push.rs:423-430
/// `original` when `converted` is the same JSON document, so a no-op conversion keeps the digest.
fn unchanged(original: &Bytes, converted: Vec<u8>) -> Bytes {
    let parse = |b: &[u8]| serde_json::from_slice::<serde_json::Value>(b).ok();
    match (parse(original), parse(&converted)) {
        (Some(a), Some(b)) if a == b => original.clone(),
        _ => converted.into(),
    }
}
```

这行 if 是两条路的唯一分叉：不传 --preserve-digests 走 convert()，就是上面的 to_tar 改写；传了走 preserve()，逐字节原样上传。unchanged() 是唯一的例外：只有转换前后 JSON 语义完全相等（等于什么都没改）时才复用原始字节，例如源本身已是未压缩 OCI tar 且没有字段要改，digest 才能天然一致[代码推断]。

helper/src/push.rs:639-668 的 layer() 里，去重探针按 diff_id 做（节选）：

```rust
// helper/src/push.rs:639-668（layer() 的整层探针，节选）
if let Some(existing) = self.registry.blob(diff_id).await? {
    progress.state("exists");
    self.moved.add(layer.size);
    self.totals.lock().await.existing += layer.size;
    return existing.size.with_context(|| format!("the registry gave no size for layer {diff_id}"));
}
```

这段是上传前的一次 HEAD 探针：拿 diff_id 去问 registry 有没有这个 blob，命中就标成 exists、直接跳过读取本地层，只把它记进“已存在”计数。去重发生在 diff_id 这一整层，省的是上传字节；它不重新计算 manifest，也不改 manifest 字段[代码推断]。

本地实测（E3，2026-12-21 第 2 轮复跑）：输入 v1 的 gzip manifest（原 digest sha256:f37e980a…），按 to_tar 规则只改表示层——layer mediaType 改 tar、digest 换 diff_id、size 换未压缩大小、顶层 mediaType 改 OCI——新 manifest digest 变成 sha256:80387010…，diff_ids 不变，未压缩 tar 310784 B。内容一个字节没变，只是描述方式变了，digest 就换了[本地实测]。

只读探测（2026-12-21，匿名 pull token；未登录、未注册、未写入、未下载任何 layer 正文）：cr.hf.co 上 vllm/vllm 的 v0.34.0-x86_64-zstd，顶层 index digest sha256:c7fd8911…（667 B），amd64 manifest sha256:d88581b6…（6329 B），config sha256:ed4090fb…（46292 B）。

40 个 layer 的 mediaType 全是 application/vnd.oci.image.layer.v1.tar，40/40 层 digest == diff_id；v0.29.0 是 37/37[只读探测]。这与 to_tar 的改写结果一致，说明线上就是这么存的。

registry.rs:350-362 还会读一个 x-xet-hash 响应头，它是整文件在 Xet 的哈希，不是 digest[代码推断]。Xet 自己的分块参数（约 64 KB chunk、重复 chunk 跳过、新 chunk 聚成 64 MB block 上传）只作用在存储层<sup><a href="#ref-2">&#91;2&#93;</a></sup><sup><a href="#ref-4">&#91;4&#93;</a></sup>，这些数字不进 manifest，也就进不了 digest 的计算[代码推断]。

## 上传省了，pull 也省吗？——四个误区与几条不能越过的数据边界

不一定。push 侧默认确实省上传；pull 侧的 chunk cache（本地块缓存）默认关闭（HF_CONTAINER_CHUNK_CACHE_BYTES=0），关着时每个缺的层整层下载，带宽不一定更省，本地盘还要为未压缩存储付代价<sup><a href="#ref-9">&#91;9&#93;</a></sup><sup><a href="#ref-3">&#91;3&#93;</a></sup>。[一手来源]

先看三条推送路径的差别。

| 维度 | docker push / 经典 OCI 客户端 | hf containers push（默认） | hf containers push --preserve-digests |
|---|---|---|---|
| 层字节 | gzip 或 zstd 压缩层 | 未压缩 tar | 与源一致，压缩层仍压缩 |
| layer descriptor digest | 压缩 blob 的 sha256，与 diff_id 不同 | config 的 diff_id | 源 digest |
| manifest mediaType | docker v2 或 OCI，原样 | 统一改写为 OCI | 原样 |
| 镜像 digest | 基线 | 与基线不同 | 与基线相同 |
| 上传节省 | 无 chunk 级 | 有，Xet 按 chunk | 无，压缩层不按 chunk 去重 |
| 存储计费大小 | 压缩后字节 | 未压缩字节，更大 | 与源一致 |
| pull 行为 | 整层下载后解压 | 整层下载，开 chunk cache 时才只补变化块 | 与 docker push 一样要解压 |
| 谁需要 | 标准工具链 | 能接受 digest 变化、追上传与存储去重 | 签名、按 digest 固定部署、跨 registry 沿用源 digest |

*表 2｜三条推送路径对照（整理示意表，非实测；依据官方文档 Pushing and Pulling / Pricing 小节<sup><a href="#ref-3">&#91;3&#93;</a></sup>、cli.py:245-249、oci.rs:178-195；手机可左右滑动）。*

```bash
hf containers push --preserve-digests IMAGE
hf containers copy --preserve-digests IMAGE
```

第一条把镜像按存进去的字节原样上传，digest 与 docker push 一致；第二条在跨 registry 复制时保留源 digest。两条都是官方文档与 cli.py 确认过的用法，只在「digest 被当身份引用且引用物不能重签」时用；代价是压缩层不再按 chunk 去重、改动层整层上传、pull 端要解压<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-6">&#91;6&#93;</a></sup>。

官方文档给过一个假设性示例（原文是 say you rebuild 的举例，不是实测）<sup><a href="#ref-3">&#91;3&#93;</a></sup>：重建一个 2 GB 的层、其中改了 100 MB 依赖，hf containers 能复用另外 1.9 GB 的 chunk，上传约 100 MB；但这一层仍按 2 GB 的未压缩大小计入组织存储，计费按推送时大小算一次<sup><a href="#ref-3">&#91;3&#93;</a></sup>。[一手来源]

| 指标 | 经典 registry（docker push） | hf containers 默认 | hf containers 开 chunk cache |
|---|---|---|---|
| 每次 nightly 的上传量（PyTorch / vLLM） | 14.2 GB / 9.8 GB | 5.3 GB（−62%）/ 6.2 GB（−36%） | — |
| 六个 nightly 的存储（PyTorch / vLLM） | 85.0 GB / 58.9 GB | 33.2 GB / 37.9 GB | — |
| 每次 nightly 的下载量（PyTorch / vLLM） | 10.2 GB / 10.0 GB | 10.0 GB / 13.4 GB | 7.8 GB（−24%）/ 7.2 GB（−28%） |
| 全部 pull 后的本地盘（PyTorch） | 114 GB | 139 GB | 193 GB |
| 全部 pull 后的本地盘（vLLM） | 211 GB | 305 GB | 405 GB |
| 冷 pull 时间（PR #18：gradio / vllm） | — | 无 cache：gradio 10.3/10.2 s、vllm 91.2/90.0 s | 有 20 GB cache：gradio 10.3/13.0 s、vllm 133.8/135.0 s |

*表 3｜一手数据摘要（一手来源的实测数据：pytorch.org 2026-12-18 博客的四组数字与 hf-containers PR #18 的冷 pull 时间；表格较宽，手机可左右滑动）。限定：pytorch.org 的数字均基于 hf containers push 默认路径（未压缩 tar、未开 chunk cache）对比经典 registry；--preserve-digests 路径没有公开实测（未验证），不能把本表数字挪到 preserve 场景。*

不开 cache 时下载字节约等于经典 registry，vLLM 甚至多了 3.4 GB（13.4 对 10.0 GB）。pytorch.org 的解释是：Xet 自己用 LZ4 压缩，压缩率比 gzip 轻<sup><a href="#ref-10">&#91;10&#93;</a></sup>。

| 误区 | 实际情况 |
|---|---|
| chunk 少改，digest 不变？ | digest 按字节算，chunk 不进公式[代码推断][本地实测]。 |
| pull 只下变化 chunk？ | cache 默认关（HF_CONTAINER_CHUNK_CACHE_BYTES=0）<sup><a href="#ref-9">&#91;9&#93;</a></sup>；PR #34 更正默认整层下<sup><a href="#ref-11">&#91;11&#93;</a></sup>；无 cache vLLM 13.4 GB 对 10.0 GB<sup><a href="#ref-10">&#91;10&#93;</a></sup>，20 GB cache 冷 pull 更慢（133.8/135.0 对 91.2/90.0 s）<sup><a href="#ref-12">&#91;12&#93;</a></sup>。 |
| --preserve-digests 一劳永逸？ | GC（垃圾回收，删无 tag 镜像与层）与开关无关，按 digest 拉须留 tag<sup><a href="#ref-3">&#91;3&#93;</a></sup>；多 arch 缺 manifest 报 missing locally<sup><a href="#ref-13">&#91;13&#93;</a></sup>。 |
| cr.hf.co 是 PyTorch/vLLM 合作产品？ | HF changelog 2026-12-04 上线<sup><a href="#ref-14">&#91;14&#93;</a></sup>；pytorch.org 2026-12-18 是三方署名声明，镜像从 Docker Hub/GHCR 复制，CI 直推仍在 adding steps<sup><a href="#ref-10">&#91;10&#93;</a></sup>；HF 文档推荐 hf containers<sup><a href="#ref-3">&#91;3&#93;</a></sup>。 |

*表 3-B｜四个误区速查（整理示意表，非实测；依据官方文档<sup><a href="#ref-3">&#91;3&#93;</a></sup>、PR #34<sup><a href="#ref-11">&#91;11&#93;</a></sup>、PR #18<sup><a href="#ref-12">&#91;12&#93;</a></sup>、pytorch.org<sup><a href="#ref-10">&#91;10&#93;</a></sup>、源码<sup><a href="#ref-5">&#91;5&#93;</a></sup><sup><a href="#ref-13">&#91;13&#93;</a></sup>；手机可左右滑动）。*

PR #34 原文用旧名 HF_IMAGE_CHUNK_CACHE_BYTES；固定提交已改名为 HF_CONTAINER_CHUNK_CACHE_BYTES<sup><a href="#ref-11">&#91;11&#93;</a></sup><sup><a href="#ref-15">&#91;15&#93;</a></sup>。

还有几条硬边界：仓库必须先创建，否则报 NAME_UNKNOWN；仓库名要小写；层 ≤100 GB、manifest ≤4 MiB；pull 计入 Hub rate limit<sup><a href="#ref-3">&#91;3&#93;</a></sup>。chunk cache 的本地盘代价也在表 3 里，PyTorch 到 193 GB、vLLM 到 405 GB<sup><a href="#ref-10">&#91;10&#93;</a></sup>。

把 AI 镜像从 Hub 拉下来这件事，更早的[往期从 Hub 取 AI 产物的记录](/2023/08/29/stable-diffusion-webui/)里做过一轮，那时还没碰到 registry digest 这一层。

## 什么时候必须保 digest？——四条判据，与三个不该保的场景

四条判据任一条为“是”，先追问引用物能不能对现有镜像重签；能重签就重签，不能重签（K8s 按 digest 固定、外部审计对账绑旧 digest）才用 --preserve-digests。四条全否就不加。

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

*图 3｜判别树示意图（依据官方文档 Pushing and Pulling / Copying Images / Garbage Collection 小节<sup><a href="#ref-3">&#91;3&#93;</a></sup> 与 helper/src/push.rs:396-399；示意决策流程，不产生新数据）。*

签名、attestation（构建证明）和 referrers（挂在镜像旁边、按 digest 指向镜像的附属产物，比如 cosign 签名和 SBOM（软件物料清单））都按 digest 绑定镜像；源 digest 一变，这些引用就全部指空<sup><a href="#ref-3">&#91;3&#93;</a></sup>。

三个不该保的场景，按出现顺序：

1. 四条判据全否：消费者只按 tag 拉取、没有系统引用 digest、更在意上传量与存储去重。此时加了等于把 Xet 的优势扔掉<sup><a href="#ref-3">&#91;3&#93;</a></sup>。
2. 有引用，但引用物可重签：重新签名、重挂 referrers、生成新 attestation 都比重保 digest 便宜；K8s 按 digest 固定部署、外部审计绑旧 digest 时重签无效，只能保。
3. 源本身已是未压缩 OCI tar，且 manifest 语义无所改写：convert 是 no-op，unchanged() 会复用原字节，preserve 与默认结果等价，digest 天然一致[代码推断]。

保 digest 的代价有三条：压缩层不再按 chunk 去重，改动层整层上传，pull 端要解压；官方文档说这条路径上传量回归 docker push 量级（一手公开声明，没有公开实测数字；pytorch.org 的 4 组数字只适用于默认路径，不能挪到 preserve）<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-6">&#91;6&#93;</a></sup>。[一手来源]

动手前的四条前提：

- 多 arch 要本地集齐所有平台 manifest，否则报 missing locally<sup><a href="#ref-13">&#91;13&#93;</a></sup>。
- 无论加不加都要保留 tag 抗 GC<sup><a href="#ref-3">&#91;3&#93;</a></sup>。
- 客户端依赖 Docker 的 containerd image store（Docker 新的镜像存储后端，Docker 29 新装默认，经典 graphdriver 与 Windows 不支持）<sup><a href="#ref-8">&#91;8&#93;</a></sup>。
- 仓库要先建好，否则报 NAME_UNKNOWN<sup><a href="#ref-3">&#91;3&#93;</a></sup>。

官方单测（固化预期行为的自动化测试）把这些语义钉在 push.rs:840-882：压缩层被改写成 tar、preserve 原样上传、缺平台时拒绝执行[代码推断]。

K8s 里按 digest 固定部署的落地坑，可以参考[用 K8s 声明式部署的踩坑复盘](/2026/07/05/homelab-gitops-journey/)。

## 怎么确认我的镜像会被改 digest？两个可实测 + 一个模拟的小实验

两个能在本地或匿名只读条件下自己跑：实验 1 是本地 buildx 导出，实验 3 是匿名只读核对 cr.hf.co；实验 2 是 Python 分块模拟，明确标“模拟，非 xet-core”。写路径与 --preserve-digests 的服务端结果需要 HF 写权限，本次不能匿名运行，只做固定提交读码推演（E6）。

本次记录环境的版本：Docker 29.10.2（Engine 29.10.2 / API 1.57 / containerd v2.4.3）、docker buildx 0.39.1、python3 3.15.3、curl 8.24.0、jq 1.8.2；本机没有 skopeo、crane、oras、podman、cosign，也没有 hf CLI。下面的命令在 /tmp/xet-exp 下建目录就能复跑。

| 变体 | 依据 | layer blob | config | manifest / index |
|---|---|---|---|---|
| V0 基线 gzip | 实测 E2 | 0c5d8972…（493 B） | 1ff4760f… | f37e980a…；index 同值 |
| V1 重建 | 实测 E2 | 不变 | 不变 | 不变 |
| V2 +12 B | 实测 E2 | a7975ba8…（510 B） | f824994d… | 25aacfe0…；index 变 |
| V3 ENV/LABEL | 实测 E2 | 0c5d8972…（493 B） | a18c977e… | a09bcd14…；index 变 |
| V4 仅压缩表示变 | 实测 E2/E3 | 换 diff_id | 不变 | 变；index 变 |
| V5 默认 push | 代码推断 E6 + 只读 E5 | 换 diff_id | 通常不变 | 变；index 变（多 arch） |
| V6 --preserve-digests | 代码推断 E6 + 文档<sup><a href="#ref-3">&#91;3&#93;</a></sup> | 与源一致 | 与源一致 | 与源一致（需集齐平台 manifest） |
| V7 多 arch + attestation | 代码推断 | 同 V5 | 同 V5 | 子 manifest 变；index 变；attestation 引用改写 |
| V8 源已未压缩 tar | 代码推断 | 不变 | 不变 | 不变（unchanged() no-op） |

*表 4｜变体矩阵（实测与代码推断分列：V0–V4 来自 2026-12-21 第 2 轮复跑的 E2/E3 实测，V5–V8 为代码推断）。hash 随环境可不同；V7 会改写 attestation 的 vnd.docker.reference.digest；若屏幕较窄，表格可左右滑动。*

### 实验 1（本地实测）：buildx 导出 OCI layout，再解包读 digest

buildx 的 `--output type=oci,dest=...` 写出的是一个 tar 包，dest 指向 .oci 文件（不能是已存在目录）；产出不解包就读不到里面的 index.json，所以必须先 `tar -xf`。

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
print('manifest == index.json 指向:', sh(man_bytes) == top)      # I3a
print('layer digest != diff_id :', layer['digest'] != conf['rootfs']['diff_ids'][0])  # I1
print('gunzip sha == diff_id    :', sh(unz) == conf['rootfs']['diff_ids'][0])         # I2
print('blob B / gunzip B        :', len(raw), len(unz))                              # 493 / 310784
PY
# ④ E3：按 oci.rs:178-195 的 to_tar 规则只改表示层，看 manifest digest 是否变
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

逐项翻译这段命令在验证什么：

- ① 导出：`--output type=oci,dest=/tmp/xet-exp/v0.oci` 写出 tar 包；`file v0.oci` 看到 POSIX tar archive 就对了，`dest` 指向已存在目录会报错。
- ② 解包：`tar -xf v0.oci -C x0` 打开后，`x0/index.json` 和 `x0/blobs/sha256/` 才读得到。
- ③ 读 digest：沿 index.json → manifest → config 读三层，核对 manifest 字节的 sha256 等于 index.json 指向（I3a）、压缩层 layer digest 不等于 diff_id（I1，应为 True）、gunzip 后 sha256 等于 diff_id（I2），以及 blob 493 B 与 gunzip 310784 B。
- ④ 复现 to_tar：只改 layer 的 mediaType、digest、size（必要时换 config mediaType）再序列化，digest 从 f37e980a… 变成 80387010…，diff_ids 不变[本地实测]。

### 实验 2（模拟，非 xet-core）：少量字节改动，chunk 几乎全复用但整层 sha256 必变

这段是模拟：gear-hash 是自写的内容定义分块，不是 xet-core 的真实分块算法；它只用来对照“chunk 层几乎没变”与“整层 sha256 完全变了”这两个层面。

```python
python3 - <<'PY'
import hashlib, random, tarfile, io
random.seed(0)
data = bytes(random.getrandbits(8) for _ in range(2*1024*1024))          # 2 MiB 确定性数据
v2   = data[:1000*1024] + b'\x00'*4096 + data[1000*1024+4096:]          # 中间替换 4 KB
def tarbytes(payload):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w', format=tarfile.PAX_FORMAT) as t:
        info = tarfile.TarInfo('data.bin'); info.size = len(payload)
        t.addfile(info, io.BytesIO(payload))
    return buf.getvalue()
t1, t2 = tarbytes(data), tarbytes(v2)
print('tar sha256 differ:', hashlib.sha256(t1).hexdigest() != hashlib.sha256(t2).hexdigest(),
      '| sizes:', len(t1), len(t2))
def cdc(b, avg=8192, mn=2048, mx=65536):                                   # gear-hash 模拟，非 xet-core
    MASK = avg - 1; chunks = []; i = 0
    while i < len(b):
        h = 0; j = i
        while j < len(b) and j - i < mx:
            h = ((h << 1) + b[j]) & 0xFFFFFFFF
            j += 1
            if j - i >= mn and (h & MASK) == 0: break
        chunks.append(b[i:j]); i = j
    return chunks
c1, c2 = cdc(t1), cdc(t2); s1 = set(c1)
reused = [c for c in c2 if c in s1]
print('chunks:', len(c1), len(c2), '| reused:', len(reused),
      '| ratio chunks:', round(len(reused)/len(c2)*100, 1),
      '| ratio bytes:', round(sum(map(len, reused))/sum(map(len, c2))*100, 1))
PY
```

脚本造 2 MiB 确定性数据，中间替换 4 KB 后各打成一个 PAX tar：两份 tar 各 2099200 B，sha256 必然不同。再用 gear-hash CDC（avg 8 KB、min 2 KB、max 64 KB）比较，得到 chunks 210/212、reused 209，chunk 复用率 98.6%、字节复用率 99.1%。这组数字说明 chunk 复用再高也拦不住整层 sha256 改变；它是模拟，不能用来宣称 cr.hf.co 的真实字节节省[模拟]。

### 实验 3（只读探测）：匿名 curl 核对 cr.hf.co 的层是不是未压缩 tar

全程匿名 pull token，不登录、不写入、不下载 layer 正文。tag 被重指向导致 404 时，改用记录在案的 digest 直接抓：index 是 sha256:c7fd8911…，amd64 manifest 是 sha256:d88581b6…，判据仍是层数 N/N 且 mediaType 全等。

```bash
cd /tmp/xet-exp
TAG=${TAG:-v0.34.0-x86_64-zstd}
RECORDED_INDEX=sha256:c7fd8911ee509d3bb52a91739990e3f639d5e7ce2d794e07de6aa431517110c0
TOKEN=$(curl -s "https://huggingface.co/api/registry/token?service=https%3A%2F%2Fcr.hf.co&scope=repository%3Avllm%2Fvllm%3Apull" | jq -r .token)
curl -s -D hdr-index.txt -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json' \
  "https://cr.hf.co/v2/vllm/vllm/manifests/$TAG" -o index.json
grep -i '^docker-content-digest' hdr-index.txt
# tag 被重指向或返回 404 时，改用记录在案的 index digest 直接抓：
# curl -s -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.oci.image.index.v1+json' \
#   "https://cr.hf.co/v2/vllm/vllm/manifests/$RECORDED_INDEX" -o index.json
sha256sum index.json | cut -d' ' -f1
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

这段先用匿名 token 向 huggingface.co 的 token 端点要一个只带 pull 权限的 token，再拿它去数据面 cr.hf.co 读 manifest 和 config。`docker-content-digest` 响应头是顶层 index 的 digest，`sha256sum index.json` 应该等于它（I3b，本次为 c7fd8911…，667 B）；amd64 manifest 是 d88581b6…（6329 B），config 是 ed4090fb…（46292 B）。脚本最后两行输出：40 个 layer 全是未压缩 tar、40/40 层 digest == diff_id，v0.29.0 则是 37/37；如果 tag 漂移导致 404，就用上面注释里的 $RECORDED_INDEX 或记录在案的 amd64 manifest digest 直接抓，判据不变[只读探测]。

### 写路径与 --preserve-digests：只能读固定提交的代码推演（E6，代码推断）

从客户端代码看（固定提交 d84c46eb55d7c9fabc7f35201f6fd7ef07d39441），九个关键点：

- `push.rs:329`：convert 或 preserve 二选一。
- `push.rs:546-559` 的 `image()`（逐层入口）：调 `to_tar`。
- `push.rs:639-668` 的 `layer()`：按 diff_id 做 HEAD 探针，命中跳过整层。
- `push.rs:423-430` 的 `unchanged()`（无改动就复用原字节）：仅 JSON 语义相等时保留。
- `registry.rs:315-328`：manifest digest = 提交字节 SHA-256。
- `push.rs:478-536`：重算子 manifest digest，改写 `vnd.docker.reference.digest`（被引用 digest 注解）。
- `push.rs:538-544` 的 `preserve()`：逐字节上传。
- `push.rs:396-399`：缺平台报 `cannot preserve digests ... missing locally`（缺该平台 manifest）。
- `push.rs:840-882`：三个官方单测固化这些语义[代码推断]。

本次没运行 push、注册、manifest PUT 与 --preserve-digests，匿名 pull,push 被降级为 pull，_hf/xet-token?op=write 返回 401 insufficient_scope[只读探测]。

未验证清单：

- 服务端去重、xet-core 真实分块、`/_hf/blobs` 的 created 语义。
- GC 时延、--preserve-digests 的服务端结果。
- OCI 工具链（skopeo/crane/oras/cosign/podman/K8s）兼容性实测。
- vllm/vllm 页面字段显示 56.5%（截取时间 2026-12-20 14:48:53 GMT）；公式未公开，非 HF 官方 benchmark 结论<sup><a href="#ref-16">&#91;16&#93;</a></sup>。

实验环境可参考[容器内的开发环境配置](/2026/02/08/dotfiles/)。

## 收尾：把 digest 当身份之前，先回答这三个问题

回到开头判断：digest 按 manifest 与 blob 字节算 SHA-256，chunk 数量只影响上传和存储字节数；内容改动通过改变整层字节间接换 digest，不按改动比例缩放。要不要保，只看它有没有被当身份引用、引用物能否重签。

| 先回答的问题 | 对应动作 | 不要做的事 |
|---|---|---|
| 1. 有没有东西按 digest 引用它（签名、attestation、K8s 固定部署、审计）？ | 有则先问引用物能否对现有镜像重签：能重签就重新签名、重挂 referrers 或生成新 attestation，不必 preserve；K8s 按 digest 固定部署、外部审计绑旧 digest 时重签无效，只能 --preserve-digests | 不要把 --preserve-digests 当默认开关 |
| 2. 消费者是否只按 tag 拉取，且更看重上传量？ | 不加，用默认路径拿上传与存储去重收益，并留意存储按未压缩大小计费 | 不要为了省心给所有镜像加 preserve，把 Xet 的分块去重优势扔掉 |
| 3. 你是否已经保留了 tag？ | 按 digest 拉取就必须保留 tag；GC 会删掉没有任何 tag 指向的镜像及其层，这条对任何 push 路径都一样 | 不要以为加了 preserve 就不会被回收 |

*表 5｜行动速查表（整理示意表，非实测；依据官方文档 Pushing and Pulling / Garbage Collection 小节<sup><a href="#ref-3">&#91;3&#93;</a></sup> 与 cli.py:245-249、268-272；手机可左右滑动）。*

下一步清单：

1. 先在本地用实验 1 确认自己的构建基线：buildx 导出、tar -xf 解包、四类 digest 对上号。
2. 对无写权限的公开仓库用实验 3 只读核对，看层是不是 N/N 的 digest == diff_id。
3. 在内部仓库对新镜像做一次带 tag 的最小验证。
4. 保住 tag 与显式拉开 chunk cache 分开记：pull 想省下载要设置 HF_CONTAINER_CHUNK_CACHE_BYTES（默认 0，实验性），冷 pull 会更慢、本地盘会更大<sup><a href="#ref-12">&#91;12&#93;</a></sup><sup><a href="#ref-9">&#91;9&#93;</a></sup>。

命令仍是前文那两条：`hf containers push --preserve-digests IMAGE` 与 `hf containers copy --preserve-digests IMAGE`。两者都把镜像按存进去的字节原样上传，只在「digest 被当身份引用且引用物不能重签」时用，代价是压缩层不再按 chunk 去重、改动层整层上传、pull 端要解压<sup><a href="#ref-3">&#91;3&#93;</a></sup>。

能重签就重签；不能重签时保住 digest 并接受整层上传与解压成本；没人引用 digest 时就用默认路径拿上传与存储去重收益，同时记住保留 tag 以对抗 GC（与开关无关），pull 想省下载必须显式开启实验性的 chunk cache。hf containers 默认改写 manifest 字段是有意的存储表示选择，收益和代价都写在官方文档里<sup><a href="#ref-3">&#91;3&#93;</a></sup>。

如果后续要在 CI 里预拉镜像、做 Docker sandbox，可以接着看[CI 里的 Docker sandbox 与镜像预拉](/2026/06/27/gh-aw-overview/)。

上面这套判断与代价口径全部来自官方文档与仓库源码<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-6">&#91;6&#93;</a></sup>。[一手来源]

顺便交代一条边界：hf-containers 仓库当前 0 个 open issue，没有公开踩坑 issue 可引，本文的现象描述都来自源码、只读探测与本地实验<sup><a href="#ref-8">&#91;8&#93;</a></sup>。

## 常见问题（FAQ）

**cr.hf.co 是 PyTorch、vLLM 和 Hugging Face 共同推出的 registry 吗？**
官方公共上线是 HF changelog 2026-12-04<sup><a href="#ref-14">&#91;14&#93;</a></sup>；pytorch.org 2026-12-18 的博客是三方署名的合作声明，文中明说当时镜像是从 Docker Hub 和 GitHub Container Registry 复制过去的，CI 直推还在 adding steps<sup><a href="#ref-10">&#91;10&#93;</a></sup>。HF 官方文档把 hf containers 列为推荐客户端，并链接 vllm/vllm 作为示例容器页<sup><a href="#ref-3">&#91;3&#93;</a></sup><sup><a href="#ref-16">&#91;16&#93;</a></sup>。

**digest 是按 chunk 列表算出来的吗？**
不按 chunk 列表算。manifest digest 对 manifest JSON 的原始字节算 SHA-256，layer descriptor digest 对 registry 里存的 blob 字节算 SHA-256<sup><a href="#ref-5">&#91;5&#93;</a></sup><sup><a href="#ref-7">&#91;7&#93;</a></sup><sup><a href="#ref-1">&#91;1&#93;</a></sup>；chunk 只是 Xet 传输与存储的单位，只影响上传与存储字节数<sup><a href="#ref-4">&#91;4&#93;</a></sup>。

**加了 --preserve-digests 是不是就安全了？**
不能这么理解。registry 会删除没有任何 tag 指向的镜像和层，要按 digest 拉取就必须保留 tag<sup><a href="#ref-3">&#91;3&#93;</a></sup>；多 arch 下还需要本地先集齐所有平台的 manifest，否则会报 missing locally<sup><a href="#ref-13">&#91;13&#93;</a></sup>。

**hf containers pull 一定更快或更省流量吗？**
不一定。chunk cache 默认关闭（HF_CONTAINER_CHUNK_CACHE_BYTES=0）<sup><a href="#ref-9">&#91;9&#93;</a></sup>，关着时 pull 是整层下载<sup><a href="#ref-11">&#91;11&#93;</a></sup>；pytorch.org 实测不带 cache 时 vLLM 下载 13.4 GB，比经典 registry 的 10.0 GB 多<sup><a href="#ref-10">&#91;10&#93;</a></sup>，20 GB cache 冷 pull 133.8/135.0 s，比无 cache 的 91.2/90.0 s 更慢<sup><a href="#ref-12">&#91;12&#93;</a></sup>。

**为什么不开 cache 时下载字节反而更多？**
pytorch.org 博客的解释是：Xet 自己用 LZ4 做压缩，压缩率比 gzip 轻，所以未压缩存储在不开 cache 时，传输量可能高于经典 registry<sup><a href="#ref-10">&#91;10&#93;</a></sup>。

**这个机制有官方原话吗？**
官方只给了结论和开关：hf containers stores layers uncompressed, the images it pushes get different digests than with docker push，以及 --preserve-digests 的代价<sup><a href="#ref-3">&#91;3&#93;</a></sup>。「to_tar 改写字段 → manifest 字节变 → digest 变 → index 变」这条因果链是按 OCI 规范和客户端源码推出的<sup><a href="#ref-5">&#91;5&#93;</a></sup><sup><a href="#ref-13">&#91;13&#93;</a></sup><sup><a href="#ref-1">&#91;1&#93;</a></sup>，文章按「代码推断」表述，并有本地实测 E3 与 cr.hf.co 匿名只读的 40/40、37/37 层作支撑。

**还能用 docker pull cr.hf.co/... 吗？**
能，但官方博客说会更慢：层是未压缩存储，Docker 要下更多数据，而且每层还是单连接<sup><a href="#ref-10">&#91;10&#93;</a></sup>。

## 参考资料

- <a id="ref-1"></a>&#91;1&#93; OCI image-spec config.md（DiffID 与 layer digest 的区别）: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
- <a id="ref-2"></a>&#91;2&#93; Hugging Face Xet 去重文档（CDC 约 64 KB、64 MB block）: https://huggingface.co/docs/hub/xet/deduplication
- <a id="ref-3"></a>&#91;3&#93; Hugging Face Containers 官方文档（digest 与 --preserve-digests、GC、计费、限额）: https://huggingface.co/docs/hub/containers
- <a id="ref-4"></a>&#91;4&#93; Hugging Face Xet 概览: https://huggingface.co/docs/hub/xet/index
- <a id="ref-5"></a>&#91;5&#93; 固定提交 helper/src/oci.rs（to_tar、sha256）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
- <a id="ref-6"></a>&#91;6&#93; 固定提交 src/hf_container/cli.py（--preserve-digests 帮助文案）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
- <a id="ref-7"></a>&#91;7&#93; 固定提交 helper/src/registry.rs（manifest digest = sha256(bytes)、x-xet-hash）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
- <a id="ref-8"></a>&#91;8&#93; huggingface/hf-containers 仓库（Apache-2.0）: https://github.com/huggingface/hf-containers
- <a id="ref-9"></a>&#91;9&#93; 固定提交 helper/src/xet.rs（HF_CONTAINER_CHUNK_CACHE_BYTES 默认 0）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
- <a id="ref-10"></a>&#91;10&#93; PyTorch / vLLM / Hugging Face 合作声明（pytorch.org，2026-12-18）: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
- <a id="ref-11"></a>&#91;11&#93; hf-containers PR #34：pull 默认整层下载的官方更正（2026-12-01 合入）: https://github.com/huggingface/hf-containers/pull/34
- <a id="ref-12"></a>&#91;12&#93; hf-containers PR #18：chunk cache 默认关闭与冷 pull 实测: https://github.com/huggingface/hf-containers/pull/18
- <a id="ref-13"></a>&#91;13&#93; 固定提交 helper/src/push.rs（分叉、preserve、layer 探针、单测）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
- <a id="ref-14"></a>&#91;14&#93; Hugging Face Changelog：Enable Container Repos（2026-12-04）: https://huggingface.co/changelog/enable-container-repos
- <a id="ref-15"></a>&#91;15&#93; 固定提交 README.md（2 GB/100 MB 示例、chunk cache 默认关闭）: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
- <a id="ref-16"></a>&#91;16&#93; vllm/vllm Container Repo 示例页（页面字段 56.5%）: https://huggingface.co/containers/vllm/vllm

[1]: https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md
[2]: https://huggingface.co/docs/hub/xet/deduplication
[3]: https://huggingface.co/docs/hub/containers
[4]: https://huggingface.co/docs/hub/xet/index
[5]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs
[6]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py
[7]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs
[8]: https://github.com/huggingface/hf-containers
[9]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs
[10]: https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/
[11]: https://github.com/huggingface/hf-containers/pull/34
[12]: https://github.com/huggingface/hf-containers/pull/18
[13]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs
[14]: https://huggingface.co/changelog/enable-container-repos
[15]: https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md
[16]: https://huggingface.co/containers/vllm/vllm
