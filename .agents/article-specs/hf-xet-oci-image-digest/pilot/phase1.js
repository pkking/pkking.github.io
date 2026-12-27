// Phase 1 pilot workflow: research -> outliner -> independent devils-advocate loop.
// No article body may be written in this phase.

const WORK = "/home/lcr/orca/workspaces/pkking.github.io/bannerfish";
const SLUG = "hf-xet-oci-image-digest";
const SPEC_DIR = WORK + "/.agents/article-specs/" + SLUG;

const RESEARCH_SCHEMA = {
  type: "object",
  required: ["path", "fixedCommit", "relationSummary", "keyFindings", "limitations", "internalLinks"],
  properties: {
    path: { type: "string" },
    fixedCommit: { type: "string" },
    relationSummary: { type: "string" },
    keyFindings: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
    internalLinks: { type: "array", items: { type: "string" } },
    toolsChecked: { type: "array", items: { type: "string" } }
  }
};

const OUTLINER_SCHEMA = {
  type: "object",
  required: ["specPath", "measurementPlanPath", "coreClaim", "structureSummary", "measurementSummary"],
  properties: {
    specPath: { type: "string" },
    measurementPlanPath: { type: "string" },
    coreClaim: { type: "string" },
    structureSummary: { type: "array", items: { type: "string" } },
    measurementSummary: { type: "array", items: { type: "string" } }
  }
};

const DA_SCHEMA = {
  type: "object",
  required: ["verdict", "critiquePath", "mustFix", "summary"],
  properties: {
    verdict: { type: "string", enum: ["APPROVED", "REJECTED"] },
    critiquePath: { type: "string" },
    mustFix: { type: "array", items: { type: "string" } },
    summary: { type: "string" }
  }
};

phase("research");

const researchPrompt = [
  "You are the blog-researcher role in the project's mandated multi-agent publishing pipeline.",
  "Working directory: " + WORK + ". Do not edit anything under source/. Do not write the article body.",
  "First read these files in full:",
  "- .agents/skills/blog-researcher/SKILL.md",
  "- .agents/ARCHITECTURE.md",
  "- AGENTS.md",
  "- .agents/skills/blog-writer/references/frontmatter-template.md",
  "",
  "Topic slug: " + SLUG + ".",
  "Topic: Hugging Face's Xet-backed OCI image registry at cr.hf.co (note: cr.hf.co, NOT cr.hf.org and NOT huggingface.co).",
  "Focus question: why uploading fewer changed chunks can affect the image digest, and when should the digest be preserved?",
  "Starting points:",
  "- https://huggingface.co/docs/hub/containers",
  "- https://huggingface.co/containers/vllm/vllm",
  "- https://github.com/huggingface/hf-containers",
  "",
  "Hard requirements:",
  "1. Verify the actual relationship among these three sources from primary evidence. Do not describe it as a PyTorch/vLLM joint release unless you find precise first-hand evidence. Record exact quotes with URL, final URL after redirects, HTTP status, and access date (today is 2026-12-21).",
  "2. Inspect the hf-containers repository at a fixed commit SHA (clone into /tmp or use GitHub API; record the full SHA). Find core code for the registry, Xet storage/chunking, manifest/layer digest computation, and upload/dedup behavior. Record file paths + line numbers and quote core snippets. Clearly separate code-observed facts from inference.",
  "3. Probe cr.hf.co read-only where possible (HEAD/GET /v2/, documented token flow). No login, no account creation, no public pushes, no large image pulls. Record exact requests, status codes, headers, and auth boundaries. If blocked, record the limitation honestly.",
  "4. Search public primary statements (HF docs/blog/changelog/repo README/issues/PRs) about the motivation for Xet-backed OCI (dedup, transfer, storage, speed). Every motivation must be a verifiable public statement with URL + quote, or explicitly labeled as inference. Never fabricate benchmarks or first-person experience.",
  "5. Collect community caveats, issues, conflicts, and boundaries: when not to use this, risks of digest changes, OCI tooling compatibility.",
  "6. Internal overlap check: scan source/_posts and list relevant internal links using generated permalink paths (/YYYY/MM/DD/slug/ derived from each post's front matter date).",
  "7. Check local experiment feasibility without heavy traffic: docker client/server 29.10.2 is installed; curl, jq, python3 are available; skopeo/crane/oras are absent. Identify minimal local experiments that can be run (e.g. tiny scratch image OCI layout/manifest digest checks, local change-and-reupload variants, code-level chunk simulation) and what cannot be verified without auth/write access. Do not pull large images such as vllm/vllm.",
  "8. Write " + SPEC_DIR + "/research_report.md (create directories) with the four required sections of blog-researcher plus sections: '固定提交代码证据', '只读探测与实验可行性', and '写作边界/禁止推断'.",
  "",
  "Return only a concise structured summary, not the full report."
].join("\n");

