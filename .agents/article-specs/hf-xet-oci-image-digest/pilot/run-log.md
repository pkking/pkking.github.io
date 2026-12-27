# Pilot Run Log: hf-xet-oci-image-digest

## 角色、工具与决策

- 协调者：Orca worker `orca_session_id:c939164a-e2c6-40bc-856a-5c9c9c9f0b48`，task `task_8dc63e25b3cd`。
- 编排方式：Pi extensible workflow（`pi-extensible-workflows` skill），以 `agent()` / `agent.create()` 启独立角色；每次 workflow run 返回 run ID，节点带 label 与结构化返回值，工作流 journal 可查。
- 约束：除主笔 agent 外，任何角色不编辑 `source/_posts/` 正文；审稿人与法官均为只读（workflow 中显式排除 write/edit/generate_image 工具）。
- 用户确认门：Phase 1 通过后已用 `orca-ide orchestration ask` 发出确认请求（msg `msg_61571cfb5208`）。协调者停止且未回答，系统指示“Decide it yourself and say what you chose when you report”。本试点据此决定按已批准的大纲与实测计划继续，并在最终回报中说明。

## Phase 1：研究 → 大纲 → 独立大纲审查

- Workflow：`hf-xet-oci-pilot-phase1`
- Workflow run ID：`3de79bc3-4c41-457b-ab4f-4352263e4d8d`
- 脚本：`.agents/article-specs/hf-xet-oci-image-digest/pilot/phase1.js`
- 角色与结果：
  - `blog-researcher`：产出 `research_report.md`，固定提交 `huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441`。
  - `blog-outliner`（persistent handle `outliner`）：产出 `article-spec.yml` 与 `measurement_plan.md`，按 DA 意见修订 3 次。
  - `devils-advocate-r1`：REJECTED（7 项).
  - `devils-advocate-r2`：REJECTED（3 项).
  - `devils-advocate-r3`：REJECTED（1 硬 + 3 软).
  - `devils-advocate-r4`：APPROVED。
- 文件哈希（Phase 1 通过时）：
  - `article-spec.yml`：`b74e229650dae527ef30bdad173892fc31e991bedda1782212fbf0fe992bb160`
  - `measurement_plan.md`：`1acb29cf27c31f9aa12d4e0a3bf7b49f905b9d02b7793683a23b12d523ff6864`
  - `research_report.md`：`66115956f04b09087ba403c1bef8ccaf93d6dad8e7850902f445732eca1b7c27`

## Phase 2：主笔起草 → 冻结版本 → 五门独立只读审稿 → 独立法官 → 返修循环

- Workflow：`hf-xet-oci-pilot-phase2`
- Workflow run ID：`4dbba076-fb4d-48ee-a316-2c0954a1bae9`
- 脚本：`.agents/article-specs/hf-xet-oci-image-digest/pilot/phase2.js`
- 主笔：persistent handle `main-writer`（同一 agent 写初稿与全部返修）。
- 五位独立只读审稿（每轮并行、新鲜 agent、同一冻结 SHA）：`technical-evidence`、`structure`、`visual`、`citation`、`readability`；第六位独立只读法官绑定 SHA 收判决。
- 修订轮次（`pilot/revisions/rev*.md` 保存各修订稿）：
  - 轮 1：SHA `6e83ca978a38ea923bce09d02a937287d7be4380d8adfe332abd11ad93eb6686`；构建失败（日期带 +0800 在非上海时区落到 12/20）；审稿 technical-evidence PASS、structure PASS、visual FAIL、citation FAIL、readability FAIL；法官 FAIL。返修：日期改为无偏移、修复内链/移动端图与表/可读性/术语/重复等。
  - 轮 2：SHA `c50a440e1292edefdb5e97f9ded895524071051e1f659008ec03f8e8eeeb3086`；构建 PASS；technical-evidence PASS、structure PASS、visual FAIL、citation PASS、readability FAIL；法官 FAIL。返修：恢复 mermaid 响应式、压缩表 4、拆文字墙、统一格式等。
  - 轮 3：SHA `dd59e892d2c7e13731080ea958e516d4611ed5fda29de2214273803898807b02`；构建 PASS；technical-evidence PASS、structure FAIL、visual PASS、citation PASS、readability PASS；法官 FAIL（仅因 `article-spec.yml` 仍写旧 permalink `/2026/06/28/gh-aw-overview/`，与已验证的 06/27 冲突）。返修：同一主笔将 `article-spec.yml` 三处 permalink 同步为 `/2026/06/27/gh-aw-overview/`；正文 SHA 未变。
  - 轮 4：同 SHA `dd59e892…`；构建 PASS；technical-evidence PASS、structure FAIL（误判：以原始 front matter 推导 06/28，未复现 CI 构建）、visual PASS、citation PASS、readability PASS；法官 **PASS**，裁定 structure 的 must-fix 前提被事实推翻（CI ubuntu-latest UTC 构建产出 06/27，线上 06/27=200、06/28=404），并确认 spec 已同步。
