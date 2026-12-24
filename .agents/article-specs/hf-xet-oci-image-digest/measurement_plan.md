# Measurement Plan: hf-xet-oci-image-digest

> 用途：供 **technical-evidence reviewer（技术证据门）** 独立复核本文核心判断；也是 `article-spec.yml` 中 `measurement_plan` 字段的完整版。
> 关注问题：**为什么"只有少量 chunk 变化"仍会改变镜像 digest，以及什么时候应该保 digest。**
> 研究基线：`research_report.md`（访问日期 2026-12-21 UTC；固定提交 `huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`）。
> 本文所有实验分三类，正文引用时必须带同一标签：**[本地实测]**（本机已跑）/ **[只读线上探测]**（匿名 GET/HEAD）/ **[代码推断]**（读代码 + OCI 规范推出，未运行）。

---

## 0. 红线（所有实验共同遵守）

1. **禁止写入**：不注册/登录账号，不申请 HF token，不 push，不 PUT manifest，不 POST `/_hf/blobs`，不触发 GC。
2. **禁止大镜像**：不 `docker pull`、不下载任何 layer blob 正文；对 `vllm/vllm`、`pytorch/pytorch-nightly` 只允许 GET/HEAD manifest 与 ≤64 KB 的 config blob。
3. **禁止编造**：不得把未跑过的变体写成实测；不得把 CDC 模拟（E4）说成 xet-core 真实分块；不得把代码推断（E6）说成实测；不得引用第三方聚合站的数字（"4x 快"、"SGLang 66.5s vs 121.2s"、"12 个版本 9 GB/21 GB" 等——HF 官方文档、changelog、pytorch.org 博客均无）。
4. **禁止话题漂移**：不得把 `cr.hf.co` 说成 PyTorch/vLLM 联合发布；不得写 `cr.hf.org`；不得把 `huggingface.co` 当 OCI 数据面。
5. **可复跑**：每条命令都必须能在 `/tmp` 下从零跑出，不依赖私有数据。
6. **变量名唯一真值**：chunk cache 的开关变量在固定提交里是 **`HF_CONTAINER_CHUNK_CACHE_BYTES`**（`xet.rs:82`、README L41/L114，默认 0）；PR #34 原文写的是旧名 `HF_IMAGE_CHUNK_CACHE_BYTES`。正文引用 PR #34 原话时可以带旧名并标注「旧名」，但**不得要求读者设置 `HF_IMAGE_CHUNK_CACHE_BYTES`**。
7. **基线数字的唯一真值（复跑后生效）**：`research_report.md` §6.2 的部分旧记录值（gunzip 303616 B、sha256 `a90b8494…`→`17c79d86…`、CDC 各 210 chunk / 209/210 / 99.5% / 98.1%）来自另一版脚本，**已作废、不得再引**；E2/E3/E4 一律以本文件的复跑记录值为准：gunzip **310784 B**、manifest `f37e980a…`→`80387010…`、CDC **210/212 chunk、209 复用、98.6% chunk / 99.1% 字节**。**四类 digest 分开记、不得互代**：v0 layer blob digest `sha256:0c5d8972…`、diff_id `sha256:1b949938…`、manifest digest `sha256:f37e980a…`、config digest `sha256:1ff4760f…`（v2 layer `a7975ba8…`、v3 layer 仍 `0c5d8972…`）。

---

## 1. 环境与版本记录

### 1.1 研究基线环境（2026-12-21，记录值）

| 组件 | 版本 / 状态 |
|------|-------------|
| docker client + server | **29.10.2**（Engine 29.10.2 / API 1.57 / containerd v2.4.3） |
| docker 存储驱动 | `overlayfs`，`driver-type: io.containerd.snapshotter.v1`（即 `hf containers` 要求的 containerd image store 已具备） |
| docker buildx | **0.39.1** |
| python3 | 3.15 |
| curl / jq / helm | 可用 |
| 未安装 | `skopeo`、`crane`、`oras`、`podman`、`cosign`、`hf` CLI |
| 网络只读实测日 | 2026-12-21 UTC 15:39–15:45（Asia/Shanghai 23:39–23:45） |

### 1.2 复跑前必须先记录（reviewer 自查表）

```bash
mkdir -p /tmp/xet-exp && cd /tmp/xet-exp
{ date -u; uname -a;
  docker version --format '{{.Client.Version}} / {{.Server.Version}} / API {{.Server.APIVersion}}';
  docker info --format '{{json .DriverStatus}}' | jq -c .;
  docker buildx version; python3 --version; curl --version | head -1; jq --version;
} | tee env.txt
```

> 未跑过 §2 的 E0–E5 之前，不得在正文写"实测"。E6 永远只是代码推断。

---

## 2. 实验清单（最小集）

### E0｜固定提交与行号核对（离线/只读，必跑）

