import { useMemo } from "react";
import type { Subscription } from "@/lib/generated/prisma/client";
import { CompanyLogo } from "@/components/ui/logo-frame";
import { selectCheckboxClassName } from "@/components/ui/styles/select-checkbox";
import { SURFACE_CARD_ELEVATION } from "@/components/ui/styles/surface-card";
import {
  getSelectionGroupEdges,
  selectHighlightGroupClassName,
  type SelectionGroupEdges,
  type SelectionGroupRadius,
} from "@/components/ui/styles/select-highlight";
import type { useCardListGestures } from "@/hooks/use-card-list-gestures";
import { cn } from "@/lib/utils";
import {
  METRICS_GAP_CLASS,
  SUBSCRIPTION_ROW_HEIGHT_CLASS,
  SUBSCRIPTION_ROW_HOVER_CLASS,
  SUBSCRIPTION_ROW_PERFORATED_DIVIDER_CLASS,
  clutterForSub,
  computeMetricColumnWidths,
  senderLogoSrc,
  type MetricColumnWidths,
  type ResolvedBriefing,
} from "./types";
import {
  ClutterStatBadge,
  EmailsStatBadge,
  LastReceivedStatBadge,
} from "./subscriptions-metrics-bar";
import {
  LastBriefingIconButton,
  SubscriptionRowActions,
} from "./subscription-row-actions";

type BindItem = ReturnType<typeof useCardListGestures>["bindItem"];

export function InsertMarker({ className }: { className?: string }) {
  return (
    <div
      className={cn("pointer-events-none h-0.5 w-full bg-brand", className)}
      aria-hidden
    />
  );
}

export function SubscriptionDesktopRow({
  sub,
  selected,
  selectionGroup,
  selectionStartRadius,
  selectionEndRadius,
  lastClicked,
  onToggleRow,
  itemProps,
  showInsertBefore,
  showRowDivider,
  clutter,
  briefing,
  metricWidths,
  onBriefing,
  onUnsubscribe,
  onViewLastBriefing,
  onViewLastEmail,
}: {
  sub: Subscription;
  selected: boolean;
  selectionGroup: SelectionGroupEdges;
  selectionStartRadius: SelectionGroupRadius;
  selectionEndRadius: SelectionGroupRadius;
  lastClicked: boolean;
  onToggleRow: (id: string) => void;
  itemProps: ReturnType<BindItem>;
  showInsertBefore: boolean;
  showRowDivider: boolean;
  clutter: number;
  briefing: ResolvedBriefing | null;
  metricWidths: MetricColumnWidths;
  onBriefing: (sub: Subscription) => void;
  onUnsubscribe: (sub: Subscription) => void;
  onViewLastBriefing: (briefing: ResolvedBriefing) => void;
  onViewLastEmail: (sub: Subscription) => void;
}) {
  const { style: itemStyle, ...itemRest } = itemProps;
  return (
    <div
      {...itemRest}
      style={itemStyle}
      className={cn(
        "relative flex cursor-default items-center select-none",
        SUBSCRIPTION_ROW_HEIGHT_CLASS,
        SUBSCRIPTION_ROW_HOVER_CLASS,
        selected
          ? selectHighlightGroupClassName(selectionGroup, {
              startRadius: selectionStartRadius,
              endRadius: selectionEndRadius,
            })
          : null
      )}
    >
      {showInsertBefore ? (
        <div className="absolute inset-x-0 top-0 z-10">
          <InsertMarker />
        </div>
      ) : null}
      {showRowDivider ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-px bg-border/60"
          aria-hidden
        />
      ) : null}
      <div className="flex h-full min-w-[200px] flex-[1_1_45%] items-center gap-2.5 sm:gap-3 pl-3 pr-2 sm:pr-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleRow(sub.id)}
          className={selectCheckboxClassName({
            lastClicked,
            className: "m-0 h-3.5 w-3.5 shrink-0 cursor-pointer",
          })}
          aria-label={`Select ${sub.senderEmail}`}
        />
        <CompanyLogo
          src={senderLogoSrc(sub.senderEmail)}
          name={sub.senderName ?? sub.senderEmail}
          size="md"
        />
        <div className={cn("min-w-0 flex-1", selected && "text-muted-foreground")}>
          <div className="flex min-w-0 items-center gap-1.5">
            <p
              className={cn(
                "truncate text-sm font-medium",
                selected ? "text-muted-foreground" : "text-foreground"
              )}
              title={sub.senderName ?? undefined}
            >
              {sub.senderName ?? "—"}
            </p>
            {briefing ? (
              <LastBriefingIconButton
                briefing={briefing}
                onView={onViewLastBriefing}
                disabled={selected}
              />
            ) : null}
          </div>
          <p
            className="truncate text-[11px] text-muted-foreground"
            title={sub.senderEmail}
          >
            {sub.senderEmail}
          </p>
        </div>
      </div>

      <div className="flex h-full min-w-0 flex-1 items-center justify-end">
        <div className={cn("flex shrink-0 items-center pl-2 sm:pl-4", METRICS_GAP_CLASS)}>
          <LastReceivedStatBadge
            date={sub.lastReceivedAt}
            width={metricWidths.received}
            selected={selected}
          />
          <EmailsStatBadge
            count={sub.emailCount}
            width={metricWidths.emails}
            selected={selected}
          />
          <ClutterStatBadge
            score={clutter}
            width={metricWidths.clutter}
            selected={selected}
          />
        </div>

        <div
          className="mp-sub-divider-slot h-full shrink-0 items-center justify-center self-stretch pl-3 pr-0"
          aria-hidden
        >
          <div className={SUBSCRIPTION_ROW_PERFORATED_DIVIDER_CLASS} />
        </div>

        <div
          className={cn(
            "flex h-full shrink-0 items-center justify-end self-stretch bg-muted/[0.12] py-0 pl-3 pr-2.5",
            METRICS_GAP_CLASS
          )}
        >
          <SubscriptionRowActions
            sub={sub}
            onBriefing={onBriefing}
            onUnsubscribe={onUnsubscribe}
            onViewLastEmail={onViewLastEmail}
            disabled={selected}
          />
        </div>
      </div>
    </div>
  );
}