- 争议结构门独立复核 + 新法官确认：
  - Workflow：`hf-xet-oci-pilot-structure-recheck`，run ID `9e55256b-80d8-4ef3-a1bc-fbe7f293502d`
  - 脚本：`pilot/phase2-verify.js`
  - 新鲜独立只读 `reviewer-structure-recheck`：PASS（自行在 `/tmp` 复现 `TZ=UTC hexo generate`，验证 5 条内链产物与线上 200，确认 `/2026/06/27/gh-aw-overview/` 正确，structure 全项通过）。
  - 新鲜独立只读 `judge-confirm`：PASS，绑定 SHA `dd59e892…`，确认五门全部 PASS（同一 SHA 上四门沿用轮 4 PASS + structure 复核 PASS），构建通过，must-fix 为空。
- 审稿记录存档：`pilot/reviews/round-1..4/{technical-evidence,structure,visual,citation,readability,judge,meta}.json`、`pilot/reviews/round-4/verification-result.json`、`pilot/reviews/phase2-workflow-result.json`。

## 最终冻结与构建证据

- 最终正文 SHA-256：`dd59e892d2c7e13731080ea958e516d4611ed5fda29de2214273803898807b02`（`source/_posts/hf-xet-oci-image-digest.md`）
- 封面：`source/_posts/hf-xet-oci-image-digest/cover.webp`，1200×630 WebP，52020 B，SHA-256 `de5b0248dc34adb872a1bfdada49fd3f416ba291e282b84a63360d5886896d18`
- 最终契约：`article-spec.yml` SHA-256 `1ca6ce5b4e2375faf7f5966ceef321f94c69bc7cd788877030965aaed7976605`；`measurement_plan.md` SHA-256 `1acb29cf27c31f9aa12d4e0a3bf7b49f905b9d02b7793683a23b12d523ff6864`；`research_report.md` SHA-256 `66115956f04b09087ba403c1bef8ccaf93d6dad8e7850902f445732eca1b7c27`
- CI 等价构建（`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate`）：退出码 0，生成 146 个文件；`public/2026/12/21/hf-xet-oci-image-digest/index.html` 存在；页面含 3 个 mermaid 块（客户端渲染为 SVG，visual 门已验）；封面相对路径正常。
- 内链核对（构建产物存在 + 线上 200）：`/2017/05/11/analysis-1/`、`/2023/08/29/stable-diffusion-webui/`、`/2026/07/05/homelab-gitops-journey/`、`/2026/02/08/dotfiles/`、`/2026/06/27/gh-aw-overview/`。
- 外链核对：16 条一手来源（`[1]`–`[16]`）由 citation 门逐一 GET 并跟随重定向，均 200 且支持原句；固定提交代码引用逐行核对通过（详见轮 4 审稿记录）。
- 技术证据：technical-evidence 门独立复跑 E0–E6 全部通过；差异见 `measurement_plan.md`；无编造 benchmark，E4 标注模拟，E6 标注代码推断。

## 后续用户预览反馈修复（revision 5）

- 触发：用户在本地预览中指出引用「序号与正文同字号、应放右上角」且「序号未按首次出现顺序，10 先于 1 出现」。
- 修复：正文 97 处引用标记改为 `<sup><a href="#ref-N">[N]</a></sup>`（HTML 实体避免 Markdown 引用解析嵌套链接），CSS 增加上标字号与垂直对齐；按正文首次出现顺序把旧编号映射重排为 1–16，`## 参考资料` 条目与隐藏 `[N]: URL` 定义同步重排，并给条目加 `<a id="ref-N"></a>` 锚点。
- 旧→新映射：10→1、11→2、1→3、12→4、4→5、7→6、6→7、3→8、9→9、13→10、14→11、15→12、5→13、2→14、8→15、16→16。
- 验证：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0；渲染页首个引用为 `<sup><a href="#ref-1">[1]</a></sup>`，正文首次出现顺序为 1..16，`<sup>` 共 97 个、无嵌套锚点/空锚点；预览服务 4100 已返回更新页面。
- 新正文 SHA-256：`2a9b6ea2bfc6e981073fe7c037b87c56c57fa54666f1d62f4412827728dec04e`；旧版存 `pilot/revisions/rev5-before-citation-format.md`，新版存 `pilot/revisions/rev5.md`。
- 备注：这是法官放行后用户直接反馈的格式修复，未重跑五门；正文语义、证据、链接与数字未变。


## 后续用户预览反馈修复（revision 6：可读性重写）

- 触发：用户反馈“文章还是比较难阅读，你参考下原博文的行文风格，好理解的多”。
- 改动：参考站内既有文章（homelab-gitops-journey、gh-aw-overview）的叙事风格重写正文；减少碎片化短句、括号标签和宽表格，保留核心判断、6 个 H2、16 条来源、5 条内链、固定提交代码证据、实测/模拟/代码推断边界；引用按新首次出现顺序重排 1-16 并保持右上角上标。
- 旧版存 `pilot/revisions/rev5.md`，重写版存 `pilot/revisions/rev6.md`；重写前占位稿存 `pilot/revisions/rev6-pre-expand.md`。
- 验证：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0；75 个 `<sup>` 引用，首次出现顺序 1..16，无嵌套锚点；未修改任何 skill。


