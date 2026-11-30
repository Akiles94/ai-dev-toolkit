import type { BlockCost } from "./retro-cost.ts";
import type { Digest } from "./retro-digest.ts";

const usd = (value: number | undefined) =>
  value === undefined ? "unpriced" : `$${value.toFixed(2)}`;

function costLines(cost: BlockCost): string[] {
  if (!cost.known) return [`    ${cost.missing}`];
  const rows = cost.rows.map((r) => {
    const t = r.tokens;
    const minutes = Math.round(cost.minutes[r.agent] ?? 0);
    return `    ${r.agent} · ${r.model}: ${t.fresh} fresh, ${t.cacheRead + t.cacheWrite} cached, ${t.output} output · ${usd(r.costUSD)} · ${minutes} min`;
  });
  const total = cost.totalUSD === undefined ? "incomplete" : usd(cost.totalUSD);
  return [
    ...rows,
    `    Total ${total} (${cost.source}; ${usd(cost.gapUSD)} of the recorded total outside every step)`,
    ...cost.warnings.map((w) => `    ⚠ ${w}`),
  ];
}

function taskLines(digest: Digest): string[] {
  if (digest.tasks === "not available") {
    return [
      "Workflow records: none in this project, so review and cost per block are not available.",
    ];
  }
  return digest.tasks.flatMap((t) => [
    `  ${t.task}`,
    `    Review passes: ${
      Object.entries(t.passes)
        .map(([id, n]) => `${id} ${n}`)
        .join(", ") || "not available"
    } · QA passes: ${t.qaPasses}`,
    `    Findings: ${
      Object.entries(t.findings)
        .map(([k, n]) => `${n} ${k}`)
        .join(", ") || "none recorded"
    }`,
    ...costLines(t.cost),
  ]);
}

function adviceLines(digest: Digest): string[] {
  const costs = (digest.defectCosts ?? []).map(
    (d) =>
      `  ${d.stage}: ${d.defects} defects · ${d.perDefectUSD === undefined ? d.note : `${usd(d.perDefectUSD)} each`}`,
  );
  const advice = (digest.advice ?? []).map(
    (a) => `  ${a.agent}: ${a.from} → ${a.to}, ${a.why} (${a.evidence.join(", ")})`,
  );
  return [
    ...(costs.length ? ["", "Cost per defect, by the stage that caught it:", ...costs] : []),
    ...(advice.length ? ["", "Model advice (models.agents in .aidt/config.json):", ...advice] : []),
    ...(digest.lessons?.length
      ? ["", "Lessons judged:", ...digest.lessons.map((l) => `  ${l.id}: ${l.verdict}, ${l.why}`)]
      : []),
    ...(digest.rejected?.length
      ? [
          "",
          "Rejected before, not proposed again:",
          ...digest.rejected.map((r) => `  ${r.id}: ${r.reason} (${r.at.slice(0, 10)})`),
        ]
      : []),
  ];
}

/** The digest for a person. Candidates are not verdicts: the agent reads them before concluding. */
export function formatReport(digest: Digest): string {
  const { scope } = digest;
  const lines = [
    `Retro · ${scope.commits} commits${scope.since ? ` since ${scope.since}` : ""}`,
    ...(scope.partial ? [`⚠ ${scope.partial}`] : []),
    ...digest.notes,
    "",
    "Figures (n cases · source):",
    ...digest.figures.map(
      (f) =>
        `  ${f.name}: ${f.value ?? f.note} · n=${f.n} · ${f.source}${f.cases ? ` · ${f.cases.join(", ")}` : ""}`,
    ),
    "",
    `Correction candidates (heaviest first):`,
    ...digest.candidates.map(
      (c) =>
        `  ${c.sha} ${c.subject} · ${c.lines} lines, ${c.ageDays} days old · ${c.testTouched ? "test" : "no test"}${c.chain > 1 ? ` · chain ${c.chain}` : ""} · ${c.released ? "reached a release" : "never left the branch"}${c.lesson ? ` · a lesson existed (${c.lesson})` : ""}`,
    ),
    ...(digest.more > 0 ? [`  +${digest.more} more, counted only`] : []),
    `Chains: ${digest.chains.map((c) => c.join(" → ")).join(" · ") || "none"}`,
    `Not traceable (only add lines): ${digest.notTraceable.length}${digest.notTraceable.map((c) => `\n  ${c.sha} ${c.subject}`).join("")}`,
    "",
    "Blocks:",
    ...taskLines(digest),
    ...(digest.inProgress.length
      ? [`In progress (left out): ${digest.inProgress.join(", ")}`]
      : []),
    ...(digest.unreadable.length ? [`Could not read: ${digest.unreadable.join(", ")}`] : []),
    ...adviceLines(digest),
  ];
  return lines.join("\n");
}