const research = await agent(researchPrompt, {
  label: "blog-researcher",
  contextFiles: ["project"],
  outputSchema: RESEARCH_SCHEMA
});
log("Research complete: " + research.path + " fixedCommit=" + research.fixedCommit);

phase("outline");

const outliner = agent.create({
  name: "outliner",
  label: "blog-outliner",
  contextFiles: ["project"]
});

const outlinerPrompt = [
  "You are the blog-outliner role in the project's mandated multi-agent publishing pipeline.",
  "Working directory: " + WORK + ". Do not edit anything under source/. Do not write the article body.",
  "Read in full: .agents/skills/blog-outliner/SKILL.md, .agents/ARCHITECTURE.md, AGENTS.md, .agents/skills/blog-writer/references/article-spec-template.yml, and " + SPEC_DIR + "/research_report.md.",
  "Also inspect one existing spec under .agents/article-specs/ to match project conventions.",
  "",
  "Produce " + SPEC_DIR + "/article-spec.yml and " + SPEC_DIR + "/measurement_plan.md.",
  "",
  "Content requirements:",
  "- Follow blog-outliner's 6+1 core judgment checks and SCQA story arc.",
  "- Overall article shape (user override): 总分总; opening gives the judgment; middle follows Why -> What -> How; ending gives selection guidance and next steps.",
  "- Core claim must be one sharp, falsifiable/arguable sentence about Xet-backed OCI chunk upload vs image digest and when to preserve digest. Include 2+ industry misconceptions, 3+ real hard cases/data from research_report, explicit trade-offs/boundaries, and a concrete reader action.",
  "- Format for readers with ADHD: short paragraphs, conclusion first, informative subheadings, terms explained when used, plain language; no fabricated first-person experience. Any first-person sentence must correspond to an actual experiment/output that the draft can cite; otherwise use verifiable statements or explicitly label inference.",
  "- Use at least 6 high-quality primary sources with exact URLs verified in research_report.md and assigned roles. Do not invent sources. Mark every motivation as public statement or explicit inference, matching research evidence. Never frame it as a PyTorch/vLLM joint release unless the researcher found precise first-hand evidence.",
  "- Structure: each H2 framed as a reader question/informative heading, each with mapped evidence (code with fixed commit + lines, experiment, or source). Include a panorama/overview before deep code, and require a plain-language explanation after every code block. Include >=4 internal links with real generated permalink paths.",
  "- Visual plan: cover.webp + >=3 content visuals; prefer mermaid/architecture/tables. Every core argument should be directly supported by a mechanism diagram or comparison table. Captions must state the basis and distinguish schematic (示意) vs measured (实测).",
  "- Map applicable editor-evidence, editor-format, editor-citation, editor-copy norms onto the five independent reviewer gates: (1) technical evidence, (2) structure, (3) visual, (4) citation, (5) readability. Reflect the user-priority rules: independent read-only reviewers, short paragraphs, no fabricated first-person.",
  "- Include the standard fields: slug, title, audience, reader_problem, core_claim, positioning, story_arc, tone, concepts, sources, citation_policy, structure, visual_plan, measurement_plan, faq, internal_links, review_passes, regeneration_policy, revision_log.",
  "",
  "Measurement plan requirements (write " + SPEC_DIR + "/measurement_plan.md and summarize it in article-spec.yml):",
  "- Concrete, minimal, reproducible experiments for the technical-evidence reviewer, directly testing the focus question: why fewer changed chunks can affect digest and when to preserve digest.",
  "- Record tool versions, exact commands, expected outputs, manifest/layer digests, and experiment limits.",
  "- Prefer read-only or local experiments; no unauthorized accounts, no public pushes, no large image pulls (avoid vllm/vllm and other large images). Use tiny scratch/local OCI artifacts where possible.",
  "- Include variant matrix (e.g. identical rebuild, small content change, metadata/env change, compressed layer change) and state which digest (config, layer, manifest) each variant can affect; distinguish local OCI layout/docker save evidence from code deduction.",
  "- If the write path to cr.hf.co cannot be run without authorization, specify fallback: step-by-step explanation from hf-containers at fixed commit with file+line numbers, clearly distinguishing actually run parts from code deduction.",
  "- Explicitly forbid fabricated benchmarks and unverified claims.",
  "",
  "Ensure YAML is valid. Return a concise structured summary, not the full files."
].join("\n");

