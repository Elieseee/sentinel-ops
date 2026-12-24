import type {
  ManifestDiffPlan,
  ManifestMonitorSpec,
  ManifestSpec,
  Monitor,
} from "./types.js";

function parseScalar(raw: string): string | number | boolean | null {
  const trimmed = raw.trim();
  if (trimmed === "null" || trimmed === "~") return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseInlineArray(raw: string): Array<string | number | boolean> {
  const inner = raw.trim().slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(",").map((part) => {
    const val = parseScalar(part);
    return val === null ? "" : val;
  });
}

function assignField(target: Record<string, unknown>, key: string, rawVal: string): void {
  const val = rawVal.trim();
  if (val.startsWith("[") && val.endsWith("]")) {
    target[key] = parseInlineArray(val);
    return;
  }
  target[key] = parseScalar(val);
}

function splitKeyValue(line: string): [string, string] | null {
  const idx = line.indexOf(":");
  if (idx <= 0) return null;
  return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
}

export function parseSentinelYaml(source: string): Record<string, unknown> {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const root: Record<string, unknown> = { monitors: [] };
  const monitors = root.monitors as Array<Record<string, unknown>>;
  let current: Record<string, unknown> | null = null;
  let currentListKey: string | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = rawLine.length - rawLine.trimStart().length;

    if (indent === 0) {
      current = null;
      currentListKey = null;
      const kv = splitKeyValue(trimmed);
      if (kv && kv[0] !== "monitors") assignField(root, kv[0], kv[1]);
      continue;
    }

    if (trimmed.startsWith("- ") && indent <= 4) {
      current = {};
      currentListKey = null;
      monitors.push(current);
      const kv = splitKeyValue(trimmed.slice(2));
      if (kv) assignField(current, kv[0], kv[1]);
      continue;
    }

    if (!current) continue;
    if (trimmed.startsWith("- ") && currentListKey) {
      const list = (current[currentListKey] as Array<Record<string, unknown>>) ?? [];
      const item: Record<string, unknown> = {};
      const kv = splitKeyValue(trimmed.slice(2));
      if (kv) assignField(item, kv[0], kv[1]);
      list.push(item);
      current[currentListKey] = list;
      continue;
    }

    const kv = splitKeyValue(trimmed);
    if (!kv) continue;
    if (kv[1] === "") {
      currentListKey = kv[0];
      current[currentListKey] = [];
    } else if (indent >= 6 && currentListKey && Array.isArray(current[currentListKey])) {
      const list = current[currentListKey] as Array<Record<string, unknown>>;
      if (list.length > 0) assignField(list[list.length - 1], kv[0], kv[1]);
    } else {
      currentListKey = null;
      assignField(current, kv[0], kv[1]);
    }
  }
  return root;
}

export function stringifySentinelYaml(manifest: ManifestSpec): string {
  const out: string[] = [`version: ${manifest.version}`, "monitors:"];
  for (const m of manifest.monitors) {
    out.push(`  - name: ${JSON.stringify(m.name)}`);
    out.push(`    protocol: ${m.protocol}`);
    out.push(`    target: ${JSON.stringify(m.target)}`);
    if (m.intervalSec !== undefined) out.push(`    intervalSec: ${m.intervalSec}`);
    if (m.timeoutMs !== undefined) out.push(`    timeoutMs: ${m.timeoutMs}`);
    if (m.expectedStatus !== undefined) out.push(`    expectedStatus: ${m.expectedStatus}`);
    if (m.failureThreshold !== undefined) out.push(`    failureThreshold: ${m.failureThreshold}`);
    if (m.sloTargetPct !== undefined) out.push(`    sloTargetPct: ${m.sloTargetPct}`);
    if (m.region) out.push(`    region: ${m.region}`);
    if (m.tags && m.tags.length > 0) out.push(`    tags: [${m.tags.join(", ")}]`);
  }
  return out.join("\n") + "\n";
}

function diffMonitorSpec(desired: ManifestMonitorSpec, existing: Monitor): string[] {
  const changes: string[] = [];
  if (desired.protocol !== existing.protocol) changes.push("protocol");
  if (desired.target !== existing.target) changes.push("target");
  if (desired.intervalSec !== undefined && desired.intervalSec !== existing.intervalSec) {
    changes.push("intervalSec");
  }
  if (desired.timeoutMs !== undefined && desired.timeoutMs !== existing.timeoutMs) {
    changes.push("timeoutMs");
  }
  if (desired.expectedStatus !== undefined && desired.expectedStatus !== existing.expectedStatus) {
    changes.push("expectedStatus");
  }
  if (desired.failureThreshold !== undefined && desired.failureThreshold !== existing.failureThreshold) {
    changes.push("failureThreshold");
  }
  if (desired.sloTargetPct !== undefined && desired.sloTargetPct !== existing.sloTargetPct) {
    changes.push("sloTargetPct");
  }
  if (desired.region !== undefined && desired.region !== existing.region) changes.push("region");
  const desiredTags = (desired.tags ?? []).slice().sort().join(",");
  const existingTags = existing.tags.slice().sort().join(",");
  if (desired.tags !== undefined && desiredTags !== existingTags) changes.push("tags");
  return changes;
}

export function computeManifestDiff(
  desired: ManifestSpec,
  current: readonly Monitor[],
  options: { prune?: boolean } = {},
): ManifestDiffPlan {
  const byName = new Map(current.map((m) => [m.name, m]));
  const desiredNames = new Set(desired.monitors.map((m) => m.name));
  const plan: ManifestDiffPlan = { create: [], update: [], delete: [], unchanged: [] };

  for (const spec of desired.monitors) {
    const existing = byName.get(spec.name);
    if (!existing) {
      plan.create.push(spec);
      continue;
    }
    const changes = diffMonitorSpec(spec, existing);
    if (changes.length > 0) {
      plan.update.push({ id: existing.id, name: existing.name, changes, spec });
    } else {
      plan.unchanged.push(existing.name);
    }
  }

  if (options.prune) {
    for (const existing of current) {
      if (!desiredNames.has(existing.name)) {
        plan.delete.push({ id: existing.id, name: existing.name });
      }
    }
  }
  return plan;
}
