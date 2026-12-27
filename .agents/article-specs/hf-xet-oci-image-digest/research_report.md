# Research Report: hf-xet-oci-image-digest

> 角色：blog-researcher（证据收割机）
> 主题：Hugging Face 的 Xet 后端 OCI 镜像仓库 `cr.hf.co` —— 为什么"只有少量 chunk 变化"仍会改变镜像 digest，以及什么时候应该保 digest。
> 访问日期：**2026-12-21**（UTC 15:39–15:45；Asia/Shanghai 2026-12-21 23:39–23:45）。文中所有 HTTP 状态码/响应头均为此日实测。
> 固定提交：`huggingface/hf-containers` @ `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`（2026-12-14）。
> 禁止事项遵守情况：未改动 `source/`；未写正文；未登录/注册账号；未 push；未拉取大镜像（仅 HEAD/GET manifest 与 46 KB 的 image config blob）。

---

## 0. 一句话结论（写作必须以此为准）

**镜像 digest 与"chunk 变了多少"没有直接关系。** digest 是"某个字节序列的 SHA-256"：
`manifest digest = sha256(manifest JSON 的原始字节)`，`layer descriptor digest = sha256(该层在 registry 里存储的 blob 字节)`。
`hf containers` 为了 Xet 分块去重，把层**以未压缩 tar 原样存储**（并改写 manifest 的 mediaType / size / digest 字段为 `diff_id`），因此 manifest 的**字节**被改写 → manifest digest 必变 → 上层 index digest 跟着变。**这是"存储表示换了"，不是"chunk 变化导致 digest 变"**。
当 digest 被外部系统引用来做身份（cosign/签名、K8s 按 digest 固定部署、跨 registry copy 后仍引用源 digest）时，必须 `--preserve-digests`（代价：压缩层不再按 chunk 去重，改动的层要整层上传，pull 端要解压）。

证据等级划分：本报告用 **[代码观察]** / **[一手公开声明]** / **[本地实测]** / **[推断]** / **[未验证]** 标注。

---

## 1. 原始素材提炼与元数据 (Source Transcripts & Metadata)

### 1.1 三个起点来源的"实际关系"核验（硬要求 #1）

先给结论，再给原话：

- **`https://huggingface.co/docs/hub/containers`** 是 Hugging Face 官方文档里 "Container Repos" 这一功能的说明页；页面**把 `https://huggingface.co/containers/vllm/vllm` 当作"官方示例镜像页"链接**，**并把 `https://github.com/huggingface/hf-containers` 称为推荐客户端**的仓库。
- **`https://huggingface.co/containers/vllm/vllm`** 是 Hub 上的**一个 Container Repo（org = `vllm`）**的展示页，不是文档，也不是客户端仓库。它的描述自称 "Official vLLM image..."，存储显示 `xet`。
- **`https://github.com/huggingface/hf-containers`** 是 **`hf` CLI 的扩展客户端**（Python CLI 驱动 docker + Rust helper 走 Xet），Apache-2.0，2026-10-05 创建，最新提交 2026-12-14。
- **三者之间不存在"PyTorch/vLLM 联合发布"含义。** 三者关系是：文档（HF 写的）→ 引用示例镜像页（vllm 组织命名空间下的仓库）→ 推荐客户端仓库（HF 维护）。
- **唯一一手"PyTorch + vLLM 与 HF 合作"的公开声明**是 **pytorch.org 博客**（2026-12-18，署名 "By PyTorch, vLLM and Hugging Face - With Huy Do (PyTorch Maintainer), Andrey Talman (PyTorch Maintainer), Kevin Luu (vLLM Maintainer), Simon Mo (vLLM Maintainer)"），且该文自述当时镜像是**从 Docker Hub / GHCR 复制过去的**、CI 直推是 "adding steps"（未来时）。**写作不得把这说成"PyTorch/vLLM 联合出品的 registry"或"三方联合发布 cr.hf.co"。**

**核验记录（URL / 最终 URL / HTTP 状态 / 访问日期 / 原话）**

| # | URL | 最终 URL（重定向后） | HTTP | 访问日期 | 原话（逐字） |
|---|-----|----------------------|------|----------|--------------|
| S1 | `https://huggingface.co/docs/hub/containers` | 同左（0 redirect） | 200 | 2026-12-21 | "Container Repos are a repo type on the Hugging Face Hub for Docker and other OCI images, served by the Hugging Face container registry, `cr.hf.co`, and powered by the [Xet](./xet/index) storage backend." |
| S1b | 同上（`.md` 版本 L60） | `https://huggingface.co/docs/hub/containers.md`（200） | 200 | 2026-12-21 | "As an example, see the [official vLLM container page](https://huggingface.co/containers/vllm/vllm)." |
| S1c | 同上（`.md` L66） | — | 200 | 2026-12-21 | "[`hf containers`](https://github.com/huggingface/hf-containers), an extension of the `hf` CLI, is the recommended client. It stores layers uncompressed on [Xet](./xet/index): a push only uploads the parts of each layer that changed since the previous version, and a pull downloads layers over many connections and unpacks them as they arrive, with nothing to decompress." |
| S2 | `https://huggingface.co/containers/vllm/vllm` | 同左（0 redirect） | 200 | 2026-12-21 | 页面 Description（HTML meta/JSON 中）："Official vLLM image for NVIDIA GPUs (CUDA). High-throughput LLM inference with an OpenAI-compatible server. Nightly and release builds for x86_64 and aarch64." |
| S2b | 同上（页面字段） | — | 200 | 2026-12-21 | Storage: `xet`；`Xet deduplication` 值 `56.5%`，其 `title="Bytes saved by Xet chunk deduplication, as of Sun, 20 Dec 2026 14:48:53 GMT"`；`Total size 6.1 TB`；"Last pushed 17 days ago"（`title="Fri, 04 Dec 2026 07:30:26 GMT"`） |
| S2c | `https://huggingface.co/api/containers/vllm/vllm` | 同左 | 200 | 2026-12-21 | `{"_id":"6b0d42b9fd3b99c8a4190e13","id":"vllm/vllm","author":"vllm","private":false,...,"createdAt":"2026-11-30T09:32:41.000Z","updatedAt":"2026-12-04T19:44:05.485Z","size":6097020703436,"totalFiles":8025,"repoType":"container"}` |
| S3 | `https://github.com/huggingface/hf-containers` | 同左（0 redirect） | 200 | 2026-12-21 | README 第 3–4 行："Fast build, push, pull and run of container images on the Hugging Face registry (`cr.hf.co`), as an [`hf` CLI extension](...)." |
| S3b | `https://github.com/huggingface/hf-container` | `https://github.com/huggingface/hf-containers`（1 redirect） | 200 | 2026-12-21 | 旧仓库名 301 重定向到新名（历史：`hf image` → `hf container` → `hf containers`，见 PR #38/#45 与 README L30–35） |
| S4 | `https://huggingface.co/changelog/enable-container-repos` | 同左 | 200 | 2026-12-21 | 日期 "Dec 4, 26"；"Container Repos host Docker and other OCI images on the Hub, next to your models, datasets, and Spaces, and are served from the `cr.hf.co` registry." |
| S5 | `https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/` | 同左 | 200 | 2026-12-21 | 署名/日期（HTML 实测）："By PyTorch, vLLM and Hugging Face - With Huy Do (PyTorch Maintainer), Andrey Talman (PyTorch Maintainer), Kevin Luu (vLLM Maintainer), Simon Mo (vLLM Maintainer) December 18, 2026"；"PyTorch and vLLM are partnering with Hugging Face on the release of the Hugging Face Xet-optimized container registry, `cr.hf.co`, which is now available to all."；"For now, the images are copied from Docker Hub and GitHub Container Registry." |
| S6 | `https://huggingface.co/docs/hub/xet/deduplication` | 同左 | 200 | 2026-12-21 | "Xet-enabled repositories utilize [content-defined chunking (CDC)](...) to deduplicate on the level of bytes (~64KB of data, also referred to as a \"chunk\")." / "Duplicate chunks are skipped entirely. New chunks are grouped into 64 MB blocks and uploaded." |
| S7 | `https://huggingface.co/docs/hub/xet/index` | 同左 | 200 | 2026-12-21 | "It enables chunk-level deduplication, smaller uploads, and faster downloads than Git LFS." |
| S8 | `https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md` | 同左 | 200 | 2026-12-21 | L28："A layer DiffID is the digest over the layer's uncompressed tar archive and serialized in the descriptor digest format"；L31 NOTE："Do not confuse DiffIDs with [layer digests](manifest.md#image-manifest-property-descriptions), often referenced in the manifest, which are digests over compressed or uncompressed content." |
| S9 | `https://raw.githubusercontent.com/opencontainers/image-spec/main/media-types.md` | 同左 | 200 | 2026-12-21 | L10–12：`application/vnd.oci.image.layer.v1.tar`（未压缩 tar）/ `...tar+gzip` / `...tar+zstd` |
| S10 | `https://api.github.com/repos/huggingface/hf-containers` | 同左 | 200 | 2026-12-21 | `has_issues: true, open_issues_count: 0, stargazers_count: 24, forks_count: 5, created_at: 2026-10-05T08:46:30Z, pushed_at: 2026-12-14T13:46:20Z, license: Apache-2.0` |