let outline = await outliner.send(outlinerPrompt, { outputSchema: OUTLINER_SCHEMA });
log("Outline created: " + outline.specPath);

phase("devils-advocate");
const verdicts = [];
let approved = false;

for (let round = 1; round <= 4; round++) {
  const daPrompt = [
    "You are the independent devils-advocate role in the project's mandated multi-agent publishing pipeline. Round " + round + ".",
    "Working directory: " + WORK + ".",
    "Read in full: .agents/skills/devils-advocate/SKILL.md, " + SPEC_DIR + "/article-spec.yml, " + SPEC_DIR + "/measurement_plan.md, " + SPEC_DIR + "/research_report.md, AGENTS.md, .agents/ARCHITECTURE.md.",
    "",
    "Perform a ruthless audit of the outline and measurement plan:",
    "1. Claims: is core_claim a sharp, non-generic, evidence-grounded judgment? Does it address why fewer changed chunks affect digest and when to preserve digest?",
    "2. Friction/boundaries: >=2 real misconceptions, explicit trade-offs and when NOT to use, no hype-only framing.",
    "3. Cognitive/code: panorama before deep code, plain-language explanation required after every code block, fixed commit + line numbers tied to claims, actual run vs code deduction distinguished.",
    "4. Evidence/citations: >=6 primary sources, every H2 supported, no unsupported PyTorch/vLLM joint-release framing, every motive is public statement or marked inference, no fabricated first-person experience or benchmark.",
    "5. Measurement plan: feasible with local Docker 29.10.2 / curl / jq / python3, minimal and safe (no large image pulls, no unauthorized account, no public push), records versions/commands/outputs/digests/limits, has code-deduction fallback with fixed commit + lines.",
    "6. User requirements: 总分总 opening judgment, Why -> What -> How, ending selection + next steps, ADHD-scannable short paragraphs, useful subheadings, terms explained, core arguments backed by mechanism diagram or comparison table, captions state basis and distinguish schematic vs measured, >=4 verified internal links.",
    "",
    "Write the critique to " + SPEC_DIR + "/advocate_critique.md in the format required by the devils-advocate SKILL, prominently showing [APPROVED] or [REJECTED]. Reject if any hard constraint fails. Give specific must-fix items if rejected.",
    "Return concise structured verdict only."
  ].join("\n");

  const da = await agent(daPrompt, {
    label: "devils-advocate-r" + round,
    contextFiles: ["project"],
    outputSchema: DA_SCHEMA
  });
  verdicts.push({ round, verdict: da.verdict, critiquePath: da.critiquePath, mustFix: da.mustFix, summary: da.summary });
  log("Devil's advocate round " + round + ": " + da.verdict);

  if (da.verdict === "APPROVED") {
    approved = true;
    break;
  }

  const fixPrompt = [
    "The independent devils-advocate REJECTED your outline in round " + round + ".",
    "Read the critique at " + SPEC_DIR + "/advocate_critique.md and the current article-spec.yml / measurement_plan.md.",
    "Apply every must-fix item rigorously while preserving verified research evidence and user requirements. Do not invent sources, benchmarks, or first-person experience.",
    "Rewrite " + SPEC_DIR + "/article-spec.yml and " + SPEC_DIR + "/measurement_plan.md, and append the revision reason to revision_log.",
    "Return the updated concise structured summary."
  ].join("\n");
  outline = await outliner.send(fixPrompt, { outputSchema: OUTLINER_SCHEMA });
}

return {
  approved,
  research,
  outline,
  verdicts,
  specPath: outline.specPath,
  measurementPlanPath: outline.measurementPlanPath,
  specDir: SPEC_DIR
};