```bash
# 浅克隆单提交，避免默认分支漂移后行号错位
git init --quiet hf-containers && cd hf-containers
git remote add origin https://github.com/huggingface/hf-containers
git fetch --quiet --depth 1 origin d84c46eb55d7c9fabc7f35201f6fd7ef07d39441
git checkout --quiet FETCH_HEAD
git rev-parse HEAD   # 必须等于 d84c46eb55d7c9fabc7f35201f6fd7ef07d39441；不等就停，行号不可信
cd /tmp/xet-exp
sed -n '178,195p' hf-containers/helper/src/oci.rs   # Manifest::to_tar
sed -n '329p'     hf-containers/helper/src/push.rs  # preserve_digests 分叉
sed -n '423,430p' hf-containers/helper/src/push.rs  # unchanged()：no-op 保原字节
sed -n '538,544p' hf-containers/helper/src/push.rs  # preserve()：逐字节上传
sed -n '639,668p' hf-containers/helper/src/push.rs  # layer()：HEAD /blobs/<diff_id> 探针
sed -n '315,328p' hf-containers/helper/src/registry.rs  # digest = sha256(bytes)
sed -n '840,882p' hf-containers/helper/src/push.rs  # 固化上述语义的单测
```

**期望输出**（与研究记录一致，2026-12-21 已核对）：

- `oci.rs:178-195`：`to_tar` 把 layer `media_type` 设为 `OCI_LAYER_TAR`、`digest` 设为 `diff`（即 `diff_id`）、`size` 设为未压缩大小；docker config→OCI config；manifest mediaType→OCI manifest。
- `push.rs:329`：`let planned = if opts.preserve_digests { ctx.preserve().await } else { ctx.convert().await };`
- `registry.rs:323-328`：`put_manifest` 返回 `sha256(bytes)`。
- `push.rs:840-882`：`a_compressed_layer_is_rewritten_as_tar`、`preserve_digests_pushes_every_manifest_as_stored`、`preserve_digests_refuses_an_index_with_a_missing_manifest` 三个单测存在且断言与研究描述一致。

**失败判据**：任何行内容/行号与上表不符 → 正文的 `file:line` 引用必须按 reviewer 实读结果更正后再放行。

---

### E1｜digest = 原始字节的 SHA-256，不做规范化（离线，必跑）

```bash
python3 - <<'PY'
import hashlib, json
a = b'{"schemaVersion":2,"mediaType":"application/vnd.oci.image.manifest.v1+json","layers":[]}'
b = b'{"mediaType":"application/vnd.oci.image.manifest.v1+json","schemaVersion":2,"layers":[]}'
print('same bytes  ->', hashlib.sha256(a).hexdigest() == hashlib.sha256(a).hexdigest())
print('reordered   ->', hashlib.sha256(a).hexdigest() != hashlib.sha256(b).hexdigest())
print('json-equal  ->', json.loads(a) == json.loads(b))   # True：语义相同、字节不同
PY
```

**期望输出**：`same bytes -> True`、`reordered -> True`、`json-equal -> True`。
**说明**：`json-equal -> True` 同时解释 `push.rs:423-430` 的 `unchanged()` 为何只比较 JSON 语义：语义相同的转换会复用原始字节，从而保住 digest；语义不同的转换必然产生新字节 → 新 digest。
**限制**：这只证明"无 canonicalization"，不涉及任何服务端行为。

---

### E2｜变体矩阵：小镜像本地 buildx → OCI layout（本地实测，必跑核心变体）

**做法**（`FROM scratch`，约 300 KB 单层，全程 `/tmp`，不联网）：

```bash
cd /tmp/xet-exp && mkdir -p v0 v1 v2 v3
# v0 基线：3 个小文件，其中 big.bin=307200 字节确定性内容
python3 - <<'PY'
import os
os.makedirs('v0', exist_ok=True)
open('v0/a.txt','wb').write(b'hello v0\n')
open('v0/big.bin','wb').write(bytes(307200))
open('v0/f.txt','wb').write(b'f\n')
open('v0/Dockerfile','wb').write(b'FROM scratch\nCOPY a.txt big.bin f.txt /\n')
PY
docker buildx build --output type=oci,dest=/tmp/xet-exp/v0.oci --tag exp:v0 v0

# v1 相同内容重建（测可复现性）
docker buildx build --output type=oci,dest=/tmp/xet-exp/v1.oci --tag exp:v1 v0
# v2 小内容改动：big.bin 追加 12 字节
cp v0/a.txt v0/f.txt v0/Dockerfile v2/ && cp v0/big.bin v2/big.bin && printf '0123456789ab' >> v2/big.bin
docker buildx build --output type=oci,dest=/tmp/xet-exp/v2.oci --tag exp:v2 v2
# v3 仅 metadata 改动：加 ENV / LABEL（层内容不变）
{ cat v0/Dockerfile; printf 'ENV EXP_VARIANT=3\nLABEL exp.variant="3"\n'; } > v3/Dockerfile
cp v0/a.txt v0/big.bin v0/f.txt v3/
docker buildx build --output type=oci,dest=/tmp/xet-exp/v3.oci --tag exp:v3 v3

# 关键：--output type=oci,dest=... 产出的是 tar 包，不是目录；dest 不能指向已存在目录。
# 必须先解包，后续脚本都读解包后的目录 x0/x1/x2/x3。
mkdir -p x0 x1 x2 x3 && for n in 0 1 2 3; do tar -xf v$n.oci -C x$n; done
file v0.oci   # 期望：POSIX tar archive（不是目录）
```