**关于域名（硬要求，来自题目）**：注册表是 **`cr.hf.co`**。实测 `https://cr.hf.org/v2/` 在本环境 TLS 握手失败（`curl: (35) ... unexpected eof while reading`），且 **S1/S3/S4/S5 全部只写 `cr.hf.co`**。`huggingface.co` 是 Hub 控制面（仓库创建、token 端点 `/api/registry/token`、仓库元数据 `/api/containers/<owner>/<name>`），**不是 OCI 数据面**：实测 `https://huggingface.co/v2/` 返回 401 且非 registry 协议响应。

**时间线（一手时间戳）**
- 2026-10-05：`hf-containers` 仓库创建 / PR #1 合入（`hf image` 首版）。
- 2026-11-13：`pytorch/pytorch-nightly` container repo 创建（`createdAt 2026-11-13T02:54:49Z`）。
- 2026-11-30：`vllm/vllm` container repo 创建（`createdAt 2026-11-30T09:32:41Z`）。
- 2026-12-04：HF Changelog "Enable Container Repos"（公共上线，需在设置里手动开启）。
- 2026-12-18：pytorch.org 博客（PyTorch / vLLM / HF 署名）。
- 2026-12-14：`hf-containers` 最新提交（本报告固定 SHA）。

### 1.2 官方文档里与 digest 直接相关的原话（`containers.md`，行号按 `.md` 原文）

- L80：「Because `hf containers` stores layers uncompressed, the images it pushes get different digests than with `docker push`. To keep the `docker push` digests, for signatures or deployments pinned by digest, use `hf containers push --preserve-digests`. It is slower: a changed layer is then uploaded in full, and pulls decompress it, as with `docker push`.」
- L93（copy）：「To optimize for Xet deduplication, layers are stored uncompressed, like with `hf containers push`: the copy gets different digests than its source. To keep the source's digests, use `--preserve-digests`.」
- L222：「Each repository counts a layer once, however many tags and images use it, at the size it was pushed: compressed with `docker push` and other OCI clients, uncompressed with `hf containers`.」
- L224–227：「To see the **trade-off between compression and Xet deduplication**, say you rebuild a 2 GB layer after updating 100 MB of dependencies. — With `docker push`, the compressed layer takes up less storage, but Docker uploads the whole rebuilt layer because its digest has changed. — With `hf containers push`, Xet can recognize unchanged chunks in the uncompressed layer. If it can reuse the other 1.9 GB, you upload roughly 100 MB. The rebuilt layer counts as 2 GB toward your organization's storage.」
- L211（GC）：「The registry deletes images that no tag points to anymore, directly or through a multi-arch image, such as the previous `latest` after a new push. It also deletes the layers that no remaining image uses. To keep pulling an image by digest, keep a tag on it.」
- L18（工具兼容）：「**A standard registry**: Docker, Podman, containerd and Kubernetes, crane, skopeo, ORAS, Helm and cosign work as they are, with multi-arch images and referrers (signatures, SBOMs and other artifacts attached to an image).」
- L19：「**Faster with `hf containers`**: the Hub's own client uploads only the parts of a layer that changed since the previous version, and pulls layers straight from Xet with nothing to decompress.」
- L54：「Create the repository before pushing: a push to a missing one fails with `NAME_UNKNOWN`.」
- L216–218：「Layers up to 100 GB, manifests up to 4 MiB. / Tag lists can take a few seconds to show a new tag. / Pulls count toward your Hub rate limits as resolver requests: log in so they count against your account rather than your IP address.」

### 1.3 动机（MOTIVATION）——每条都是可核验公开原话

| 动机 | 等级 | 原话 + 出处 |
|------|------|-------------|
| 分块去重（内容定义分块，~64 KB chunk，重复块跳过，新块聚成 64 MB block 上传） | 一手公开声明 | 「Only new chunks not already present in Xet storage are kept after chunking, everything else is discarded.」「New chunks are grouped into 64 MB blocks and uploaded.」— https://huggingface.co/docs/hub/xet/deduplication (200, 2026-12-21) |
| 上传/存储/速度三件事 | 一手公开声明 | 「It enables chunk-level deduplication, smaller uploads, and faster downloads than Git LFS.」— https://huggingface.co/docs/hub/xet/index (200) |
| 为什么必须未压缩存储 | 一手公开声明 | 「For this to work, layers are stored uncompressed. Gzip mixes the bytes so much that two almost identical layers look totally different after compression. Xet compresses the chunks itself, after removing the duplicates.」— pytorch.org 博客 (200, 2026-12-18) |
| 经典 registry 的痛点 | 一手公开声明 | 「For them, a layer is either exactly the same as before, or it is completely new. ... Then the full layer is uploaded, stored and downloaded again.」— pytorch.org 博客 |
| 与模型同一套权限/token、存储计费合一、GC 自动清理、CDN egress | 一手公开声明 | 文档 L12–19 "Why Host Containers on the Hub"（"Next to the rest of your work" / "On your Hub storage" / "Served by the Hub's CDN" / "Cleaned up for you"）— https://huggingface.co/docs/hub/containers |
| push 端 chunk 去重收益（2 GB 层改 100 MB → 上传约 100 MB） | 一手公开声明 | 文档 L227（上行）；README L40（"Rebuilding a 2 GB layer that changed by 100 MB uploads ~100 MB."） |
| pull 端"只下变化的 chunk" | 一手公开声明，**有条件** | 仅当 `HF_CONTAINER_CHUNK_CACHE_BYTES` 打开；默认关闭（README L41、L114；PR #34 更正说明；pytorch.org 博客 "The `hf containers` extension also has a local chunk cache. It is still experimental and off by default."） |
| "在 Xet 里被跳过的是 chunk，但 digest 按整层算"的解耦 | **[推断]**（由代码 + OCI 规范推出，无公开原话直接这么说） | 见第 5 节 `to_tar` / `layer()` / `put_manifest` |
| "至少 4x 快""SGLang 66.5s vs 121.2s"等社交媒体数字 | **[未验证]**，禁止当事实引用 | 仅出现在第三方聚合站/社媒转录，HF 官方文档与 changelog 均无此数字；本报告未取得可核验原帖 |

### 1.4 文档/博客里唯一带具体数字的公开 benchmark（**均为一手**，可引用但须署名）

1. **pytorch.org 博客（2026-12-18）**，push 侧（6 个连续 nightly 写入空仓库，对比"同样镜像给经典 registry 的 gzip 层"，两边都按压缩字节计）：
   - 「Uploaded for each new nightly：PyTorch (cuda13.4-cudnn9-devel) 5.3 GB instead of 14.2 GB (−62%)；vLLM 6.2 GB instead of 9.8 GB (−36%)」
   - 「Stored for six nightlies：PyTorch 33.2 GB instead of 85.0 GB (−61%)；vLLM 37.9 GB instead of 58.9 GB (−36%)」
   - pull 侧：「on a laptop with a home fiber connection, pulling a PyTorch nightly (CUDA 13.5, devel) took 9.6 minutes with `docker pull` from GitHub Container Registry, and less than 3 minutes with `hf containers pull`.」
   - pull 侧（含 chunk cache）：「Downloaded for each new nightly：Classic registry (docker pull) PyTorch 10.2 GB / vLLM 10.0 GB；hf containers pull 10.0 GB / 13.4 GB；hf containers pull with the chunk cache 7.8 GB (−24%) / 7.2 GB (−28%)」→ **注意：不带 cache 时 vLLM 反而比经典 registry 多下 3.4 GB**；文中解释「Without the cache, the download size is about the same as a classic registry, a bit more for vLLM because Xet's compression (LZ4) is lighter than gzip.」
   - 本地磁盘代价：「Local disk after all the pulls：Classic registry PyTorch 114 GB / vLLM 211 GB；hf containers pull 139 GB / 305 GB；hf containers pull with the chunk cache 193 GB / 405 GB」
