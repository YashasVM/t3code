import type {
  ServerProvider,
  ServerProviderUsageLimits,
  ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import type { MessageResolver } from "../../i18n/messages";

const WINDOW_KIND_ORDER: Record<ServerProviderUsageWindow["kind"], number> = {
  session: 0,
  weekly: 1,
  monthly: 2,
  other: 3,
};

const CLAUDE_SCOPED_WINDOW_PREFIX = "seven_day_";

export type UsageTone = "ok" | "low" | "depleted";

export interface ModelPickerUsageWindow {
  readonly window: ServerProviderUsageWindow;
  readonly id: string;
  readonly kind: ServerProviderUsageWindow["kind"];
  readonly label: string;
  readonly shortLabel: string;
  readonly remainingPercent: number;
  readonly resetsAt: string | undefined;
  readonly resetsInShort: string | null;
  readonly resetsInFull: string | null;
  readonly tone: UsageTone;
}

export interface ModelPickerUsageSummary {
  readonly windows: ReadonlyArray<ModelPickerUsageWindow>;
  readonly session: ModelPickerUsageWindow | null;
  readonly weekly: ModelPickerUsageWindow | null;
  readonly primary: ModelPickerUsageWindow;
  readonly minRemainingPercent: number;
  readonly tone: UsageTone;
}

function parseTimestampMs(iso: string | undefined): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

export function effectiveRemainingPercent(
  window: ServerProviderUsageWindow,
  now: number,
): number {
  const resetsAtMs = parseTimestampMs(window.resetsAt);
  if (resetsAtMs !== null && resetsAtMs <= now) {
    return 100;
  }
  return Math.round(100 - Math.max(0, Math.min(100, window.usedPercent)));
}

export function usageToneForRemaining(remaining: number): UsageTone {
  if (remaining <= 0) return "depleted";
  if (remaining <= 20) return "low";
  return "ok";
}

export function shortWindowLabel(window: ServerProviderUsageWindow): string {
  const mins = window.windowDurationMins;
  if (mins !== undefined && mins > 0) {
    if (mins % (24 * 60) === 0) {
      return `${mins / (24 * 60)}d`;
    }
    if (mins % 60 === 0) {
      return `${mins / 60}h`;
    }
    return `${mins}m`;
  }
  switch (window.kind) {
    case "session":
      return "5h";
    case "weekly":
      return "7d";
    case "monthly":
      return "30d";
    case "other":
      return window.label.length <= 8 ? window.label : window.label.slice(0, 7).trimEnd();
  }
}

function claudeScopeToken(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

function filterAccountRawWindows(
  provider: ServerProvider,
): ReadonlyArray<ServerProviderUsageWindow> {
  const limits = provider.usageLimits;
  if (!limits || limits.unavailable !== undefined || limits.windows.length === 0) {
    return [];
  }
  let windows = limits.windows;
  if (provider.driver === "codex") {
    const hasPlanWindows = windows.some(
      (window) => window.id === "primary" || window.id === "secondary",
    );
    if (hasPlanWindows) {
      windows = windows.filter((window) => window.id !== "individual");
    }
  } else if (provider.driver === "cursor") {
    const hasAuto = windows.some((window) => window.id === "autoPercentUsed");
    const hasApi = windows.some((window) => window.id === "apiPercentUsed");
    if (hasAuto && hasApi) {
      windows = windows.filter((window) => window.id !== "totalPercentUsed");
    }
  }
  return [...windows].sort(
    (left, right) => WINDOW_KIND_ORDER[left.kind] - WINDOW_KIND_ORDER[right.kind],
  );
}

function windowAppliesToModel(
  provider: ServerProvider,
  window: ServerProviderUsageWindow,
  modelSlug: string,
): boolean {
  if (window.modelIds !== undefined && !window.modelIds.includes(modelSlug)) {
    return false;
  }
  if (
    window.providerIds !== undefined &&
    !window.providerIds.includes(modelSlug.split("/")[0] ?? "")
  ) {
    return false;
  }
  switch (provider.driver) {
    case "cursor": {
      const isAutoModel = /^(auto|default|grok|composer)/.test(modelSlug);
      if (window.id === "autoPercentUsed") return isAutoModel;
      if (window.id === "apiPercentUsed") return !isAutoModel;
      return true;
    }
    case "antigravity": {
      const family = modelSlug.match(/^(gemini|claude|gpt)-/)?.[1];
      const pool = window.id.match(/^(gemini|3p)-/)?.[1];
      if (pool === undefined || family === undefined) return true;
      return (pool === "gemini") === (family === "gemini");
    }
    case "opencode": {
      if (window.id.startsWith("go_")) {
        return modelSlug.startsWith("opencode-go/");
      }
      return true;
    }
    case "claudeAgent": {
      if (window.id.startsWith(CLAUDE_SCOPED_WINDOW_PREFIX)) {
        const suffix = window.id.slice(CLAUDE_SCOPED_WINDOW_PREFIX.length);
        // "overage_included" is a general weekly overage pool, not a single model family.
        if (suffix === "overage_included") return true;
        return claudeScopeToken(modelSlug).includes(suffix);
      }
      return true;
    }
    default:
      return true;
  }
}

function toPickerUsageWindow(
  window: ServerProviderUsageWindow,
  now: number,
  resolve?: MessageResolver,
): ModelPickerUsageWindow {
  const remaining = effectiveRemainingPercent(window, now);
  return {
    window,
    id: window.id,
    kind: window.kind,
    label: window.label,
    shortLabel: shortWindowLabel(window),
    remainingPercent: remaining,
    resetsAt: window.resetsAt,
    resetsInShort: formatResetsIn(window, now, resolve, "refill"),
    resetsInFull: formatResetsIn(window, now, resolve, "full"),
    tone: usageToneForRemaining(remaining),
  };
}

function buildUsageSummary(
  rawWindows: ReadonlyArray<ServerProviderUsageWindow>,
  now: number,
  resolve?: MessageResolver,
): ModelPickerUsageSummary | null {
  if (rawWindows.length === 0) return null;
  const windows = rawWindows.map((window) => toPickerUsageWindow(window, now, resolve));
  const session =
    windows
      .filter((window) => window.kind === "session")
      .sort((a, b) => a.remainingPercent - b.remainingPercent)[0] ?? null;
  const weekly =
    windows
      .filter((window) => window.kind === "weekly")
      .sort((a, b) => a.remainingPercent - b.remainingPercent)[0] ?? null;
  const minRemainingPercent = windows.reduce(
    (min, window) => Math.min(min, window.remainingPercent),
    100,
  );
  // Prefer the bottleneck window (or session/weekly) as primary when summarizing in tight space.
  const primary =
    [...windows].sort((a, b) => a.remainingPercent - b.remainingPercent)[0] ?? windows[0]!;
  return {
    windows,
    session,
    weekly,
    primary,
    minRemainingPercent,
    tone: usageToneForRemaining(minRemainingPercent),
  };
}

export function summarizeAccountUsage(
  provider: ServerProvider | undefined,
  now: number,
  resolve?: MessageResolver,
): ModelPickerUsageSummary | null {
  if (!provider) return null;
  return buildUsageSummary(filterAccountRawWindows(provider), now, resolve);
}

export function summarizeModelUsage(
  provider: ServerProvider | undefined,
  modelSlug: string,
  now: number,
  resolve?: MessageResolver,
): ModelPickerUsageSummary | null {
  if (!provider) return null;
  const applicable = filterAccountRawWindows(provider).filter((window) =>
    windowAppliesToModel(provider, window, modelSlug),
  );
  return buildUsageSummary(applicable, now, resolve);
}

/**
 * Merges `usageLimits` across multiple provider snapshots of the same driver (e.g. unified Codex
 * accounts) by averaging remaining quota per window kind and picking the soonest upcoming reset.
 */
export function mergeUnifiedProviderUsageLimits(
  snapshots: ReadonlyArray<ServerProvider>,
  now: number,
): ServerProviderUsageLimits | undefined {
  const validLimits = snapshots
    .map((snapshot) => snapshot.usageLimits)
    .filter(
      (limits): limits is ServerProviderUsageLimits =>
        limits !== undefined && limits.unavailable === undefined && limits.windows.length > 0,
    );
  if (validLimits.length === 0) {
    return snapshots.find((snapshot) => snapshot.usageLimits !== undefined)?.usageLimits;
  }
  if (validLimits.length === 1) {
    return validLimits[0];
  }

  const byKind = new Map<
    ServerProviderUsageWindow["kind"],
    Array<ServerProviderUsageWindow>
  >();
  for (const snapshot of snapshots) {
    const windows = filterAccountRawWindows(snapshot);
    for (const window of windows) {
      const list = byKind.get(window.kind);
      if (list) list.push(window);
      else byKind.set(window.kind, [window]);
    }
  }

  const mergedWindows: ServerProviderUsageWindow[] = [];
  for (const [kind, windows] of [...byKind.entries()].sort(
    ([left], [right]) => WINDOW_KIND_ORDER[left] - WINDOW_KIND_ORDER[right],
  )) {
    const template = windows[0]!;
    const avgUsed =
      windows.reduce((sum, window) => sum + (100 - effectiveRemainingPercent(window, now)), 0) /
      windows.length;
    const upcomingResets = windows
      .map((window) => ({
        iso: window.resetsAt,
        ms: parseTimestampMs(window.resetsAt),
      }))
      .filter((entry): entry is { iso: string; ms: number } => entry.iso !== undefined && entry.ms !== null && entry.ms > now)
      .sort((left, right) => left.ms - right.ms);
    const soonestReset = upcomingResets[0]?.iso;
    mergedWindows.push({
      id: template.id,
      kind,
      label: template.label,
      usedPercent: Math.round(Math.max(0, Math.min(100, avgUsed))),
      ...(soonestReset ? { resetsAt: soonestReset } : {}),
      ...(template.windowDurationMins !== undefined
        ? { windowDurationMins: template.windowDurationMins }
        : {}),
    });
  }

  const freshestCheckedAt = validLimits
    .map((limits) => limits.checkedAt)
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0]!;

  return {
    checkedAt: freshestCheckedAt,
    windows: mergedWindows,
  };
}