**解析脚本（读 `index.json` → manifest → config，打印四类 digest 与 `digest==diff_id` 判定）**：

```bash
python3 - <<'PY'
import json, hashlib, gzip
sh = lambda b: 'sha256:'+hashlib.sha256(b).hexdigest()
for name in ('v0','v1','v2','v3'):
    root = f'/tmp/xet-exp/x{name[1]}'          # 解包后的目录 x0/x1/x2/x3（tar -xf v0.oci -C x0）
    idx = json.load(open(f'{root}/index.json'))
    top = idx['manifests'][0]['digest']
    blob = lambda d: open(f'{root}/blobs/sha256/'+d.split(':')[1], 'rb').read()
    man_bytes = blob(top); man = json.loads(man_bytes)
    conf_bytes = blob(man['config']['digest']); conf = json.loads(conf_bytes)
    layers = man['layers']; diffs = conf['rootfs']['diff_ids']
    l0 = layers[0]; raw = blob(l0['digest']); unz = gzip.decompress(raw)
    print(name,
          '| index:', top[:19],
          '| manifest==top:', sh(man_bytes) == top,            # I3a
          '| config:', man['config']['digest'][:19], sh(conf_bytes) == man['config']['digest'],
          '| mt:', l0['mediaType'],
          '| digest==diff_id (I1 期望 False):', l0['digest'] == diffs[0],
          '| gunzip sha==diff_id (I2 期望 True):', sh(unz) == diffs[0],
          '| blobB:', len(raw), '| gunzipB:', len(unz), '| diff0:', diffs[0][:19])
PY
```

**复跑记录值（2026-12-21，Docker 29.10.2 / buildx 0.39.1 / python 3.15.3；旧脚本记录已作废。layer digest、diff_id、manifest digest、config digest 四者分开记，不得互相顶替）**：

- v0：layer `mediaType = application/vnd.oci.image.layer.v1.tar+gzip`，blob **493 B**；**layer blob digest `sha256:0c5d89724620606b0130c5e86ce4ad4d3307f3ca9e69ac8c19757ac858f50856`**（= `sha256(gzip blob)`）；**manifest digest（与 index.json 的 manifests[0].digest 同值）`sha256:f37e980ab043da9d500b140e094da386d3593971531ec6f4847a8faaceb996f7`**（注：它同时是 index digest，因为单平台导出的顶层就是该 manifest；与 layer digest 是两个不同值）；config `sha256:1ff4760f3c559c6beb168a5be9da9f3e72c977da473dd754de8ad0ae661620d3`；`diff_ids[0] = sha256:1b949938650596bbfe524ffdc98c26bf10b853c3b66509ee1a13fb60591b3da0`；`layer digest != diff_id`（I1 判定 False）；`gunzip` 得 **310784 B**（**大于** `big.bin` 的 307200 B，算术上自洽），且 `sha256(未压缩 tar) == diff_ids[0]`（I2 True）。
- v1（相同内容重建）：layer / config / manifest（顶层）四项 digest 与 v0 **完全一致**（layer `0c5d8972…`、manifest `f37e980a…`）→ I5 本轮实测结果 = 「同环境重建可复现」。
- v2（big.bin +12 B）：**layer `sha256:a7975ba83ad30992e2a8db0d451ba2b576ebd933e11734730f9beac77152dd00`**（blob **510 B**）；manifest `sha256:25aacfe05211f340d9b214d23086d81ff0fe0294013e060c492b5414f5512c40`；config `sha256:f824994d6b1bdc5904fc6ab026b87acd0b517d07c3ce7ea22a1d43ac3a79224b`；`diff_ids[0] = sha256:4260cde311f144173167446879af6c9c1c39587d481919d6d32de18b088d3ac2`；`gunzip` **311296 B** → layer / config / manifest 三项全变（I4 True）。
- v3（仅 ENV + LABEL）：layer 仍为 **`sha256:0c5d8972…`**（blob **493 B**），`diff_ids[0]` 仍为 `sha256:1b949938…`；manifest `sha256:a09bcd145e1d933d11eeaaabcc36a1c96134d6f2275456e561f8ea76cf297f4d`；config `sha256:a18c977e12b594ccea271f16c74a1f2f565832ca3b195e5e61a97c9dedce7be4`；`gunzip` **310784 B** → layer digest 与 diff_id 不变、config 与 manifest 变（I6 True）。
- **hash 归属提醒**：`0c5d8972…` 是 layer blob digest，`f37e980a…` 是 manifest（顶层）digest，`1b949938…` 是 diff_id，`1ff4760f…` 是 config digest；四个值对应四个不同对象。hash 随环境可不同，以复跑实读为准；字节长度与不变量必须一致。
- **已知环境限制**：研究环境里 `compression=uncompressed`（含 `force-compression=true`）对 buildx **未生效**，输出仍是 `tar+gzip`。因此"未压缩 tar"的实测证据不能靠 buildx，必须走 E3 的表示层改写与 E5 的线上只读核对。
- **命令限制**：`--output type=oci,dest=/tmp/xet-exp/v0.oci` 写出的是 **tar 包**（`file v0.oci` → POSIX tar archive），不是目录；`dest=` 指向已存在目录会报 `destination file … is a directory`。必须 `tar -xf v0.oci -C x0` 后再读 `x0/index.json`。