2. **`hf-containers` PR #18（2026-11-03，已合入，标题 `perf(helper): chunk cache off by default`）**，冷 pull（g6.4xlarge, instance-store NVMe ~450-500 MB/s, containerd 2.4.2，各两次）：
   - 「chunk cache (20 GB)：gradio (2.6 GB) 10.3 s / 13.0 s；vllm (23.7 GB) 133.8 s / 135.0 s」
   - 「no chunk cache：gradio 10.3 s / 10.2 s；vllm 91.2 s / 90.0 s」
   - 「the vllm runs come from two back-to-back sessions, and a plain `ctr pull` measured in both took 99-126 s and 94-123 s.」
3. **`hf-containers` PR #34（2026-12-01，已合入，标题 `docs: a pull downloads whole layers unless the chunk cache is set`）**——**官方自我更正**：
   - 「The README said pulling a rebuilt layer over the previous version downloads only what changed. That holds only with `HF_IMAGE_CHUNK_CACHE_BYTES` set, which is off by default: a pull downloads each layer it lacks in full.」

---

## 2. 真实目录树与代码配置 (Target Codebase Trees & Configurations)

### 2.1 仓库目录树（固定提交 `d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`）

```
hf-containers/
├── .github/dependabot.yml, workflows/{ci.yml,release.yml}
├── README.md                      (8.9K, 关键原话出处)
├── pyproject.toml, uv.lock
├── helper/                        (Rust: hf-container-helper)
│   ├── Cargo.toml, Cargo.lock, Dockerfile, rustfmt.toml
│   └── src/{lib,main,op,oci,registry,auth,xet,push,pull,gateway,containerd,reference,progress,util}.rs
├── scripts/{dev-install.sh, helper-image.sh, kaniko-image.sh, release.sh}
├── src/hf_container/{__init__,_pin,cli,docker,helper,job,native,progress,reference}.py
└── tests/{test_cli,test_docker,test_helper,test_job,test_native,test_progress,test_reference}.py
```
Rust 行数：`push.rs` 1375、`registry.rs` 925、`pull.rs` 772、`gateway.rs` 584、`auth.rs` 556、`op.rs` 516、`oci.rs` 430、`containerd.rs` 390、`xet.rs` 297、`reference.rs` 250、`progress.rs` 193、`main.rs` 143、`util.rs` 48、`lib.rs` 15。
Python：`cli.py` 506、`helper.py` 281、`docker.py` 247、`progress.py` 244、`job.py` 200、`native.py` 152、`reference.py` 67。

### 2.2 核心代码（路径 + 行号 + 原样片段）

**(a) digest 的定义：SHA-256，无规范化** — `helper/src/oci.rs:19-27`
```rust
pub fn sha256(data: &[u8]) -> String {
    format!("sha256:{}", hex::encode(Sha256::digest(data)))
}

/// `sha256:` and 64 lowercase hex digits: the only digest form read from a registry or a layout.
pub fn is_digest(d: &str) -> bool {
    d.strip_prefix("sha256:")
        .is_some_and(|h| h.len() == 64 && h.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
}
```

**(b) "为什么 digest 变"的根：`Manifest::to_tar()` 改写层的 mediaType / digest / size** — `helper/src/oci.rs:178-195`
```rust
impl Manifest {
    /// Sets the layers to their tar (digest = diff_id, the given sizes), with OCI media types.
    pub fn to_tar(&mut self, diffs: &[String], sizes: Vec<u64>) {
        for ((l, diff), size) in self.layers.iter_mut().zip(diffs).zip(sizes) {
            if is_layer(&l.media_type) {
                l.media_type = OCI_LAYER_TAR.into();   // application/vnd.oci.image.layer.v1.tar
                l.digest = diff.clone();               // 层 descriptor 的 digest 被换成 config 的 diff_id
            }
            l.size = size;                             // 未压缩 tar 的字节数
            if let Some(a) = l.annotations.as_mut() {
                a.retain(|k, _| !k.starts_with("containerd.io/"));
            }
        }
        if self.config.media_type == DOCKER_CONFIG {
            self.config.media_type = OCI_CONFIG.into(); // docker config → OCI config
        }
        self.media_type = Some(OCI_MANIFEST.into());     // docker manifest → OCI manifest
    }
}
```

**(c) 默认 push 走 `convert()`；`--preserve-digests` 走 `preserve()`（原样字节）** — `helper/src/push.rs:1-4, 34-40, 328-329, 538-544`
```rust
// push.rs:1-4 (文件头)
//! Push an image already built: layers are stored as their uncompressed tar (digest = diff_id), so
//! Xet deduplicates them chunk by chunk. A layer the registry already has (probed by diff_id) is
//! never read; a new one is decompressed once and only its new chunks are uploaded. With
//! `preserve_digests`, blobs and manifests are pushed byte for byte instead.

// push.rs:34-40
pub struct PushOpts {
    pub image: ImageRef,
    pub token: Option<String>,
    pub from: Origin,
    /// Pushes blobs and manifests as stored (same digests as `docker push`), without tar conversion.
    pub preserve_digests: bool,
}

// push.rs:329
let planned = if opts.preserve_digests { ctx.preserve().await } else { ctx.convert().await };

// push.rs:538-544
/// The image as stored: every blob and manifest byte for byte.
async fn preserve(&self) -> anyhow::Result<Plan> {
    let (plan, blobs) = Plan::verbatim(self.source).await?;
    let uploads = blobs.iter().map(|d| self.raw_blob(d, oci::is_layer(&d.media_type)));
    futures::future::try_join_all(uploads).await?;
    Ok(plan)
}
```

**(d) "转换前后 JSON 语义相同则保留原字节"（no-op 不改 digest）** — `helper/src/push.rs:423-430`
```rust
/// `original` when `converted` is the same JSON document, so a no-op conversion keeps the digest.
fn unchanged(original: &Bytes, converted: Vec<u8>) -> Bytes {
    let parse = |b: &[u8]| serde_json::from_slice::<serde_json::Value>(b).ok();
    match (parse(original), parse(&converted)) {
        (Some(a), Some(b)) if a == b => original.clone(),
        _ => converted.into(),
    }
}
```

**(e) 单镜像转换：先按 diff_ids 顺序处理层，再 `to_tar`** — `helper/src/push.rs:546-559`
```rust
/// Uploads an image manifest's config and layers; returns the manifest with tar layers.
async fn image(&self, bytes: &Bytes) -> anyhow::Result<(String, Bytes)> {
    let mut m: Manifest = serde_json::from_slice(bytes).context("invalid image manifest")?;
    let config = self.source.read_all(&m.config.digest, m.config.size).await?;
    let diffs = diff_ids(&config)?;
    if diffs.len() != m.layers.len() {
        bail!("the config lists {} layers, the manifest {}", diffs.len(), m.layers.len());
    }
    self.small_blob(&m.config.digest, config).await?;
    let sizes = m.layers.iter().zip(&diffs).map(|(l, d)| self.layer(l, d));
    let sizes = futures::future::try_join_all(sizes).await?;
    m.to_tar(&diffs, sizes);
    Ok((oci::OCI_MANIFEST.into(), Plan::unchanged(bytes, serde_json::to_vec(&m)?)))
}
```

**(f) 整层级去重探针：`HEAD /blobs/<diff_id>` 命中就完全不读本地层** — `helper/src/push.rs:639-668`
```rust
/// Returns the uploaded (or already present) tar size of a layer.
async fn layer(&self, layer: &Descriptor, diff_id: &str) -> anyhow::Result<u64> {
    if !oci::is_layer(&layer.media_type) {
        return self.raw_blob(layer, false).await;
    }
    self.once(diff_id, || async {
        let progress = self.moved.layer(diff_id, layer.size);
        let _transfer = self.transfers.acquire().await?;
        if let Some(existing) = self.registry.blob(diff_id).await? {
            progress.state("exists");
            self.moved.add(layer.size);
            self.totals.lock().await.existing += layer.size;
            return existing.size.with_context(|| format!("the registry gave no size for layer {diff_id}"));
        }
        progress.state("uploading");
        let p = &progress;
        let (digest, size, done) = restarted(Some(p), || async move {
            let stream = self.source.read(&layer.digest, layer.size).await?;
            decode_into(stream, self.uploader.file(diff_id)?, p).await
        })
        .await?;
        if digest != diff_id {
            bail!("layer {} decompresses to {digest}, the config says {diff_id}", layer.digest);
        }
        ...
```

