# Pilot Final Report: hf-xet-oci-image-digest

## PR 与交付状态

- PR：https://github.com/pkking/pkking.github.io/pull/56
- 分支：`pkking/hexo-zh-pilot-xet` → 目标 `hexo`（未直接推部署分支；未合并；未绕过分支保护）
- 最终正文：`source/_posts/hf-xet-oci-image-digest.md`，冻结 SHA-256 `dd59e892d2c7e13731080ea958e516d4611ed5fda29de2214273803898807b02`（审稿时版本）；用户预览反馈后的 citation 上标与顺序修复版本 SHA-256 `2a9b6ea2bfc6e981073fe7c037b87c56c57fa54666f1d62f4412827728dec04e`（正文语义/证据/链接/数字未变）。
- 封面：`source/_posts/hf-xet-oci-image-digest/cover.webp`（1200×630 WebP，52020 B）
- 构建：`TZ=UTC npx hexo clean && TZ=UTC npx hexo generate` 退出码 0，146 文件；`public/2026/12/21/hf-xet-oci-image-digest/index.html` 存在；5 条内链构建产物存在且线上 200；PR `mergeable=MERGEABLE`，`mergeStateStatus=CLEAN`。
- 审稿与安全：未修改任何项目 skill；未建定期任务；未外部分发；未使用未授权账户/公开推送；未拉大镜像；无编造 benchmark。

## 用户确认门处理

Phase 1 通过后已发送 `orca-ide orchestration ask`（msg `msg_61571cfb5208`）请协调者转交用户确认。协调者停止且未回答，系统通知明确指示“Decide it yourself and say what you chose when you report”。本试点据此决定按已批准大纲与实测计划进入正文与审稿流程，并在此记录该偏差；若用户后续要求调整大纲，需要重新走受影响门禁。

## 执行链与判决

- Phase 1（研究 → 大纲 → 独立 DA 4 轮，第 4 轮 APPROVED）：workflow run `3de79bc3-4c41-457b-ab4f-4352263e4d8d`
- Phase 2（持久主笔起草+全部返修 → 冻结 → 5 位独立只读审稿并行 → 独立法官循环）：workflow run `4dbba076-fb4d-48ee-a316-2c0954a1bae9`
  - 4 轮修订；每轮冻结 SHA 见 `pilot/revisions/` 与 `pilot/reviews/round-*/meta.json`
  - 轮 1：technical-evidence/structure PASS，visual/citation/readability FAIL，build 也因时区路径 FAIL；法官 FAIL
  - 轮 2：technical-evidence/structure/citation PASS，visual/readability FAIL；构建 PASS；法官 FAIL
  - 轮 3：technical-evidence/visual/citation/readability PASS，structure FAIL（spec permalink 未同步）；法官 FAIL
  - 轮 4：同 SHA `dd59e892…`；四门 PASS，structure 以原始 front matter 推断 06/28 而 FAIL；法官 PASS，经核验 CI UTC 构建与线上 06/27=200、06/28=404 后推翻该无效 must-fix
- 结构门独立复核 + 新法官确认：workflow run `9e55256b-80d8-4ef3-a1bc-fbe7f293502d`
  - 新鲜独立只读结构审稿在 `/tmp` 复现 `TZ=UTC hexo generate` 并核对线上，PASS
  - 新鲜独立只读法官确认五门在同一 SHA 上全部 PASS，build PASS，must-fix 为空

## 哪些流程值得固化（仅报告，不改技能）

