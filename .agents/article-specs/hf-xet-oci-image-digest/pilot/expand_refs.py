#!/usr/bin/env python3
"""Expand {{key}} citations in pilot/pyramid-draft.md into sequential superscript
links + ## 参考资料, and write source/_posts/hf-xet-oci-image-digest.md.
"""
import re, sys, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
DRAFT = os.path.join(ROOT, '.agents', 'article-specs', 'hf-xet-oci-image-digest', 'pilot', 'pyramid-draft.md')
OUT = os.path.join(ROOT, 'source', '_posts', 'hf-xet-oci-image-digest.md')

SOURCES = {
 'hf-docs': ('Hugging Face Containers 官方文档（digest 与 --preserve-digests、GC、计费、限额）', 'https://huggingface.co/docs/hub/containers'),
 'oci-spec': ('OCI image-spec config.md（DiffID 与 layer digest 的区别）', 'https://raw.githubusercontent.com/opencontainers/image-spec/main/config.md'),
 'oci-rs': ('固定提交 helper/src/oci.rs（to_tar、sha256）', 'https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/oci.rs'),
 'registry-rs': ('固定提交 helper/src/registry.rs（manifest digest = sha256(bytes)、x-xet-hash）', 'https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/registry.rs'),
 'cli-py': ('固定提交 src/hf_container/cli.py（--preserve-digests 帮助文案）', 'https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/src/hf_container/cli.py'),
 'xet-dedup': ('Hugging Face Xet 去重文档（CDC 约 64 KB、64 MB block）', 'https://huggingface.co/docs/hub/xet/deduplication'),
 'xet-index': ('Hugging Face Xet 概览', 'https://huggingface.co/docs/hub/xet/index'),
 'hf-repo': ('huggingface/hf-containers 仓库（Apache-2.0）', 'https://github.com/huggingface/hf-containers'),
 'push-rs': ('固定提交 helper/src/push.rs（分叉、preserve、layer 探针、单测）', 'https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/push.rs'),
 'vllm-page': ('vllm/vllm Container Repo 示例页（页面字段 56.5%）', 'https://huggingface.co/containers/vllm/vllm'),
 'readme': ('固定提交 README.md（2 GB/100 MB 示例、chunk cache 默认关闭）', 'https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/README.md'),
 'pytorch-blog': ('PyTorch / vLLM / Hugging Face 合作声明（pytorch.org，2026-12-18）', 'https://pytorch.org/blog/pytorch-and-vllm-partner-with-hugging-face-on-xet-optimized-container-images/'),
 'xet-rs': ('固定提交 helper/src/xet.rs（HF_CONTAINER_CHUNK_CACHE_BYTES 默认 0）', 'https://raw.githubusercontent.com/huggingface/hf-containers/d84c46eb55d7c9fabc7f35201f6fd7ef07d39441/helper/src/xet.rs'),
 'pr34': ('hf-containers PR #34：pull 默认整层下载的官方更正（2026-12-01 合入）', 'https://github.com/huggingface/hf-containers/pull/34'),
 'pr18': ('hf-containers PR #18：chunk cache 默认关闭与冷 pull 实测', 'https://github.com/huggingface/hf-containers/pull/18'),
 'hf-changelog': ('Hugging Face Changelog：Enable Container Repos（2026-12-04）', 'https://huggingface.co/changelog/enable-container-repos'),
}

def main():
    if not os.path.exists(DRAFT):
        print('ERROR: missing draft ' + DRAFT, file=sys.stderr)
        return 1
    text = open(DRAFT).read()
    # If draft still contains a generated references section, strip from marker.
    text = re.split(r'\n## 参考资料\n', text, maxsplit=1)[0].rstrip() + '\n'
    order = []
    in_fence = False
    for line in text.splitlines():
        if re.match(r'^\s*```', line):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        for m in re.finditer(r'\{\{([a-z0-9-]+)\}\}', line):
            k = m.group(1)
            if k not in SOURCES:
                print('ERROR: unknown citation key {{%s}}' % k, file=sys.stderr)
                return 2
            if k not in order:
                order.append(k)
    missing = [k for k in SOURCES if k not in order]
    if missing:
        print('ERROR: missing citation keys: ' + ', '.join(missing), file=sys.stderr)
        return 3
    mapping = {k: i + 1 for i, k in enumerate(order)}

    out_lines = []
    in_fence = False
    for line in text.splitlines(keepends=True):
        if re.match(r'^\s*```', line):
            in_fence = not in_fence
            out_lines.append(line)
            continue
        if in_fence:
            out_lines.append(line)
            continue
        def repl(m):
            n = mapping[m.group(1)]
            return '<sup><a href="#ref-%d">&#91;%d&#93;</a></sup>' % (n, n)
        out_lines.append(re.sub(r'\{\{([a-z0-9-]+)\}\}', repl, line))
    result = ''.join(out_lines)
    refs = ['\n## 参考资料\n\n']
    for k in order:
        n = mapping[k]
        title, url = SOURCES[k]
        refs.append('- <a id="ref-%d"></a>&#91;%d&#93; %s: %s\n' % (n, n, title, url))
    refs.append('\n')
    for k in order:
        n = mapping[k]
        title, url = SOURCES[k]
        refs.append('[%d]: %s\n' % (n, url))
    result += ''.join(refs)
    open(OUT, 'w').write(result)
    print('expanded %d citation markers, %d sources; wrote %s' % (len(re.findall(r'<sup><a href="#ref-', result)), len(order), OUT))
    return 0

if __name__ == '__main__':
    sys.exit(main())