**(g) 解压 + 边解压边算未压缩 tar 的 sha256（= diff_id），并直接写进 Xet 上传流** — `helper/src/push.rs:671-736`（节选 680-707）
```rust
/// Decompresses a layer (gzip, zstd or plain tar, by magic) into an upload, hashing the tar.
let decoder = tokio::task::spawn_blocking(move || -> anyhow::Result<(String, u64)> {
    ...
    let mut decoded: Box<dyn Read> = match Compression::sniff(head) {
        Compression::Gzip => Box::new(flate2::read::MultiGzDecoder::new(chained)),
        Compression::Zstd => Box::new(zstd::Decoder::new(chained)?),
        Compression::None => Box::new(chained),
    };
    let mut hasher = Sha256::new();
    ...
    Ok((format!("sha256:{}", hex::encode(hasher.finalize())), size))
});
```
上传接口调用处：`helper/src/xet.rs:152-172`（`start_clean(Some(name.into()), None, Sha256Policy::Skip)` → `cleaner.add_data_from_bytes(b)` → `cleaner.finish()` 返回 `info.hash`（即 `x-xet-hash`）与 `metrics.new_bytes`）。

**(h) Xet chunk 参数（只在 Xet 存储层，不参与 digest 计算）** — `helper/src/xet.rs:34-37, 51-63`
```rust
/// Concurrent xorb uploads.
const UPLOAD_CONCURRENCY: usize = 8;
/// Dedup's target chunks per file range (xet-core: 8): fewer, larger fetches on pulls.
const MIN_CHUNKS_PER_RANGE: usize = 64;
...
fn context() -> anyhow::Result<XetContext> {
    let mut config = XetConfig::new();
    ...
    if std::env::var_os("HF_XET_DEDUPLICATION_MIN_N_CHUNKS_PER_RANGE").is_none() {
        config = config.with_config("deduplication.min_n_chunks_per_range", MIN_CHUNKS_PER_RANGE)?;
    }
    XetContext::with_config(config).context("failed to build the xet context")
}
```
上报"Xet 省了多少"：`helper/src/xet.rs:179-194`（`Sent { bytes, total, deduplicated }`，来自 `session.finalize()` 的 `total_bytes_uploaded / total_bytes / deduped_bytes`）；JSON 摘要见 `push.rs:354-363`。

**(i) registry 协议侧：manifest 的 digest = 提交字节的 sha256；读回时强校验** — `helper/src/registry.rs:279-328, 350-362`
```rust
// registry.rs:315-319 (fetch_manifest)
let digest = sha256(&bytes);
// Tags have no `:`: anything else is a digest, and only a matching sha256 one is accepted.
if reference.contains(':') && reference != digest {
    bail!("manifest {reference} has digest {digest}");
}

// registry.rs:323-328 (put_manifest)
pub async fn put_manifest(&self, reference: &str, bytes: &Bytes, media_type: &str) -> anyhow::Result<String> {
    let url = self.url(&format!("/manifests/{reference}"));
    let resp = self.send(|c| c.put(&url).header(header::CONTENT_TYPE, media_type).body(bytes.clone())).await?;
    self.checked(resp, "manifest push").await?;
    Ok(sha256(bytes))
}

// registry.rs:350-362 (blob HEAD：大小 + cr.hf.co 特有的 Xet hash)
/// `HEAD` of a blob: its size and, on the Hugging Face registry, its Xet hash.
pub async fn blob(&self, digest: &str) -> anyhow::Result<Option<BlobInfo>> {
    ...
    let xet_hash = h.get("x-xet-hash").and_then(|v| v.to_str().ok()).map(str::to_string);
    Ok(Some(BlobInfo { size, xet_hash }))
}
```
Xet 传输的注册与 CAS token 端点：`registry.rs:385-420`（`GET /_hf/xet-token?op=read|write` → `CasToken { cas_url, access_token, exp }`；`POST /_hf/blobs` 注册 `{ digest, xet_hash, size }`，每 500 条一批）。

**(j) `cr.hf.co` 的认证边界与 token 端点** — `helper/src/auth.rs:15-18, 137-157`
```rust
/// The registry that gets the HF token without being listed in `HF_CONTAINER_TOKEN_REGISTRIES`.
pub(crate) const HF_REGISTRY: &str = "https://cr.hf.co";
/// The only realm `HF_REGISTRY` gets the HF token sent to.
const HF_REALM: &str = "https://huggingface.co/api/registry/token";
...
fn withheld(&self, realm: &str) -> Option<String> { ... 
    Credential::Hf { .. } if self.base == HF_REGISTRY => {
        (realm != HF_REALM).then(|| format!("{realm} is not the Hub's token endpoint"))
    }
```
scope 生成：`registry.rs:155-161`（`let actions = if push { "pull,push" } else { "pull" }; scope: format!("repository:{}:{actions}", r.repo)`）。

**(k) pull 侧：层从 Xet 取（有 `x-xet-hash` 就走 Xet，否则回退 registry 普通下载）** — `helper/src/pull.rs:263-277, 458-475`
```rust
/// A layer's bytes: from Xet when the registry stores it there, else from the registry.
async fn layer_stream(registry: &Registry, downloader: &Downloader, layer: &Descriptor, info: BlobInfo)
    -> anyhow::Result<futures::stream::BoxStream<'static, anyhow::Result<Bytes>>> {
    match info.xet_hash {
        Some(h) => Ok(xet_stream(downloader.stream(&h, layer.size).await?).boxed()),
        None => { let resp = registry.download(&layer.digest).await?; Ok(resp.bytes_stream().map(...).boxed()) }
    }
}
```
chunk cache 默认关闭：`xet.rs:82-92`（`HF_CONTAINER_CHUNK_CACHE_BYTES` 解析为 0 时 `Self::drop_chunk_cache(dir)`）。

**(l) 本地 build 入口（BuildKit 推入 loopback 伪装 registry，层再流转到 Xet）** — `helper/src/gateway.rs:1-7, 110-113`
```rust
//! The build endpoint BuildKit pushes into, served by the helper on loopback of BuildKit's network:
//! blobs stream straight to Xet, in one upload session committed and registered at once right
//! before the manifest that needs them. A blob the registry already has answers `HEAD` with 200,
//! so the pusher never reads it.
```

**(m) CLI 侧 `--preserve-digests` 的对外承诺** — `src/hf_container/cli.py:245-249, 268-272, 280-287`
```python
@click.option(
    "--preserve-digests",
    is_flag=True,
    help="Push blobs and manifests as stored: digests match `docker push`, compressed layers don't dedupe.",
)
...
"""Copy an image from any registry to IMAGE, every platform, without Docker.
...
Layers are converted to tar as `push` does; --preserve-digests keeps the source's digests.
"""
```

**(n) 客户端硬依赖：containerd image store** — `src/hf_container/docker.py:31, 40-47`
```python
"""Requires the containerd image store (Docker 29 default for new installs)."""
...
containerd_store = any(len(kv) > 1 and "snapshotter" in kv[1] for kv in info.get("DriverStatus") or [])
if not (containerd_store and cd.get("Address")):
    raise ...
        "Docker is not using the containerd image store; enable it "
        '(`"features": {"containerd-snapshotter": true}` in daemon.json)'
```

**(o) 单测固化了上述语义** — `helper/src/push.rs:840-882`
- `fn a_compressed_layer_is_rewritten_as_tar()`（L841-859）：断言 `layers[0]` 从 `application/vnd.docker.image.rootfs.diff.tar.gzip` + gz digest 变成 `OCI_LAYER_TAR` + `diff`，config mediaType 变 `OCI_CONFIG`。
- `async fn preserve_digests_pushes_every_manifest_as_stored()`（L862-873）：`Plan::verbatim` 保留原始 manifest bytes（DOCKER_MANIFEST 原样）。
- `async fn preserve_digests_refuses_an_index_with_a_missing_manifest()`（L876-882）：缺平台 manifest 时报错 `missing locally`（生产提示见 push.rs:396-399：「cannot preserve digests: manifest ... of the index is missing locally; pull every platform first ...」）。

### 2.3 代码观察 vs 推断（硬要求 #2 要求明确分栏）