**通过判据（不变量，必须逐条打印 True）**：

| # | 不变量 | 判定 |
|---|--------|------|
| I1 | v0：`sha256(layer blob) != config.rootfs.diff_ids[0]`（压缩层） | `digest==diff_id` 应为 **False** |
| I2 | v0：`sha256(gunzip(layer blob)) == diff_ids[0]`，且 gunzip 长度 **310784 B > big.bin 307200 B**（算术自洽） | **True** |
| I3a | v0：`index.manifests[0].digest == sha256(manifest bytes)`（index.json 指向的 manifest 的 digest 等于该 manifest 字节的 sha256） | **True** |
| I3b | 顶层镜像为 OCI image index 时（多平台，例如 E5 的 cr.hf.co 路径）：HTTP `docker-content-digest`（顶层 index digest）== `sha256(index 响应体字节)`；单平台 buildx 导出的 index.json 只是布局索引，不对应镜像 index digest，故 I3b 在 E5 判定 | **True** |
| I4 | v2（小内容改动）：layer0 digest、config digest、manifest digest 三项**全部变化** | 三项 `!=` v0 |
| I5 | v1（相同内容重建）：第 2 轮复跑实测 v0/v1 四项 digest 完全一致（同环境可复现）；换环境时仍只记录实际 | 本轮实测：一致（换环境仅记录） |
| I6 | v3（仅 ENV/LABEL）：layer0 digest 与 `diff_ids[0]` **不变**，config digest **变**，manifest digest **变** | layer 相同、config/manifest 不同 |
| I7 | 仅有压缩表示变化（见 E3）时：`diff_ids` 列表不变、config digest 不变、manifest digest 变 | 见 E3 |

---

### E3｜按 `oci.rs:178-195` 复现 `to_tar()`：表示层改写就足以换 digest（本地实测，必跑）

```bash
python3 - <<'PY'
import json, hashlib, gzip, copy
def sha(b): return 'sha256:'+hashlib.sha256(b).hexdigest()
root='/tmp/xet-exp/x1'   # 先 tar -xf v1.oci -C x1 解包
idx=json.load(open(f'{root}/index.json'))
blob=lambda d: open(f'{root}/blobs/sha256/'+d.split(':')[1],'rb').read()
top=idx['manifests'][0]['digest']; orig=blob(top); m=json.loads(orig)
conf=json.loads(blob(m['config']['digest'])); diffs=conf['rootfs']['diff_ids']
new=copy.deepcopy(m)
OCI_LAYER_TAR='application/vnd.oci.image.layer.v1.tar'
for (l,d) in zip(new['layers'], diffs):
    tar=gzip.decompress(blob(l['digest']))
    assert sha(tar)==d, 'gunzip 后 sha256 应等于 diff_id'
    l['mediaType']=OCI_LAYER_TAR; l['digest']=d; l['size']=len(tar)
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

**第 2 轮复跑记录值（E3，2026-12-21）**：输入 v1 的 gzip manifest（原 manifest sha256 `sha256:f37e980a…`），改写后 `sha256 = sha256:80387010…`，**与原始不同**；`diff_ids` 不变；`uncompressed tar bytes = 310784`（与 E2 的 gunzip 长度一致）。hash 随环境可不同，不变量必须为 True。
**通过判据**：`digest changed -> True`、`diff_ids unchanged -> True`、`uncompressed tar bytes` 与 E2 的 gunzip 长度一致。**这一条是文章"digest 变的原因是字节表示被改写，而不是 chunk 变少"的直接实测支撑。**

---

### E4｜CDC 分块模拟：少量字节改动 → 绝大多数 chunk 复用，但整层 sha256 必变（本地实测；明确标注为**模拟**）

```bash
python3 - <<'PY'
import hashlib, random, tarfile, io
random.seed(0)
data = bytes(random.getrandbits(8) for _ in range(2*1024*1024))          # 2 MiB 确定性数据
v2   = data[:1000*1024] + b'\x00'*4096 + data[1000*1024+4096:]            # 中间替换 4 KB
def tarbytes(payload):
    buf=io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w', format=tarfile.PAX_FORMAT) as t:
        info=tarfile.TarInfo('data.bin'); info.size=len(payload)
        t.addfile(info, io.BytesIO(payload))
    return buf.getvalue()
t1, t2 = tarbytes(data), tarbytes(v2)
print('tar sha256 differ:', hashlib.sha256(t1).hexdigest()!=hashlib.sha256(t2).hexdigest(),
      '| sizes:', len(t1), len(t2))
# gear-hash CDC 模拟（avg 8 KB, min 2 KB, max 64 KB），非 xet-core 算法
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