## Phase 3：按用户补充的 Pyramid 重写（两类镜像用户）

- Workflow：`hf-xet-oci-pyramid-rewrite`，run ID `79707809-cc3a-4855-a731-1bab0ce9d837`。
- 脚本：`pilot/phase3-pyramid.js`；简报：`pilot/pyramid-brief.md`；草稿：`pilot/pyramid-draft.md`；引用展开：`pilot/expand_refs.py`。
- 主笔：单一持久 handle `main-writer-pyramid`。上一轮 Phase 2 的 handle 作用域随已完成 run `4dbba076-fb4d-48ee-a316-2c0954a1bae9` 结束，无法跨 run 恢复，故由该单一主笔完整负责本次重写与全部返修。
- 用户补充验收：首屏两类读者（使用者/制作者）各一句结论 + 谁/场景/收益代价/下一步速查表；按两类读者问题展开，原理只解释收益为何成立/不成立；digest 只在影响部署/签名时讲；manifest/diff_id 与源码细节下沉附录；不把模拟/公开数据当自己的实测；不把传得少等同一定更快。
- 轮次与判决：
  - 轮 1：SHA `dfc7e85055d5ea437d921b437b93929d5fab0dcd3436152e9323f8e9ebf16ba8`，build PASS；technical-evidence PASS、structure-pyramid PASS、visual FAIL、citation PASS、readability FAIL；法官 FAIL。
  - 轮 2：SHA `8213ae24d5ad0b665ad5e5f84b249a2cf7eb75fb03f4e3fffa234457a204b153`，build PASS；technical-evidence PASS、structure-pyramid PASS、visual FAIL、citation PASS、readability FAIL；法官 FAIL。
  - 轮 3：SHA `6a30a3f6178871fad190a337234656a92fa2af70304ecef5d593171e34d3c48d`，build PASS；五门全部 PASS；法官 PASS。
- 审稿记录：`pilot/reviews-pyramid/round-1..3/`、`pilot/reviews-pyramid/workflow-result.json`。
- 构建：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0，146 文件；`public/2026/12/21/hf-xet-oci-image-digest/index.html` 存在；标题 `cr.hf.co OCI 镜像：hf containers 省上传，pull 看缓存，digest 会变`；封面保留；2 张 mermaid 在浏览器渲染为 SVG。
- 备注：本次只更新 PR #56，不合入、不部署、不新建定期任务。


## Phase 4：ADHD 易读性与口语化重写

- Workflow：`hf-xet-oci-adhd-rewrite`，run ID `8e563319-f621-4604-9a0a-42d679f8b2ca`；最终补充盲扫 run `b186e4dd-bdec-48e7-b75b-78f245a58692`。
- 脚本/简报/诊断：`pilot/phase4-readability.js`、`pilot/readability-brief.md`、`pilot/readability-diagnosis.md`、`pilot/extract_firstscreen.py`。
- 主笔：单一持久 handle `main-writer-readability`；上一轮 handle 随已完成 run 结束无法恢复，由该单一主笔完整负责诊断、重写与全部返修。
- 诊断的 3 处打断句段：标题不是读者动作且堆术语；首屏两段+4 列速查表在 390px 需横拖且缺不适用条件；下载对照宽表+四段同义复述；指纹传导链 8 句堆 6 个相近技术对象名且结论排倒数第二句。
- 轮次与判决：
  - 轮 1：SHA `b04973e308e6…`，build PASS；technical-evidence/structure-pyramid/citation/readability FAIL、visual PASS；盲扫 FAIL；法官 FAIL（26 项 must-fix）。
  - 轮 2：SHA `c1d0288785cf…`，build PASS；仅 readability FAIL；盲扫 PASS；法官 FAIL（17 项）。
  - 轮 3：SHA `117e35547af8…`，build PASS；仅 readability FAIL；盲扫 PASS；法官 FAIL（12 项）。
  - 轮 4：SHA `22499b5beb99e2321f9e0865844f7525c8c0a118fe2b18ea897f509175a40f7d`，build PASS；五门全部 PASS；盲扫 PASS；法官 PASS。
- 最终补充盲扫（截图+文本，run `b186e4dd-bdec-48e7-b75b-78f245a58692`）：独立只读 agent 只看 390×844 渲染首屏截图与渲染文本，复述两类收益、不适用条件与下一步；PASS（附 3 条非阻断读出声打磨建议）。不是用户测试，不代表所有 ADHD 人群。
- 审稿记录：`pilot/reviews-adhd/`（round-1..4、workflow-result.json、blind-final-result.json）；修订稿：`pilot/readability-revisions/`。
- 构建：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0，146 文件；2 张 mermaid；封面保留；标题 `拉镜像不用换客户端，反复重建大镜像能省上传`。