| 类型 | 内容 |
|------|------|
| **[代码观察]** | `sha256()` 就是原始字节的 SHA-256（oci.rs:19-21）；manifest 读回/写入的 digest 就是 `sha256(bytes)`（registry.rs:315, 327）。 |
| **[代码观察]** | 默认 push 把每层改写为 `application/vnd.oci.image.layer.v1.tar`，descriptor digest 换成 config 的 `diff_id`、size 换成未压缩 tar 大小（oci.rs:180-195；push.rs:555-557）。 |
| **[代码观察]** | `diff_id` 由解码后的字节流现场算 SHA-256（push.rs:691-706），且与 config 声明不符会直接 bail（push.rs:660-662）。 |
| **[代码观察]** | `--preserve-digests` 走 `Plan::verbatim`/`raw_blob`，字节原样上传（push.rs:538-544, 576-602）。 |
| **[代码观察]** | 若转换前后 JSON 语义相等，则复用原 manifest 字节（push.rs:423-430）→ no-op 不改 digest。 |
| **[代码观察]** | 多 arch：子 manifest digest 重算后，attestation 的 `vnd.docker.reference.digest` 注解也被改写成新 digest（push.rs:503, 518-522）。 |
| **[代码观察]** | 整层级去重：HEAD `/blobs/<diff_id>` 200 即跳过读取（push.rs:647-652）；chunk 级去重在 xet-core 上传会话内（xet.rs:152-183）。 |
| **[代码观察]** | digest 与 Xet chunk 大小/数量无任何代码路径关联；`MIN_CHUNKS_PER_RANGE`、`Sha256Policy::Skip` 只影响传输/去重（xet.rs:37, 51-63, 155）。 |
| **[推断]** | 因此"digest 变"的充分必要原因是 manifest/层 blob 的**字节表示**改变（压缩 vs 未压缩、mediaType 字段、digest/size 字段、docker↔oci 类型），与"chunk 改了几个"只是同一场景下同时发生的两件事。 |
| **[推断]** | 任何中间层字节变化都会向上传导：子 manifest 字节变 → 子 digest 变 → index 的 manifests[].digest 变 → index digest 变；对 tag push，客户端打印的是顶层 digest（push.rs:353 → registry.rs:327）。 |
| **[推断]** | 对 `--preserve-digests`，若源镜像本身就是未压缩 OCI tar（例如先前由 `hf containers` 推过的镜像），转换等于 no-op，digest 天然一致（push.rs:423-430）。 |

---

## 3. 踩坑经验与竞品对比 (Community Caveats & Benchmarks)

### 3.1 社区/仓库层面的"未爆雷"事实
- `huggingface/hf-containers`：**0 个 open issue**（`has_issues:true, open_issues_count:0`），GitHub API 列出的 58 条全部是已合入 PR（最近一条 2026-12-14）。**没有公开的踩坑 issue 可引**——这是一条"边界"，不要编造社区抱怨。
- 没有找到 HF 官方博客讲 containers（`/blog/containers`、`/blog/xet-containers` 等 5 个候选 slug 均 404）；官方口径 = `docs/hub/containers` + 2026-12-04 changelog，合作方口径 = pytorch.org 2026-12-18 博客。
- 搜索引擎返回的多个第三方站点（tokenstrom / whatchanged.fyi / nowucca / automater 等）是**二手/AI 聚合内容**，不应当作一手来源引用。

### 3.2 真实边界与"什么时候不要用"（全部有出处）

| 边界 | 依据（原话/代码） |
|------|-------------------|
| **默认 push 会改 digest** | 文档 L80；README L51；`to_tar()`（oci.rs:180-195）。 |
| **`--preserve-digests` 有代价**：改动层整层上传、pull 要解压、压缩层不按 chunk 去重 | 文档 L80；README L52-54；cli.py:248 help "compressed layers don't dedupe"。 |
| **`--preserve-digests` 需要本地有全部平台的 manifest** | push.rs:396-399 错误文案；单测 L876-882。 |
| **`--preserve-digests` 仍不能对抗 GC**：无 tag 指向的镜像会被删，按 digest 拉需要留着 tag | 文档 L211「To keep pulling an image by digest, keep a tag on it.」 |
| **默认 pull 不会只下变化 chunk**：chunk cache 默认关；关着时每个缺的层整层下 | README L41；xet.rs:82-92；PR #34；PR #18 实测 vllm 冷 pull 无 cache 91.2s/90.0s vs 有 cache 133.8s/135.0s（cache 让冷 pull 更慢）。 |
| **未压缩存储更占存储/更占本地盘**：计费按推送时大小（hf containers 按未压缩算） | 文档 L222、L227；pytorch.org 博客磁盘表 114/139/193 GB、211/305/405 GB。 |
| **不带 chunk cache 的 pull，线上字节数可能比经典 registry 更多**（vLLM 13.4 GB vs 10.0 GB，因 Xet 用 LZ4 而非 gzip） | pytorch.org 博客原文（见 1.4）。 |
| **`docker pull cr.hf.co/...` 更慢**：未压缩层 + 每层单连接 | pytorch.org 博客「`docker pull cr.hf.co/...` also works ... But it is slower: layers are stored uncompressed, so Docker downloads more data, still over one connection per layer.」 |
| **必须先建仓库**：push 到不存在的仓库报 `NAME_UNKNOWN` | 文档 L54；registry.rs:217-224, 395-401；PR #4 修错误信息。 |
| **仓库名小写**：`cr.hf.co/<namespace>/<name>` | 文档 L215；PR #51 记录 `NAME_INVALID` for `cr.hf.co/XciD/app`。 |
| **限额**：层 ≤100 GB，manifest ≤4 MiB（helper `MAX_MANIFEST = 4 << 20`） | 文档 L216；registry.rs:17。 |
| **pull 计入 Hub rate limit（resolver 请求）** | 文档 L218。 |
| **依赖 Docker containerd image store；经典 graphdriver 与 Windows 不支持** | README Requirements；docker.py:31,40-47。 |
| **嵌套 index 不支持** | push.rs:490「manifest {} is an index: nested indexes are not supported」。 |
| **纯 registry 协议的写入边界**：匿名只能拿 pull token（即使请求 `pull,push` 也被降级为 `pull`）；`op=write` 的 Xet token 需 push scope（实测 401 insufficient_scope） | 见第 6 节实测。 |
| **OCI 工具体系兼容是被官方明确宣称的**：Docker/Podman/containerd/K8s/crane/skopeo/ORAS/Helm/cosign 原样可用，支持 multi-arch 与 referrers | 文档 L18；但本环境无 skopeo/crane/oras/cosign，未做客户端兼容实测（**[未验证]**）。 |

### 3.3 与"经典 registry（docker push）"的对照

| 维度 | `docker push` / 经典 OCI 客户端 | `hf containers push`（默认） | `hf containers push --preserve-digests` |
|------|-------------------------------|------------------------------|----------------------------------------|
| 层字节 | gzip（或 zstd）压缩层 | **未压缩 tar** | 原样（压缩层仍压缩） |
| layer descriptor digest | 压缩 blob 的 sha256（≠ diff_id） | **= config `rootfs.diff_ids[i]`** | 源 digest（压缩则 ≠ diff_id） |
| manifest mediaType | 常见 docker v2 或 oci（原样） | 统一改写为 OCI（manifest/index/config/layer tar） | 原样 |
| 结果镜像 digest | 基线 | **与基线不同** | **与基线相同** |
| 上传节省 | 无 chunk 级 | 有 chunk 级（Xet） | 无（压缩层不按 chunk 去重） |
| 存储计费大小 | 压缩后字节 | 未压缩字节（更大） | 压缩后字节 |
| 谁需要 | 只有标准工具链 | 可接受 digest 变化、追上传/存储/拉取 | 签名、digest pin、跨 registry 引用 |

（上表前两列由文档 L80/L222/L227、README L38-54、代码 oci.rs+push.rs 支撑；第三列 `preserve` 由 push.rs:538-544 + 文档 L80 支撑。表本身是**整理**，不是新事实。）

---

## 4. 推荐内链列表 (Relevant Internal Links)

扫描 `source/_posts/`（共 15 篇 md + 5 个同名资源目录），**没有任何一篇讲过 cr.hf.co / Xet / OCI digest / hf containers**（无重叠冲突）。permalink 前缀按 `_config.yml`：`permalink: :year/:month/:day/:title/`，下文按各篇 front matter 的 `date` 计算。

| 相关度 | 标题 | permalink | 可引用的点 |
|--------|------|-----------|-----------|
| 高（OCI/容器基础） | runc 源码分析-1 概述 | `/2017/05/11/analysis-1/` | 该文 tags 含 `container, oci, docker, k8s`；讲 OCI runtime spec 与 runc 在 docker 中的位置 → 本文讲 OCI image manifest/digest 时可作"容器标准"前置阅读。 |
| 高（镜像/部署语境） | Homelab 演进：迈向 100% GitOps 的得与失 | `/2026/07/05/homelab-gitops-journey/` | 讲 docker run / K8s 镜像与"镜像问题"排查；本文谈 digest pin（K8s 按 digest 部署）时的落地场景。 |
| 中（AI 镜像使用） | stable-diffusion-webui使用和配置 | `/2023/08/29/stable-diffusion-webui/` | 文内引用 Hugging Face 模型下载；可作"从 Hub 取 AI 产物"的往期对照。 |
| 中（Docker 容器工作流 / CI） | GitHub Agentic Workflows 架构解读：从 workflow.md 到安全可控的 Agent 自动化 | `/2026/06/28/gh-aw-overview/` | L116/118 讲 Docker sandbox、镜像预拉；可与"GitHub Actions OIDC 推 cr.hf.co"对照。 |
| 低（环境配置） | 我的开发环境：pkking/dotfiles 配置解析 | `/2026/02/08/dotfiles/` | 文内提到 Docker 容器内工作；**注意**：`homelab-gitops-journey.md` L226 里旧内链写成 `/2026/02/07/dotfiles/`（差一天），按 front matter 日期应是 `/2026/02/08/dotfiles/`，本文引用请用正确日期。 |

