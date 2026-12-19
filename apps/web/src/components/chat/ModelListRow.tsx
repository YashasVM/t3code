import { type ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { memo } from "react";
import { CheckIcon, StarIcon } from "lucide-react";
import { getDisplayModelName } from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Kbd } from "../ui/kbd";
import { cn } from "~/lib/utils";
import { modelPickerModelKey } from "./modelPickerKeys";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ModelPickerUsageSummary, UsageTone } from "./modelPickerUsage";

function usageToneTextClassName(tone: UsageTone): string {
  switch (tone) {
    case "depleted":
      return "text-destructive";
    case "low":
      return "text-amber-500";
    case "ok":
      return "text-muted-foreground";
  }
}

function ModelRowUsageBadge({
  providerDisplayName,
  usage,
}: {
  readonly providerDisplayName: string;
  readonly usage: ModelPickerUsageSummary;
}) {
  const { session, weekly, primary, windows } = usage;
  const compactTimer =
    (session?.tone === "depleted" || session?.tone === "low" ? session.resetsInShort : null) ??
    (weekly?.tone === "depleted" || weekly?.tone === "low" ? weekly.resetsInShort : null) ??
    session?.resetsInShort ??
    weekly?.resetsInShort ??
    primary.resetsInShort;

  return (
    <SharedTooltipTrigger
      render={
        <span
          data-model-picker-row-usage="true"
          className="inline-flex shrink-0 items-center gap-1 rounded bg-background/70 px-1 py-0.5 text-3xs leading-none tabular-nums"
        />
      }
      label={
        <div className="flex min-w-44 flex-col gap-1">
          <div className="font-medium text-foreground">{providerDisplayName}</div>
          <div className="flex flex-col gap-0.5 text-2xs tabular-nums">
            {windows.map((window) => (
              <div key={window.id} className="flex items-center justify-between gap-3">
                <span className="truncate text-muted-foreground">{window.label}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "font-medium",
                      window.tone === "ok"
                        ? "text-foreground"
                        : usageToneTextClassName(window.tone),
                    )}
                  >
                    {window.remainingPercent}%
                  </span>
                  {window.resetsInShort ? (
                    <span className="text-muted-foreground">{window.resetsInShort}</span>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        </div>
      }
      align="center"
    >
      {session && weekly ? (
        <>
          <span className={cn("font-medium", usageToneTextClassName(session.tone))}>
            {session.shortLabel} {session.remainingPercent}%
          </span>
          <span aria-hidden="true" className="text-muted-foreground/50">
            ·
          </span>
          <span className={cn("font-medium", usageToneTextClassName(weekly.tone))}>
            {weekly.shortLabel} {weekly.remainingPercent}%
          </span>
        </>
      ) : (
        <span className={cn("font-medium", usageToneTextClassName(primary.tone))}>
          {primary.shortLabel} {primary.remainingPercent}%
        </span>
      )}
      {compactTimer ? <span className="text-muted-foreground/80">{compactTimer}</span> : null}
    </SharedTooltipTrigger>
  );
}

export const ModelListRow = memo(function ModelListRow(props: {
  index: number;
  slug: string;
  name: string;
  subProvider?: string | undefined;
  instanceId: ProviderInstanceId;
  driverKind: ProviderDriverKind;
  providerDisplayName: string;
  providerAccentColor?: string | undefined;
  acpRegistryAgentId?: string | undefined;
  acpRegistryIconUrl?: string | undefined;
  isFavorite: boolean;
  /** In Favorites every row is starred, so the star shows only on hover. */
  favoriteStarOnHover?: boolean;
  isSelected: boolean;
  /** Marks this instance apart from another of the same provider. */
  showInstanceBadge: boolean;
  providerBadgeText?: string | undefined;
  showNewBadge?: boolean;
  unavailable?: boolean;
  jumpLabel?: string | null;
  disabledReason?: string | null;
  usageSummary?: ModelPickerUsageSummary | null;
  onToggleFavorite: (instanceId: ProviderInstanceId, slug: string) => void;
}) {
  const gt = useGT();
  const model = {
    slug: props.slug,
    name: props.name,
    subProvider: props.subProvider,
  };

  const row = (
    <ComboboxItem
      hideIndicator
      selectedFill={false}
      index={props.index}
      value={modelPickerModelKey(props.instanceId, props.slug)}
      disabled={Boolean(props.disabledReason)}
      className={cn(
        "group relative w-full !min-w-0 max-w-full cursor-pointer",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
    >
      {/* One row shape in every tab: the logo names the provider, so Favorites needs no second line. */}
      <ProviderInstanceIcon
        driverKind={props.driverKind}
        displayName={props.providerDisplayName}
        accentColor={props.providerAccentColor}
        acpRegistryAgentId={props.acpRegistryAgentId}
        acpRegistryIconUrl={props.acpRegistryIconUrl}
        showBadge={props.showInstanceBadge}
        badgeText={props.providerBadgeText}
        className="h-4"
        size="compact"
        iconClassName="size-4"
        indicatorBackground="var(--popover)"
      />
      <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <div
          className="min-w-0 truncate text-sm font-normal leading-snug"
          // Names the row in full on hover only when it is cut off.
          onPointerEnter={(event) => {
            const name = event.currentTarget;
            name.title = name.scrollWidth > name.clientWidth ? getDisplayModelName(model) : "";
          }}
        >
          {getDisplayModelName(model)}
          {/* The logo is decorative, so name the provider for screen readers. */}
          <span className="sr-only">, {props.providerDisplayName}</span>
        </div>
        {props.isSelected ? <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
        {props.subProvider ? (
          <span className="min-w-0 shrink truncate text-xs text-muted-foreground/70">
            {props.subProvider}
          </span>
        ) : null}
        {props.showNewBadge ? (
          <span
            className="shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px text-3xs font-bold uppercase leading-none tracking-wide text-update-foreground"
            aria-label={gt`New model`}
          >
            {gt({ context: "badge on a newly added model" })`New`}
          </span>
        ) : null}
        {props.unavailable ? (
          <Badge variant="outline" size="sm">
            <T context="badge on a model that cannot be selected">Unavailable</T>
          </Badge>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {props.usageSummary ? (
          <ModelRowUsageBadge
            providerDisplayName={props.providerDisplayName}
            usage={props.usageSummary}
          />
        ) : null}
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              onClick={(event) => {
                event.stopPropagation();
                props.onToggleFavorite(props.instanceId, props.slug);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape") event.stopPropagation();
              }}
              disabled={Boolean(props.disabledReason)}
              aria-label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
            >
              <StarIcon
                className={cn(
                  "size-3.5 sm:size-3",
                  props.isFavorite && "fill-current text-warning",
                  (!props.isFavorite || props.favoriteStarOnHover) &&
                    "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100",
                )}
              />
            </Button>
          }
          label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
          align="center"
        />
        {props.jumpLabel ? <Kbd>{props.jumpLabel}</Kbd> : null}
      </div>
    </ComboboxItem>
  );

  if (!props.disabledReason) {
    return row;
  }

  return (
    <SharedTooltipTrigger
      render={row}
      label={props.disabledReason}
      side="left"
      align="center"
      disabled={false}
    />
  );
});
