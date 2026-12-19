import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  effectiveRemainingPercent,
  mergeUnifiedProviderUsageLimits,
  shortWindowLabel,
  summarizeAccountUsage,
  summarizeModelUsage,
} from "./modelPickerUsage";

const NOW = Date.parse("2026-12-19T10:00:00.000Z");

function makeProvider(input: {
  id: string;
  driver: string;
  windows?: ReadonlyArray<ServerProviderUsageWindow>;
  unavailable?: { reason: "unsupported" | "probeFailed"; message?: string };
  checkedAt?: string;
}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(input.id),
    driver: ProviderDriverKind.make(input.driver),
    displayName: input.id,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: input.checkedAt ?? "2026-12-19T09:55:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...(input.windows !== undefined || input.unavailable !== undefined
      ? {
          usageLimits: {
            checkedAt: input.checkedAt ?? "2026-12-19T09:55:00.000Z",
            windows: [...(input.windows ?? [])],
            ...(input.unavailable ? { unavailable: input.unavailable } : {}),
          },
        }
      : {}),
  } as unknown as ServerProvider;
}

describe("modelPickerUsage", () => {
  it("computes effective remaining percent and resets expired windows to 100%", () => {
    expect(
      effectiveRemainingPercent(
        {
          id: "five_hour",
          kind: "session",
          label: "Session",
          usedPercent: 35,
          resetsAt: "2026-12-19T12:00:00.000Z",
        },
        NOW,
      ),
    ).toBe(65);

    expect(
      effectiveRemainingPercent(
        {
          id: "five_hour",
          kind: "session",
          label: "Session",
          usedPercent: 100,
          resetsAt: "2026-12-19T09:30:00.000Z",
        },
        NOW,
      ),
    ).toBe(100);
  });

  it("formats short window labels from duration or kind", () => {
    expect(
      shortWindowLabel({
        id: "five_hour",
        kind: "session",
        label: "Session",
        usedPercent: 10,
        windowDurationMins: 300,
      }),
    ).toBe("5h");
    expect(
      shortWindowLabel({
        id: "seven_day",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 10,
        windowDurationMins: 7 * 24 * 60,
      }),
    ).toBe("7d");
    expect(
      shortWindowLabel({
        id: "hourly",
        kind: "session",
        label: "Hourly",
        usedPercent: 10,
        windowDurationMins: 60,
      }),
    ).toBe("1h");
  });

  it("summarizes session and weekly windows with reset countdowns and tones", () => {
    const provider = makeProvider({
      id: "claude-work",
      driver: "claudeAgent",
      windows: [
        {
          id: "seven_day",
          kind: "weekly",
          label: "Weekly",
          usedPercent: 85,
          windowDurationMins: 7 * 24 * 60,
          resetsAt: "2026-12-22T14:00:00.000Z",
        },
        {
          id: "five_hour",
          kind: "session",
          label: "Session",
          usedPercent: 20,
          windowDurationMins: 300,
          resetsAt: "2026-12-19T12:15:00.000Z",
        },
      ],
    });

    const summary = summarizeAccountUsage(provider, NOW);
    expect(summary).not.toBeNull();
    expect(summary?.session?.remainingPercent).toBe(80);
    expect(summary?.session?.shortLabel).toBe("5h");
    expect(summary?.session?.resetsInShort).toBe("↻ 2h 15m");
    expect(summary?.session?.tone).toBe("ok");

    expect(summary?.weekly?.remainingPercent).toBe(15);
    expect(summary?.weekly?.shortLabel).toBe("7d");
    expect(summary?.weekly?.resetsInShort).toBe("↻ 3d 4h");
    expect(summary?.weekly?.tone).toBe("low");

    expect(summary?.minRemainingPercent).toBe(15);
    expect(summary?.tone).toBe("low");
  });

  it("filters Antigravity windows by model family (Gemini vs Claude/GPT)", () => {
    const provider = makeProvider({
      id: "antigravity",
      driver: "antigravity",
      windows: [
        {
          id: "gemini-5h",
          kind: "session",
          label: "Gemini · 5-hour",
          usedPercent: 10,
          windowDurationMins: 300,
          resetsAt: "2026-12-19T13:00:00.000Z",
        },
        {
          id: "gemini-weekly",
          kind: "weekly",
          label: "Gemini · Weekly",
          usedPercent: 25,
          windowDurationMins: 7 * 24 * 60,
        },
        {
          id: "3p-5h",
          kind: "session",
          label: "Claude / GPT · 5-hour",
          usedPercent: 100,
          windowDurationMins: 300,
          resetsAt: "2026-12-19T11:30:00.000Z",
        },
        {
          id: "3p-weekly",
          kind: "weekly",
          label: "Claude / GPT · Weekly",
          usedPercent: 60,
          windowDurationMins: 7 * 24 * 60,
        },
      ],
    });

    const geminiUsage = summarizeModelUsage(provider, "gemini-4-neon", NOW);
    expect(geminiUsage?.session?.id).toBe("gemini-5h");
    expect(geminiUsage?.session?.remainingPercent).toBe(90);
    expect(geminiUsage?.weekly?.id).toBe("gemini-weekly");
    expect(geminiUsage?.weekly?.remainingPercent).toBe(75);

    const claudeUsage = summarizeModelUsage(provider, "claude-sonnet-4-6", NOW);
    expect(claudeUsage?.session?.id).toBe("3p-5h");
    expect(claudeUsage?.session?.remainingPercent).toBe(0);
    expect(claudeUsage?.session?.tone).toBe("depleted");
    expect(claudeUsage?.session?.resetsInShort).toBe("↻ 1h 30m");
    expect(claudeUsage?.weekly?.id).toBe("3p-weekly");
    expect(claudeUsage?.weekly?.remainingPercent).toBe(40);
  });

  it("filters Claude scoped weekly windows to matching models", () => {
    const provider = makeProvider({
      id: "claude",
      driver: "claudeAgent",
      windows: [
        {
          id: "five_hour",
          kind: "session",
          label: "Session",
          usedPercent: 20,
          windowDurationMins: 300,
        },
        {
          id: "seven_day",
          kind: "weekly",
          label: "Weekly",
          usedPercent: 30,
          windowDurationMins: 7 * 24 * 60,
        },
        {
          id: "seven_day_sonnet",
          kind: "weekly",
          label: "Weekly · Sonnet",
          usedPercent: 90,
          windowDurationMins: 7 * 24 * 60,
        },
      ],
    });

    const opusUsage = summarizeModelUsage(provider, "claude-opus-4-6", NOW);
    expect(opusUsage?.windows.map((w) => w.id)).toEqual(["five_hour", "seven_day"]);
    expect(opusUsage?.weekly?.remainingPercent).toBe(70);

    const sonnetUsage = summarizeModelUsage(provider, "claude-sonnet-4-6", NOW);
    expect(sonnetUsage?.windows.map((w) => w.id)).toEqual([
      "five_hour",
      "seven_day",
      "seven_day_sonnet",
    ]);
    // Tightest weekly window wins for sonnet
    expect(sonnetUsage?.weekly?.remainingPercent).toBe(10);
  });

  it("merges unified Codex usage limits by averaging remaining % and taking soonest reset", () => {
    const first = makeProvider({
      id: "codex",
      driver: "codex",
      checkedAt: "2026-12-19T09:50:00.000Z",
      windows: [
        {
          id: "primary",
          kind: "session",
          label: "5-hour",
          usedPercent: 80,
          windowDurationMins: 300,
          resetsAt: "2026-12-19T12:00:00.000Z",
        },
        {
          id: "secondary",
          kind: "weekly",
          label: "Weekly",
          usedPercent: 60,
          windowDurationMins: 7 * 24 * 60,
          resetsAt: "2026-12-23T10:00:00.000Z",
        },
      ],
    });
    const second = makeProvider({
      id: "codex-2",
      driver: "codex",
      checkedAt: "2026-12-19T09:58:00.000Z",
      windows: [
        {
          id: "primary",
          kind: "session",
          label: "5-hour",
          usedPercent: 20,
          windowDurationMins: 300,
          resetsAt: "2026-12-19T11:00:00.000Z",
        },
        {
          id: "secondary",
          kind: "weekly",
          label: "Weekly",
          usedPercent: 20,
          windowDurationMins: 7 * 24 * 60,
          resetsAt: "2026-12-21T10:00:00.000Z",
        },
      ],
    });

    const merged = mergeUnifiedProviderUsageLimits([first, second], NOW);
    expect(merged?.checkedAt).toBe("2026-12-19T09:58:00.000Z");
    expect(merged?.windows).toEqual([
      {
        id: "primary",
        kind: "session",
        label: "5-hour",
        usedPercent: 50,
        windowDurationMins: 300,
        resetsAt: "2026-12-19T11:00:00.000Z",
      },
      {
        id: "secondary",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 40,
        windowDurationMins: 7 * 24 * 60,
        resetsAt: "2026-12-21T10:00:00.000Z",
      },
    ]);
  });
});