其余不相关：`crossBuild`、`cs186-learn-1`、`how_to_build_gitcafe_pages_by_pelican`、`i3wm_in_openeuler`、`manacher`、`openEuler-DE-in-WSL`、`The-Cathedral-the-Bazaa`、`yocto`。

---

## 5. 固定提交代码证据

- **仓库**：`https://github.com/huggingface/hf-containers`（200，0 redirect）
- **固定提交（全 SHA）**：`d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`
- **提交元数据**：`2026-12-14 14:46:17 +0100`，`chore(deps): update every dependency (#58)`
- **版本**：helper 镜像 tag `1.3.0` 在 `cr.hf.co/huggingface/hf-containers-helper/tags/list` 匿名可查（实测 200，`{"name":"huggingface/hf-containers-helper","tags":["1.3.0"]}`）；`src/hf_container/_pin.py` 固定 helper digest。

### 5.1 关键文件与行号索引（写作引用可直接查）

| 主题 | 文件:行 | 要点 |
|------|---------|------|
| digest 计算 | `helper/src/oci.rs:19-27` | `sha256()` / `is_digest()`，无规范化 |
| OCI 常量 | `helper/src/oci.rs:8-17` | `OCI_LAYER_TAR = application/vnd.oci.image.layer.v1.tar`；`MANIFEST_ACCEPT` 四种可接受类型 |
| **层改写（digest 变化根因）** | `helper/src/oci.rs:178-195` | `Manifest::to_tar()`：mediaType→tar，digest→diff_id，size→tar size；config/manifest 类型统一为 OCI |
| diff_ids 解析与校验 | `helper/src/oci.rs:231-247` | `rootfs.diff_ids` 必须都是 sha256 digest |
| chain_id（containerd 快照） | `helper/src/oci.rs:249-260` | `sha256("{prev} {d}")` |
| 压缩嗅探 | `helper/src/oci.rs:262-278` | gzip `1f 8b`、zstd `28 b5 2f fd`、否则 plain tar |
| 四类型兼容的 Accept | `helper/src/oci.rs:16-17` | index / manifest / docker list / docker manifest |
| push 决策分叉 | `helper/src/push.rs:329` | `preserve_digests ? ctx.preserve() : ctx.convert()` |
| 多 arch index 重写 + attestation 引用改写 | `helper/src/push.rs:478-536` | 子 manifest digest 重算；`vnd.docker.reference.digest` 改写（L518-522） |
| no-op 保留原字节 | `helper/src/push.rs:423-430` | JSON 语义相等则用原始 bytes |
| 单镜像转换 | `helper/src/push.rs:546-559` | 上传 config、按 diff_id 处理层、调用 `to_tar` |
| 层去重探针 | `helper/src/push.rs:639-668` | HEAD `/blobs/<diff_id>` 命中即 "exists" |
| 解压并算 diff_id | `helper/src/push.rs:671-736` | gzip/zstd/plain；和解码流同时喂给 Xet 上传 |
| 上传注册 | `helper/src/push.rs:576-602` | `Registration { digest, xet_hash, size }`，分 500 条一批 POST `/_hf/blobs` |
| 最终打印的 digest | `helper/src/push.rs:344-364` + `registry.rs:323-328` | 顶层 manifest 的 `sha256(bytes)`（多 arch 时为 index digest） |
| Xet 上传/下载与 chunk 参数 | `helper/src/xet.rs:34-37, 49-63, 149-184, 274-296` | 并发 8、`MIN_CHUNKS_PER_RANGE=64`、`Sha256Policy::Skip`、token 刷新 |
| pull 走 Xet 还是回退 | `helper/src/pull.rs:263-277, 458-475` | 有 `x-xet-hash` 用 `downloader.stream(hash, size)`；否则普通下载并校验 sha256 |
| registry 端点/头 | `helper/src/registry.rs:238-240, 279-328, 350-362, 385-420` | `/v2/<repo>/manifests/*`、`/blobs/*`、`x-xet-hash`、`/_hf/xet-token`、`/_hf/blobs` |
| 认证边界 | `helper/src/auth.rs:15-18, 137-157` | `https://cr.hf.co` + 唯一 realm `https://huggingface.co/api/registry/token` |
| 本地 build 网关 | `helper/src/gateway.rs:1-7, 110-113` | BuildKit push 进 loopback；已有 blob 回 200 使 pusher 不读 |
| CLI 选项语义 | `src/hf_container/cli.py:242-293` | `--preserve-digests` 两处 help 文案 |
| containerd 依赖 | `src/hf_container/docker.py:31, 40-47` | 检测 `DriverStatus` 的 snapshotter |
| 固化语义的单测 | `helper/src/push.rs:840-882, 862-873` | compressed→tar 改写、verbatim 原样、缺平台报错 |

### 5.2 可直接引用进正文的完整片段（均已核对原文）

1. `oci.rs:178-195`（见 2.2(b)）——**"fewer changed chunks 为什么还会改 digest" 的代码铁证**。
2. `push.rs:1-6`（见 2.2(c)）——文件头三句话把"uncompressed tar / digest = diff_id / preserve_digests byte for byte"讲完。
3. `registry.rs:315-328`（见 2.2(i)）——digest 即 `sha256(bytes)`，无 canonicalize。
4. `push.rs:640-668`（见 2.2(f)）——去重探针按 `diff_id`，说明"重传省的是字节，换的是 digest"。
5. `push.rs:423-430`（见 2.2(d)）——no-op 转换保 digest。
6. `tests`（`push.rs:840-882`）——官方单测预期。
7. README L38-41 / L51-54（见 1.3、3.2 引用）。

### 5.3 代码事实的边界说明（防止过度解读）
- `hf-containers` 仓库**不含 `cr.hf.co` 服务端实现**，也不含 `xet-core` 本体（后者是外部 crate：`xet_client`/`xet_data`/`xet_runtime`）。因此"服务端如何存 chunk / 如何做全局去重查询 / `/_hf/blobs` 返回的 `created` 语义"在本仓库**无法验证**（**[未验证]**）。
- `x-xet-hash` 是 cr.hf.co 对 blob 的响应头（代码读取 + 实测存在），但它是「整文件在 Xet 的 hash」，**不是** digest。
- `Plan::unchanged` 只比较 "JSON 语义"，但 manifest digest 是字节级——因此"语义等价但字节不同"的转换会改 digest（单测 `a_compressed_layer_is_rewritten_as_tar` 断言 `assert_ne!(out, raw)`）。
- 本仓库**没有**关于 `manifest` 的 JSON 序列化顺序影响 digest 的显式说明；`Plan::unchanged` 用 `serde_json::to_vec(&m)` 生成（字段顺序继承 `Manifest` 结构体字段顺序）——**[推断]**：任何字段重排/新增/删除/类型改写都会产生新 digest。

---

## 6. 只读探测与实验可行性

### 6.1 联网只读探测（全部 2026-12-21 GMT 15:39–15:44，无登录、无写入）