export function ActiveDesktopTable({
  subscriptions,
  selectedIds,
  lastClickedId,
  onToggleRow,
  bindItem,
  insertBeforeId,
  insertAfterLast,
  onUnsubscribe,
  onBriefing,
  resolveBriefing,
  onViewLastBriefing,
  onViewLastEmail,
  className,
}: {
  subscriptions: Subscription[];
  selectedIds: string[];
  lastClickedId: string | null;
  onToggleRow: (id: string) => void;
  bindItem: BindItem;
  insertBeforeId: string | null;
  insertAfterLast: boolean;
  onUnsubscribe: (sub: Subscription) => void;
  onBriefing: (sub: Subscription) => void;
  resolveBriefing: (sub: Subscription) => ResolvedBriefing | null;
  onViewLastBriefing: (briefing: ResolvedBriefing) => void;
  onViewLastEmail: (sub: Subscription) => void;
  className?: string;
}) {
  const metricWidths = useMemo(
    () => computeMetricColumnWidths(subscriptions),
    [subscriptions]
  );

  const orderedIds = useMemo(
    () => subscriptions.map((sub) => sub.id),
    [subscriptions]
  );

  const firstId = subscriptions[0]?.id;
  const lastId = subscriptions[subscriptions.length - 1]?.id;
  const selectionTouchesShell =
    (firstId != null && selectedIds.includes(firstId)) ||
    (lastId != null && selectedIds.includes(lastId));

  return (
    <div
      data-dnd-list
      className={cn(
        cn(
          "mp-sub-table relative hidden w-full overflow-hidden rounded-2xl border-0 bg-card transition-[box-shadow] duration-200 hover:shadow-xl min-[744px]:block",
          SURFACE_CARD_ELEVATION
        ),
        selectionTouchesShell ? "ring-0" : "ring-1 ring-border/80",
        className
      )}
    >
      {subscriptions.map((sub, index) => {
        const clutter = clutterForSub(sub);
        const briefing = resolveBriefing(sub);
        const selectionGroup = getSelectionGroupEdges(
          orderedIds,
          selectedIds,
          index
        );
        return (
          <SubscriptionDesktopRow
            key={sub.id}
            sub={sub}
            selected={selectionGroup.selected}
            selectionGroup={selectionGroup}
            selectionStartRadius={index === 0 ? "2xl" : "sm"}
            selectionEndRadius={
              index === subscriptions.length - 1 ? "2xl" : "sm"
            }
            lastClicked={lastClickedId === sub.id}
            onToggleRow={onToggleRow}
            itemProps={bindItem(sub.id)}
            showInsertBefore={insertBeforeId === sub.id}
            showRowDivider={
              index < subscriptions.length - 1 &&
              !selectionGroup.selected &&
              !selectedIds.includes(subscriptions[index + 1]?.id ?? "")
            }
            clutter={clutter}
            briefing={briefing}
            metricWidths={metricWidths}
            onBriefing={onBriefing}
            onUnsubscribe={onUnsubscribe}
            onViewLastBriefing={onViewLastBriefing}
            onViewLastEmail={onViewLastEmail}
          />
        );
      })}
      {insertAfterLast ? (
        <div className="absolute inset-x-0 bottom-0 z-10">
          <InsertMarker />
        </div>
      ) : null}
    </div>
  );
}