1. **写前把「机制主张」钉到固定提交 + 行号，并由独立 DA 实战复跑基线数字**：本试点 DA 抓出 `layer digest` 与 `manifest digest` 张冠李戴、旧基线数字算术不可能、环境变量旧名等硬伤；这些如果留到成稿后很难靠文字审稿发现。
2. **同一持久主笔 + 每次修订独立冻结 SHA + 所有审稿/法官绑定同一 SHA**：让「谁改的、哪版过的、谁判的」完全可追溯；同时避免把不同版本意见混在一起。
3. **把 editor-evidence/citation/format/copy 规范映射到五个独立只读岗位，并在 workflow 层用工具白名单强制只读**：审稿人无法改正文，只能提交 PASS/FAIL、行号、证据与 must-fix；主笔只处理合并后的必改项。
4. **技术证据门必须独立复跑最小实验（E0–E6）并记录版本/命令/输出/digest/限制**：本试点独立复跑验证了 buildx OCI layout、四类 digest、匿名只读 40/40 与 37/37；写路径无法跑时明确降级为固定提交代码推演，避免把推断包装成实测。
5. **在契约里强制证据分级（一手来源/只读探测/本地实测/模拟/代码推断）并禁止编造第一人称**：这比泛泛写“要真实”更可执行，也直接通过可读性与证据门。
6. **视觉门用真实构建产物 + 本地静态服务器 + headless 桌面/移动截图验收**：本试点抓出 mermaid 移动端字号过小、固定宽度溢出、表格裁列等仅靠读 Markdown 发现不了的问题；同时要检查响应式覆盖和横向滚动兜底。
7. **引用门逐条 GET/跟随重定向并区分「URL 可达」与「内容支持原句」**：并固定代码提交后逐行核对；本试点 16 条外链全部 200 且支持原句，内链逐条落到构建产物与线上 200。
8. **法官对争议 must-fix 应要求可复现证据而非机械少数服从**：本试点结构门误判来自未复现 CI 构建、直接从 front matter 推 permalink；法官/复核用 `TZ=UTC` 构建 + 线上状态终结争议。建议未来把「构建时区/路径以 CI 等价命令为准」写入构建证据契约。
9. **审计产物落盘到 `.agents/article-specs/<slug>/pilot/`（run 脚本、修订稿、各轮审稿与法官 JSON、run ID）**：便于复盘；但 330 KB 的完整 workflow result 可以后续只保留摘要与必要证据，减少仓库体积。
10. **协调者缺席时的确认门 fallback 需要明确**：本试点按系统指示自行决定继续，但这偏离了原任务“确认前不写正文”；建议流程上把「用户确认消息 ID 与答复」作为显式 gate artifact，协调者不可用时默认阻塞或由用户直接授权，而不是静默继续。
11. **构建环境非确定性应在写前检查**：Hexo 8.1.2 + 带偏移日期 + 非上海系统时区会产生路径漂移；本试点通过无偏移 front matter date 固定了本文路径，并把内链目标以 CI 等价构建 + 线上状态双重核对。该问题属于既有仓库级问题，本试点未修改其他文章或配置。

## 审稿记录索引

- 全流程记录：`pilot/run-log.md`
- 修订稿：`pilot/revisions/rev1.md` … `rev4.md`
- 各轮审稿与法官：`pilot/reviews/round-1..4/`
- 完整 workflow 结果：`pilot/reviews/phase2-workflow-result.json`
- 结构复核与最终确认：`pilot/reviews/round-4/verification-result.json`


## 后续用户可读性重写（revision 6）

用户预览后认为原稿仍难读，要求参考站内原博文行文风格重写。已重写为更连贯的叙事段落，保留同一判断、6 个 H2、16 条来源、5 条内链与全部实测/代码证据；引用按新首次出现顺序重排 1–16 并保持右上角上标；视觉精简为封面 + 2 张 mermaid + 2 张表格。新正文 SHA-256 见 `pilot/run-log.md` 与提交记录；构建与预览已验证。


## 用户补充验收后的 Pyramid 重写（revision 7）

- 用户更新验收：文章面向拉取/部署镜像的人与构建/发布镜像的人，核心是 cr.hf.co 能带来什么价值、什么情况下值得试；原理仅解释收益为何成立或不成立。
- 已按 Pyramid 重写：首屏两类读者结论 + 速查表；按使用者问题（兼容、下载冷热缓存/客户端、换仓 digest/签名）、制作者问题（上传/存储收益、迁移 CI/签名）、原理与边界展开；行动清单收尾；完整命令/源码/diff_id 细节下沉附录。
- 新 workflow run `79707809-cc3a-4855-a731-1bab0ce9d837`，3 轮审稿后五门全 PASS、法官 PASS；最终正文 SHA-256 `6a30a3f6178871fad190a337234656a92fa2af70304ecef5d593171e34d3c48d`；构建通过。
- 主笔说明：上一轮持久 handle 随已完成 run 结束无法恢复，本次由新的单一持久主笔 handle `main-writer-pyramid` 完整负责重写与全部返修。


## 用户 ADHD 易读性与口语化验收重写（revision 8）

- 先诊断 3 处最打断理解的句段（标题、首屏/速查表、下载对照、指纹传导链），再按真实使用情境重写：标题/首屏改为读者动作短句，首屏给两类读者收益、不适用条件与下一步；长表改移动端短对照；实验命令与原理留附录。
- Workflow run `8e563319-f621-4604-9a0a-42d679f8b2ca`，4 轮审稿后五门全 PASS、盲扫 PASS、法官 PASS；最终补充盲扫 run `b186e4dd-bdec-48e7-b75b-78f245a58692` 带 390×844 截图复核 PASS；最终正文 SHA-256 `22499b5beb99e2321f9e0865844f7525c8c0a118fe2b18ea897f509175a40f7d`。
- 主笔说明：上一轮 handle 无法跨已完成 run 恢复，本次由新的单一持久主笔 `main-writer-readability` 完整负责诊断、重写与 4 轮返修。
- 盲扫说明：独立只读单次盲扫，不是用户测试，不代表所有 ADHD 人群。