**第 2 轮复跑记录值（E4，2026-12-21，确定性脚本，两次复跑输出一致）**：`chunks(v1)=210, chunks(v2)=212, reused=209`；**chunk 复用率 98.6%**（209/212）、**字节复用率 99.1%**；两份 PAX tar 各 **2099200 B**，sha256 不等。（旧记录 209/210、99.5%、98.1% 来自另一版脚本，已作废，不得引用。）
**通过判据**：`tar sha256 differ -> True`，chunk 复用率 ≥ 95%，字节复用率 ≥ 90%。
**限制（必须在正文写明）**：这是用自写 gear-hash 复现的 **示意级模拟**，不是 xet-core 的真实分块算法；它只证明"chunk 层面几乎没变"与"整层 sha256 完全变了"发生在不同层面，不能用来宣称任何 `cr.hf.co` 的真实字节节省。

---

### E5｜匿名只读核对 `cr.hf.co`：线上层身份 = 未压缩 tar（只读线上探测，必跑；无登录、无写入、不下载 layer 正文）

```bash
cd /tmp/xet-exp
TAG=${TAG:-v0.34.0-x86_64-zstd}
RECORDED_INDEX=sha256:c7fd8911ee509d3bb52a91739990e3f639d5e7ce2d794e07de6aa431517110c0
TOKEN=$(curl -s "https://huggingface.co/api/registry/token?service=https%3A%2F%2Fcr.hf.co&scope=repository%3Avllm%2Fvllm%3Apull" | jq -r .token)
echo "token len: ${#TOKEN}"           # 匿名 pull token，有效期 600 s，sub=anonymous

# 1) index（4 种 Accept 都带上）
curl -s -D hdr-index.txt -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json' \
  "https://cr.hf.co/v2/vllm/vllm/manifests/$TAG" -o index.json
grep -i '^docker-content-digest' hdr-index.txt
# tag 漂移/被删时的兜底：直接用记录在案的 digest 抓取（tag 可被重指向或删除）
# 若上一步返回 404 MANIFEST_UNKNOWN，改抓：curl -s -D hdr-index.txt -H "Authorization: Bearer $TOKEN" \
#   -H 'Accept: application/vnd.oci.image.index.v1+json' \
#   "https://cr.hf.co/v2/vllm/vllm/manifests/$RECORDED_INDEX" -o index.json
jq -r '.manifests[] | [.digest, .mediaType, (.annotations["vnd.docker.reference.type"] // "-")] | @tsv' index.json

# 2) 取 amd64 子 manifest（只 GET 几十 KB 的 JSON）
MAN=$(jq -r '.manifests[] | select(.platform.architecture=="amd64" and .platform.os=="linux") | .digest' index.json | head -1)
curl -s -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json' \
  "https://cr.hf.co/v2/vllm/vllm/manifests/$MAN" -o manifest.json
jq '{mediaType, config, layers: (.layers|length), layer_media_types: ([.layers[].mediaType]|unique)}' manifest.json

# 3) 取 config（46 KB 量级，允许）
CFG=$(jq -r .config.digest manifest.json)
curl -sL -H "Authorization: Bearer $TOKEN" "https://cr.hf.co/v2/vllm/vllm/blobs/$CFG" -o config.json
sha256sum config.json | cut -d' ' -f1     # 期望去掉 'sha256:' 后 == $CFG

# 4) 逐层核对：descriptor digest 是否等于 config.rootfs.diff_ids[i]
python3 - <<'PY'
import json
m=json.load(open('/tmp/xet-exp/manifest.json')); c=json.load(open('/tmp/xet-exp/config.json'))
diffs=c['rootfs']['diff_ids']; L=m['layers']
print('layers:', len(L), 'diff_ids:', len(diffs))
print('all mediaType tar:', all(l['mediaType']=='application/vnd.oci.image.layer.v1.tar' for l in L))
print('digest==diff_id  :', sum(l['digest']==d for l,d in zip(L,diffs)), '/', len(L))
PY
```

**研究基线记录值（P6/P7/P8/P9/P14，2026-12-21）**：

- `v0.34.0-x86_64-zstd`：`docker-content-digest: sha256:c7fd8911ee509d3bb52a91739990e3f639d5e7ce2d794e07de6aa431517110c0`，`content-type: application/vnd.oci.image.index.v1+json`，`content-length: 667`；index 含 1 个 amd64 `oci.image.manifest`（`sha256:d88581b65a4a4cb9e251549d2c9326d870e6a671d28bc936b1491d54344473b2`，6329 B）+ 1 个 attestation manifest（annotations `vnd.docker.reference.type: attestation-manifest`）。
- amd64 manifest：config `sha256:ed4090fb…`（46292 B，`application/vnd.oci.image.config.v1+json`）；**40 个 layers 全是 `application/vnd.oci.image.layer.v1.tar`**；**40/40 层 `digest == diff_id`**（实验 D）。
- 第 4 层 HEAD：`content-length: 3072`，`x-xet-hash: 4e32bee1d0c4c1e0bee6eeb65dbebd9288d5fb73ad381b8290d83d131e6890ff`，`docker-content-digest: sha256:dab2da33fe40a74d9faf939b829b701aa6cfc6b4502ff68fcf716fd2973697ac`（仅 HEAD，未下载 blob 正文）。
- `v0.29.0`：**37/37** 层 `digest == diff_id`。
- config blob GET：`307 → CDN 200`，`x-xet-hash: 049788db…`，下载字节 `sha256 == sha256:ed4090fb…`（一致）。
- 权限边界：匿名 token 请求 `pull,push` 会被静默降级为 `["pull"]`（P4）；`_hf/xet-token?op=write` 返回 **401 insufficient_scope**（P12）；`op=read` 200 并暴露 `casUrl: https://cas-server-direct.xethub.hf.co`（P11）。