| # | 请求 | 状态 | 关键响应头 / 响应体 |
|---|------|------|---------------------|
| P1 | `GET https://cr.hf.co/v2/` | **401** | `www-authenticate: Bearer realm="https://huggingface.co/api/registry/token",service="https://cr.hf.co"`；`content-type: application/json`；body `{"errors":[{"code":"UNAUTHORIZED","message":"authentication required"}]}`；TLS 证书 `CN=cr.hf.co`，issuer `C=US; O=Amazon; CN=Amazon RSA 2048 S24`。 |
| P2 | `GET https://cr.hf.co/v2/vllm/vllm/tags/list`（无 token） | **401** | `www-authenticate: ...scope="repository:vllm/vllm:pull"` |
| P3 | `GET https://huggingface.co/api/registry/token?service=https%3A%2F%2Fcr.hf.co&scope=repository%3Avllm%2Fvllm%3Apull` | **200** | `content-type: application/json`；返回 `{"token": "...", "access_token": "..."}`；JWT 载荷（base64 解码）：`{"access":[{"type":"repository","name":"vllm/vllm","actions":["pull"],"repoId":"6b0d42b9fd3b99c8a4190e13"}],"sub":"anonymous","aud":"https://cr.hf.co","iat":1797867603,"exp":1797868203,"iss":"https://huggingface.co"}`（有效期 600 s，`sub=anonymous`）。 |
| P4 | 同 P3，但 `scope=repository:vllm/vllm:pull,push` | **200** | 载荷 `actions` **仍只有 `["pull"]`**（匿名被静默降级，不能推）。 |
| P5 | 同 P3，但 `scope=repository:vllm/does-not-exist:pull` | **200** | 载荷 `"access":[]`（空权限）。 |
| P6 | `GET https://cr.hf.co/v2/vllm/vllm/manifests/v0.34.0-x86_64-zstd`（Accept: 四种媒体类型；Bearer=匿名 pull token） | **200** | `docker-content-digest: sha256:c7fd8911ee509d3bb52a91739990e3f639d5e7ce2d794e07de6aa431517110c0`；`content-type: application/vnd.oci.image.index.v1+json`；`content-length: 667`；`docker-distribution-api-version: registry/2.0`。index 含 1 个 amd64 `oci.image.manifest`（`sha256:d88581b6…`，6329 B）+ 1 个 attestation manifest（annotations `vnd.docker.reference.type: attestation-manifest`）。 |
| P7 | `GET .../manifests/sha256:d88581b6…`（amd64） | **200** | `docker-content-digest: sha256:d88581b65a4a4cb9e251549d2c9326d870e6a671d28bc936b1491d54344473b2`；manifest `mediaType: application/vnd.oci.image.manifest.v1+json`；config `sha256:ed4090fb…`（46292 B，`application/vnd.oci.image.config.v1+json`）；**40 个 layers 全部 `application/vnd.oci.image.layer.v1.tar`**（未压缩 tar）。 |
| P8 | `GET .../blobs/sha256:ed4090fb…`（config） | **307 → 200** | cr.hf.co 响应：`location: https://us.aws.cdn.hf.co/xet-bridge-us/6b0d42b9fd3b99c8a4190e13/049788dba7a3e61fe5924ddd644f8a8c270e57ca6db562071da480b6862fc1ac?...`、`x-xet-hash: 049788dba7a3e61fe5924ddd644f8a8c270e57ca6db562071da480b6862fc1ac`、`docker-content-digest: sha256:ed4090fb…`。跟随重定向后 CDN 200，`etag: "049788db…"`；下载字节 sha256 = `sha256:ed4090fb…`（校验一致）。 |
| P9 | `HEAD .../blobs/sha256:dab2da33fe40a74d9faf939b829b701aa6cfc6b4502ff68fcf716fd2973697ac`（第 4 层，3072 B） | **200** | `content-length: 3072`；`content-type: application/octet-stream`；`x-xet-hash: 4e32bee1d0c4c1e0bee6eeb65dbebd9288d5fb73ad381b8290d83d131e6890ff`；`docker-content-digest: sha256:dab2da33…`（HEAD 不重定向；未下载 blob 正文）。 |
| P10 | `GET .../v2/vllm/vllm/manifests/no-such-tag` | **404** | `{"errors":[{"code":"MANIFEST_UNKNOWN","message":"manifest \"no-such-tag\" is not in vllm/vllm"}]}` |
| P11 | `GET .../v2/vllm/vllm/_hf/xet-token?op=read`（匿名 pull token） | **200** | `{"accessToken":"eyJhbGciOiJIUzI1NiJ9...","casUrl":"https://cas-server-direct.xethub.hf.co","exp":1797868735}`（453 B）。 |
| P12 | `GET .../v2/vllm/vllm/_hf/xet-token?op=write`（匿名 pull token） | **401** | `www-authenticate: Bearer ...,error="insufficient_scope"`；body `{"errors":[{"code":"DENIED","message":"requested access to the resource is denied"}]}`。 |
| P13 | `GET /v2/vllm/does-not-exist/manifests/latest`（空权限 token） | **401** | `error="insufficient_scope"`、`DENIED`。 |
| P14 | `GET https://cr.hf.co/v2/huggingface/hf-containers-helper/tags/list`（匿名 pull token） | **200** | `{"name":"huggingface/hf-containers-helper","tags":["1.3.0"]}`（注意：其 `manifests/latest` 是 **404 MANIFEST_UNKNOWN**，说明按 digest 固定的用法而非 latest） |
| P15 | `GET https://cr.hf.org/v2/` | **无 HTTP 响应** | `curl: (35) TLS connect error: ... unexpected eof while reading`；本环境 DNS `cr.hf.org → 198.18.2.85`（与 `cr.hf.co → 198.18.2.83` 同一保留网段，疑似沙盒 DNS 代理）。**结论仅限：cr.hf.org 不是任何官方文档提到的 registry 域名；该域名 TLS 不可用（本环境限制，不能据此断言全球行为）。** |
| P16 | `GET https://huggingface.co/v2/` | **401** | 返回的是 Hub 的 401（非 `www-authenticate` registry 挑战）；`huggingface.co` 不是 OCI registry 数据面。 |
| P17 | `GET https://huggingface.co/api/containers/vllm/vllm` | **200** | 见 1.1 S2c（`createdAt 2026-11-30T09:32:41Z`、`size 6097020703436`、`totalFiles 8025`）。 |
| P18 | `GET https://huggingface.co/api/containers?limit=5` | **200**（错误页 JSON） | `{"error":"Sorry, we can't find the page you are looking for."}` → 无公开列表 API（**[未验证]**项：无法枚举容器仓库）。 |

**认证边界小结（实测）**：
- 无 token：`/v2/` 与所有路径均 401，`WWW-Authenticate` 指向 `https://huggingface.co/api/registry/token`（与 `auth.rs:15-18` 完全一致）。
- 匿名 token：只有 **pull**；`/_hf/xet-token?op=read` 可用并暴露 CAS 地址 `https://cas-server-direct.xethub.hf.co`；`op=write` 与任何写动作被 `insufficient_scope` 拒绝。
- 写权限必须 HF User Access Token（`read`/`write`）或 trusted publisher OIDC（文档 L54、trusted publishers 段），本次无凭据 → **push / 注册 / manifest PUT / GC 行为均未实测**。

### 6.2 本地可做的最小实验（已实际执行；均在 `/tmp`，无网络拉镜像）

环境实测：`docker` client+server **29.10.2**（Engine 29.10.2 / API 1.57 / containerd v2.4.3），**存储驱动 `overlayfs` + `driver-type: io.containerd.snapshotter.v1`**（即 `hf containers` 要求的 containerd image store 已具备）；`docker buildx 0.39.1`；`curl`、`jq`、`python3` 3.15 可用；`skopeo`/`crane`/`oras`/`podman`/`cosign`/`hf` CLI 均**不在本机**（`helm` 在）。

**实验 A（`FROM scratch` 两层小镜像 → OCI layout，验证 digest 与 diff_id 关系）**
做法：`docker buildx build --output type=oci,dest=...`，两次构建：v1（`a.txt`, `big.bin`=300 KB, `f.txt`）、v2（`big.bin` 追加 12 字节）。
结果（[本地实测]）：
- buildx OCI 导出**默认压缩**：layer `mediaType=application/vnd.oci.image.layer.v1.tar+gzip`，size 534 B。
- `sha256(gzip blob) = sha256:ea64f35c…`（= manifest 里的 layer digest），而 `config.rootfs.diff_ids[0] = sha256:2aef2f85…` → **`digest != diff_id`**。
- `gunzip(blob)` 后 303616 B，`sha256(未压缩 tar) = sha256:2aef2f85…` **== `diff_id`（True）**。
- v1→v2：layer digest 由 `sha256:ea64f35c…` 变 `sha256:800f6753…`，manifest digest 由 `sha256:a90b8494…` 变 `sha256:ef705aae…`，config digest 由 `sha256:ba799b25…` 变 `sha256:d4f96fc3…`（**注：config digest 变是因为 `diff_ids` 变了；若仅压缩方式变化，config digest 不变**）。
- 备注：本 buildx 对 `compression=uncompressed`（含 `force-compression=true`）**未生效**，输出仍是 tar+gzip——所以"未压缩 tar 的 live registry 证据"取自 P7/P8 的实测 manifest/config（40/40 与 37/37 层 `digest == diff_id`），而非本地 buildx。