**通过判据**：`all mediaType tar -> True` 且 `digest==diff_id: N/N`（0.34.0 为 40/40，0.29.0 为 37/37，允许层数随 tag 更新，但必须全等）；同时响应头 `docker-content-digest` == `sha256(index 响应体字节)`（I3b，本轮复跑为 `sha256:c7fd8911…`，`sha256sum idx.json` 一致）。
**限制**：只证明"线上层是无压缩 tar、descriptor digest 就是 diff_id"；不能推出服务端如何存 chunk、如何做去重查询、GC 何时触发（仓库与公开文档均无实现细节）。**tag 漂移兜底**：tag（如 `v0.34.0-x86_64-zstd`）可被重指向或删除；遇到 404 时用记录在案的 digest `sha256:c7fd8911…`（index）或 `sha256:d88581b6…`（amd64 manifest，6329 B）直接 GET，层数 N/N 与 mediaType 全等仍是判据，但需在报告里记录实际抓到的 digest 与层数。

---

### E6｜写路径与 `--preserve-digests`：无法匿名复跑时的降级路径（**代码推断**，非实测）

**为什么不能跑**：push / 注册 / manifest PUT / `--preserve-digests` 服务端行为都需要 HF 写权限（User Access Token 或 trusted publisher OIDC），本次与后续复核均**不得**申请账号或凭据。E6 只做**固定提交 + 行号**的读码推演，并在正文明确标注"从客户端代码看/按 OCI 规范"。

**推演步骤（每一步给文件:行、要读到的语句、推出什么）**：

| 步 | 文件:行 @ `d84c46e…` | 读到的语句（要点） | 推出 |
|----|----------------------|--------------------|------|
| 1 | `helper/src/push.rs:329` | `if opts.preserve_digests { ctx.preserve().await } else { ctx.convert().await }` | 只有两条路径：默认转换、`--preserve-digests` 原样 |
| 2 | `helper/src/push.rs:546-559` | `image()` 读 config、解析 `diff_ids`、逐层 `layer()`、`m.to_tar(&diffs, sizes)`、`Plan::unchanged(bytes, to_vec(&m))` | 默认路径会**重写 manifest**；config 直接按原 digest 上传 |
| 3 | `helper/src/oci.rs:178-195` | `to_tar()`：`l.media_type = OCI_LAYER_TAR`；`l.digest = diff.clone()`；`l.size = size`；config/manifest mediaType 统一为 OCI | 层 descriptor 的 digest 被换成 `diff_id`、size 换成未压缩大小 → manifest **字节**变 |
| 4 | `helper/src/push.rs:639-668` | `layer()`：先 `self.registry.blob(diff_id)`（`HEAD /blobs/<diff_id>`，`registry.rs:350-362`）；命中即 `exists` 且**不读本地层**；否则解压流现场算 sha256，与 config 不符即 `bail!`；再登记 `Registration { digest, xet_hash, size }` | 去重探针按 `diff_id`；"少传字节"发生在**上传层**，与 manifest 字节无关 |
| 5 | `helper/src/push.rs:423-430` | `unchanged()`：`converted` 与 `original` 的 JSON 语义相等则用原始 bytes | 只有**无实际改写的 no-op** 才保住 digest（源本身已是未压缩 OCI tar 时成立） |
| 6 | `helper/src/registry.rs:315-328` | `let digest = sha256(&bytes);`；`put_manifest` 返回 `sha256(bytes)`；`push.rs:344-364` 用顶层 manifest 的返回值为最终打印 digest | manifest digest 是**提交字节**的 SHA-256，无 canonicalization |
| 7 | `helper/src/push.rs:478-536`（含 `503`、`518-522`） | 子 manifest digest 重算；attestation 的 `vnd.docker.reference.digest` 注解被改写 | 多 arch：子 manifest 变 → index 的 `manifests[].digest` 变 → **index digest 也变** |
| 8 | `helper/src/push.rs:538-544`, `576-602` | `preserve()` → `Plan::verbatim` + `raw_blob`；`Registration` 批量注册 | `--preserve-digests` 逐字节上传，digest 与 `docker push` 一致 |
| 9 | `helper/src/push.rs:396-399`, 单测 `840-882` | 缺平台报错 `cannot preserve digests: manifest ... is missing locally`；`preserve_digests_pushes_every_manifest_as_stored` 等断言 | 多 arch 保 digest 需本地先集齐全部平台 manifest；语义已被官方单测固化 |
| 10 | 文档 `containers` L80 / L93 / L211 / L222 / L224-227 | "different digests"、`--preserve-digests` 的代价、GC 与"To keep pulling an image by digest, keep a tag on it."、计费按推送时大小 | 代价与边界有**一手文档**支撑，不是我们的推论 |