**实验 B（在 Python 里复现 `Manifest::to_tar()`，看 digest 怎么变）** — 输入：v1 的 gzip manifest；按 `oci.rs:180-195` 规则把 layer `mediaType→tar`、`digest→diff_id`、`size→303616`、顶层 `mediaType→OCI_MANIFEST`；重新序列化后 `sha256` = `sha256:17c79d86…` ≠ 原 `sha256:a90b8494…`。**（[本地实测]：仅"表示层改写"就足以改 digest。）**

**实验 C（CDC 分块模拟：少量字节改动 → 绝大多数 chunk 复用，但整层 digest 必变）**
做法：Python 生成 2 MB 确定性随机数据，v2 在中间替换 4 KB；用 `tarfile`（PAX）打成同尺寸 tar（2099200 B）；用自写 gear-hash CDC（avg 8 KB，min 2 KB，max 64 KB）分块。
结果（**[本地实测]**，且明确是**模拟**，非 xet-core 算法）：`tar sha256` 不等；v1/v2 各 210 个 chunk，v2 有 **209/210 chunk（99.5%）** 在 v1 里已存在，**98.1% 的字节**可复用。→ 用于正文说明"chunk 层面几乎没变"与"整层 sha256 完全变了"是两个层面的事。

**实验 D（免网络验证 `cr.hf.co` 的 manifest 层身份）**：直接解析 P6/P7/P8 的 manifest + config，`sum(l.digest == d for l,d in zip(layers,diff_ids))` = **40/40**（v0.34.0 的 amd64 zstd 标签）与 **37/37**（v0.29.0）→ 线上 `vllm/vllm` 所有层都是未压缩 tar，descriptor digest 就是 diff_id。**这是对 `hf containers` 语义最强的线上只读证据。**（未下载任何 layer blob 正文。）

### 6.3 本地做不了 / 未验证清单（写作必须诚实标注）
- **push/pull 真实端到端行为**：无 HF token → 无法注册仓库、无法 push、无法测 `--preserve-digests` 服务端表现、无法验证 `/_hf/blobs` 的 `created` 返回值与 GC。
- **Xet chunk 上传/下载字节节省**：无 token 无法对 cr.hf.co 写；无 `hf` CLI 与 `huggingface_hub`（Python 包也未安装）；不下载大层（23 GB 级 vLLM 层未碰）。
- **客户端兼容性**：无 skopeo/crane/oras/cosign/podman/K8s（Helm 有但需要 push 权限），文档 L18 的兼容列表**未实测**。
- **无 dxf/docker 客户端对 cr.hf.co 的 `docker pull`**：本机 `docker` 未登录也不拉大镜像；只验证了 buildx 本地导出语义。
- **服务端实现**（去重查询、chunk 边界算法、GC 触发时延）：hf-containers 仓库不含；Xet 协议规范页（huggingface.co/docs/xet/*）本次仅引用了 docs/hub/xet 的公开描述。
- **cr.hf.org**：仅 TLS 失败；无法确认是否有其他子域/别名（**[未验证]**）。
- **`vllm/vllm` 页面"Xet deduplication 56.5%"的统计口径**：只有 HTML `title` 一句 "Bytes saved by Xet chunk deduplication, as of Sun, 20 Dec 2026 14:48:53 GMT"，服务端公式未公开（**[未验证]**公式）。

---

## 7. 写作边界/禁止推断

1. **域名禁止写错**：registry 是 `cr.hf.co`（唯一）。不要写 `cr.hf.org`，不要写 `huggingface.co/<image>` 当 registry；`huggingface.co` 只做 Hub 控制面（token 端点 `/api/registry/token`、仓库页/API、`/new-container`）。`hf.co` 只出现在推广短链与 CDN（`us.aws.cdn.hf.co`）、CAS（`cas-server-direct.xethub.hf.co`）。
2. **禁止把它写成"PyTorch/vLLM 联合发布"**：只有 pytorch.org 2026-12-18 的署名博客说明双方"partnering with Hugging Face on the release of the … registry"；其中明确 "For now, the images are copied from Docker Hub and GitHub Container Registry" 且 CI 直推仍在 "adding steps"。官方公共上线是 HF changelog 2026-12-04。可以把三方联合博客作为**合作方声明**引用，不能改写为"PyTorch 与 vLLM 出品了 cr.hf.co"。
3. **禁止把"chunk 变少"当成"digest 变"的原因**：正文必须说清因果链条 =「Xet 分块去重要求未压缩 tar → `hf containers` 改写 manifest 的 mediaType/digest/size（digest 设为 `diff_id`）→ manifest 字节变 → manifest digest 变 → index digest 变」。digest 是**字节级 SHA-256**，与 chunk 数量无关；"chunk 变了多少"只影响**上传/存储量**。依据：oci.rs:19-21/178-195、registry.rs:315-327、OCI image-spec config.md L28/L31。此因果表述属 **[推断]**（由代码+规范推出），写作时以"代码与规范推出的结论"口吻表述，不要伪造官方原话。
4. **禁止编造 benchmark/亲测**：所有数字只能来自：文档 L224-227 的 "2 GB 层改 100 MB" 示例、PR #18 的冷 pull 表、pytorch.org 博客的 4 张表（push 5.3/14.2 GB、存储 33.2/85.0 GB、下载 10.2/10.0/13.4/7.8/7.2 GB、本地盘 114/139/193 GB 与 211/305/405 GB）。若引用本地实验，必须写明是**本机 buildx/scratch 小样本**或 **Python 模拟**，不能包装成"实测 cr.hf.co 快 N 倍"。
5. **禁止说"hf containers pull 总能省带宽/更快"**：官方自己更正过（PR #34）；默认关闭 chunk cache 时每层整层下载，pytorch.org 博客实测 vLLM 不带 cache 反而比经典 registry 多下 3.4 GB（13.4 vs 10.0 GB）。正确表述："push 侧默认省上传；pull 侧要省下载需开 `HF_CONTAINER_CHUNK_CACHE_BYTES`（实验性、默认 0），代价是冷 pull 更慢（PR #18）与本地盘占用更高。"
6. **禁止写成"少传了 chunk 所以 digest 变了需要保"的循环论证**：`--preserve-digests` 的代价是**放弃 chunk 级去重**（压缩层不按 chunk 去重、改动层整层上传、pull 需解压），不是"少传 chunk 但 digest 变"。
7. **禁止省略"保 digest 仍不保命"**：GC 会删无 tag 指向的镜像（文档 L211）；按 digest 拉取必须保留 tag；多 arch 下 `--preserve-digests` 需本地先集齐所有平台 manifest（push.rs:396-399）。
8. **禁止把未验证的社交数字当事实**："至少 4x 快""SGLang 66.5s vs 121.2s""12 个版本 vLLM 压缩 9 GB/未压缩 21 GB"等只出现在第三方 SEO/社媒聚合页，**HF 官方文档、changelog、pytorch.org 博客均无**（本次已核对 docs/changelog/README/PR）。除非 editor 另行核到原帖，否则不写。
9. **禁止把"vllm/vllm 页面显示的 56.5%"说成"HF 官方 benchmark 结论"**：它是镜像页 UI 字段（title 为 "Bytes saved by Xet chunk deduplication, as of Sun, 20 Dec 2026 14:48:53 GMT"），口径/公式未公开；且该页面 `createdAt 2026-11-30`、`updatedAt 2026-12-04`，抓取时 "Last pushed 17 days ago（title: Fri, 04 Dec 2026 07:30:26 GMT）"。引用需带截取时间与"页面字段"限定。
10. **禁止把 `hf-containers` 归一化/代码观察说成"完整服务端实现"**：仓库里没有 `cr.hf.co` 服务端与 `xet-core` 源码；`x-xet-hash` 是响应头、`/_hf/*` 是私有端点（代码可查+只读实测），其服务端实现/去重查询机制 **[未验证]**。
11. **禁止忽略客户端前提**：`hf containers` 需要 Docker 的 **containerd image store**（经典 graphdriver 与 Windows 不支持）、`build --job` 用 Kaniko、`copy` 可无 Docker；仓库必须先存在（`NAME_UNKNOWN`）。
12. **内链注意**：写 dotfiles 内链用 `/2026/02/08/dotfiles/`（按 front matter 日期），不要照抄 `homelab-gitops-journey.md` L226 里写错的 `/2026/02/07/dotfiles/`；本文与现有 15 篇无主题重叠。
13. **证据等级标注**：正文中凡"代码推出但无官方原话"的机制句（例如"manifest digest 对字节敏感、无 canonicalization"）用"从客户端代码看/按 OCI 规范"这类归因，不要写成"HF 官方表示"。