**E6 的通过判据**：正文每一处"机制句"都能指到上表某一行，措辞用"从客户端代码看 / 按 OCI 规范 / 代码与规范推出的结论"，并且在**句末带 `[代码推断]` 或等价标签**；不得写成"HF 官方表示"。

**E6 明确无法验证（正文要么不说，要么写 [未验证]）**：`cr.hf.co` 服务端实现与全局去重查询；`xet-core` 真实分块算法与每秒吞吐；`/_hf/blobs` 的 `created` 语义；GC 触发时延；`--preserve-digests` 在服务端的真实结果；OCI 工具链（skopeo/crane/oras/cosign/podman/K8s）兼容性；镜像页 `Xet deduplication 56.5%` 的统计公式；`cr.hf.org` 域名归属。

---

## 3. 变体矩阵 × 受影响的 digest（技术证据门专用判定表）

| 变体 | 操作 | layer blob digest | config digest | manifest digest | index digest | 依据等级 |
|------|------|------------------|---------------|-----------------|--------------|----------|
| V0 | 基线：buildx gzip 导出（`FROM scratch` 小镜像） | `sha256:0c5d8972…`（blob 493 B） | `sha256:1ff4760f…` | `sha256:f37e980a…` | `sha256:f37e980a…`（单平台顶层即该 manifest） | **实测**（E2 复跑；layer 与 manifest 为不同值） |
| V1 | 相同内容重建 | 与 v0 一致 | 与 v0 一致 | 与 v0 一致 | 与 v0 一致 | **实测**（E2 I5 复跑：四项 digest 全同） |
| V2 | 小内容改动（big.bin +12 B） | **变**（`sha256:a7975ba8…`，blob 493→510 B） | **变**（`sha256:f824994d…`，因 `diff_ids` 变） | **变**（`sha256:25aacfe0…`） | **变** | **实测**（E2 I4 复跑） |
| V3 | 仅 metadata / ENV / LABEL | 不变（仍 `sha256:0c5d8972…`，493 B） | **变**（`sha256:a18c977e…`） | **变**（`sha256:a09bcd14…`） | **变** | **实测**（E2 I6 复跑确认：`diff_ids[0]` 仍 `sha256:1b949938…`） |
| V4 | 仅压缩表示变化（同一 tar：gzip ↔ 未压缩 tar） | **变**（gzip sha256 ↔ `diff_id`） | 不变 | **变** | **变** | **实测**（E2 I2 + E3） |
| V5 | `hf containers push` 默认（`to_tar` 改写 + mediaType 统一 OCI） | **变**（descriptor digest 换成 `diff_id`） | 通常不变（config 按原 digest 上传，除非 `diff_ids` 本就变） | **变** | **变**（多 arch 时） | **代码推断**（E6 步骤 1-7）+ **只读侧证**（E5：40/40、37/37 层已满足 digest==diff_id） |
| V6 | `hf containers push --preserve-digests` | 与源一致 | 与源一致 | 与源一致 | 与源一致（需本地集齐所有平台） | **代码推断**（E6 步骤 8-9）+ 文档 L80 |
| V7 | 多 arch index（含 attestation） | 同 V5 | 同 V5 | 子 manifest **变** | **变**（且 attestation 注解 `vnd.docker.reference.digest` 被改写） | **代码推断**（E6 步骤 7） |
| V8 | 源本身已是未压缩 OCI tar | 与源一致 | 与源一致 | 与源一致（`unchanged()` no-op） | 与源一致 | **代码推断**（E6 步骤 5） |

> 关键结论（正文必须明说并标注来源等级）：**chunk 是传输/存储层单位，不参与 digest 计算。** 内容改动会通过间接链条换掉 digest：内容变 → 层字节变 → 层 digest 变 → manifest 字节变 → manifest digest 变，且不按「改了多少 chunk」的比例缩放。chunk 改了多少只影响上传/存储字节数（文档 L224-227 的示例、pytorch.org 博客、README L40）。这一步由 E1–E4 实测 + E5 线上侧证 + E6 代码推断共同支撑，属"由代码与 OCI 规范推出"。

---

## 4. 复核通过标准（技术证据门 8 条硬门槛）

1. **不变量全绿**：E1（重排字节 → digest 变）；E2 的 I1/I2/I3a/I4/I6（I5 记录为「同环境重建一致」）；E3（表示层改写换 digest）；E4（chunk 复用 ≥95% 但整层 sha256 必变）；E5（`digest == diff_id` 全等 + I3b 顶层 index digest == sha256(index 字节)）；I7（E2/E3：仅压缩表示变化时 diff_ids 与 config digest 不变、manifest digest 变）——逐条打印为期望值。
2. **标签完整**：正文任何数字/机制句都带 **[实测]/[只读探测]/[代码推断]/[来源]** 之一；代码推断句在句末带 **[代码推断]** 或等价标签；E4 必须写明"模拟，非 xet-core"。
3. **引用可核对**：所有 `file:line` 在固定提交 `d84c46e…` 上 `sed -n` 可复现；所有外链可 200 打开（见 `article-spec.yml` 的 `sources`）。
4. **边界诚实**：pull 侧"默认只下变化 chunk"必须注明**不成立**（chunk cache 默认关，PR #34 官方更正；PR #18 冷 pull 数据：有 cache vllm 133.8/135.0 s vs 无 cache 91.2/90.0 s）；不得宣称 `--preserve-digests` 能对抗 GC（文档 L211）。
5. **无造假数字**：只允许引用本研究基线内的数字（文档 L224-227 的**假设性示例** 2 GB/100 MB、pytorch.org 博客 4 张表、PR #18 表、PR #34 更正、E2/E3/E4 的第 2 轮复跑值（310784 B、f37e980a…→80387010…、210/212 209 98.6%/99.1%）、P1–P18 状态码/响应头）。出现任何其他数字即判不通过；`research_report.md` §6.2 的旧值已作废，不得引用。
6. **适用范围不挪用**：pytorch.org 2026-12-18 的 push/存储/下载/本地盘四张表均为 `hf containers push` **默认路径**（未压缩 tar、未开 chunk cache）对比经典 registry 的实测；`--preserve-digests` 路径无公开实测（未验证）。不得把 −62%/−36%/10.0 GB/13.4 GB 挪用到 preserve 场景；文档 L224-227 的 2 GB/100 MB 须写成官方假设性示例（原文 "say you rebuild…"），不得与 pytorch.org 实测表并列为同一类硬数据。
7. **变量名不写错**：chunk cache 变量名唯一真值为 `HF_CONTAINER_CHUNK_CACHE_BYTES`（固定提交 `xet.rs:82`、README L41/L114，默认 0）；PR #34 原文旧名 `HF_IMAGE_CHUNK_CACHE_BYTES` 仅可作引文并标明「旧名」，不得作为读者可设置的变量写入正文。
8. **四类 digest 不互代且均可溯源**：v0 `layer blob digest = sha256:0c5d8972…`、`diff_id = sha256:1b949938…`、`manifest digest = sha256:f37e980a…`、`config digest = sha256:1ff4760f…`（v2 layer `a7975ba8…`；v3 layer 仍 `0c5d8972…`）四个值对应四个对象，均已在 E2 记录中同值登记；正文任何位置不得把 `f37e980a…` 写成 layer digest，也不得把 `0c5d8972…` 写成 manifest digest。

---

## 5. 正文可引用的"实测 vs 推断"清单（写作时逐条照抄，不得升级等级）

| 正文主张 | 允许的表述 | 等级 |
|----------|-----------|------|
| digest 是字节的 SHA-256，无规范化 | "按 OCI 规范，manifest digest 就是提交字节的 SHA-256；客户端代码里 `sha256()` 也是裸 SHA-256" | 规范+代码观察 |
| 默认 push 会改 digest，因为层被改写为未压缩 tar、descriptor digest 换成 `diff_id` | "从客户端代码看……"（`oci.rs:178-195`、`push.rs:546-559`） | 代码推断 |
| 线上 `vllm/vllm` 的层确实全是未压缩 tar、descriptor digest == diff_id | "2026-12-21 匿名只读抓取的 manifest/config 里，40/40（0.34.0）与 37/37（0.29.0）层 `digest == diff_id`" | 只读探测 |
| 少量字节改动 → chunk 几乎全复用但整层 sha256 变 | "用自写 gear-hash 在 2 MiB 样本上模拟：210/212 chunk、209 复用、chunk 复用 98.6%、字节复用 99.1%；这是模拟，不是 xet-core 算法" | 实测（模拟） |
| 仅表示层改写就足以换 manifest digest | "在本地按 `to_tar()` 规则改写 v1 的 gzip manifest：`sha256:f37e980a…` → `sha256:80387010…`" | 实测 |
| 上传/存储/拉取数据 | 只引文档 L224-227（**假设性示例**）、pytorch.org 博客（**仅默认路径，非 preserve**）、PR #18、PR #34、README L40-41；chunk cache 变量名用 `HF_CONTAINER_CHUNK_CACHE_BYTES`（PR #34 原文旧名仅作引文） | 一手来源 |
| 在 --preserve-digests 场景的上传/下载收益 | 不写数字，或写"无公开实测（未验证）；上传量回归 docker push 量级（文档 L80 一手声明）" | 未验证 |
| 小镜像 buildx 基线（本机） | "v0 层 blob 493 B；layer blob digest `sha256:0c5d8972…` != diff_id `sha256:1b949938…`；manifest digest `sha256:f37e980a…`、config digest `sha256:1ff4760f…`（四个不同值对应四个对象）；gunzip 后 310784 B（> big.bin 307200 B）；重跑 v1 与 v0 完全一致" | 实测（E2 复跑） |
| 服务端去重、GC、`--preserve-digests` 服务端行为 | 不写，或写"仓库不含服务端实现，未验证" | 未验证 |
