import { useMemo, useState } from "react";
import type { Subscription } from "@/lib/generated/prisma/client";
import { CompanyLogo } from "@/components/ui/logo-frame";
import { RowMenuTrigger } from "@/components/ui/composites/row-menu-trigger";
import { selectCheckboxClassName } from "@/components/ui/styles/select-checkbox";
import {
  getSelectionGroupEdges,
  selectHighlightGroupClassName,
} from "@/components/ui/styles/select-highlight";
import { SURFACE_CARD_CLASSNAME } from "@/components/ui/styles/surface-card";
import type { useCardListGestures } from "@/hooks/use-card-list-gestures";
import { clutterScoreTier } from "@/lib/subscriptions/filters";
import { isInteractiveTarget } from "@/lib/utils/dnd/interactive";
import { cn } from "@/lib/utils";
import {
  CLUTTER_VALUE_CLASSES,
  SELECT_MUTED_PILL_VALUE_CLASSNAME,
  SUBSCRIPTION_ROW_HOVER_CLASS,
  clutterForSub,
  senderLogoSrc,
  type ResolvedBriefing,
} from "./types";
import { formatLastReceivedValue } from "./subscriptions-metrics-bar";
import { SubscriptionActionSheet } from "./subscription-action-sheet";
import { InsertMarker } from "./subscriptions-desktop-table";

type BindItem = ReturnType<typeof useCardListGestures>["bindItem"];

/**
 * Phone triage list (<744px). Mirrors the desktop table, not a stack of
 * cards: one grouped surface, ~66px rows, noise % as the right-aligned
 * anchor. Rows carry no buttons — tap a row (or its ⋮) for the action sheet.
 *
 * Gestures still work: hold to multi-select, tap to toggle while selecting.
 * The row body stays a plain element because the gesture hook ignores
 * presses that start on buttons / role=button.
 */
export function ActiveMobileCards({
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
  const [sheetSubId, setSheetSubId] = useState<string | null>(null);
  const sheetSub = subscriptions.find((s) => s.id === sheetSubId) ?? null;
  const multiSelecting = selectedIds.length > 0;

  const orderedIds = useMemo(
    () => subscriptions.map((sub) => sub.id),
    [subscriptions]
  );

  return (
    <>
      <ul
        className={cn(
          "min-[744px]:hidden",
          SURFACE_CARD_CLASSNAME,
          "divide-y divide-border/50",
          className
        )}
        data-dnd-list
      >
        {subscriptions.map((sub, index) => {
          const clutter = clutterForSub(sub);
          const tier = clutterScoreTier(clutter);
          const selectionGroup = getSelectionGroupEdges(
            orderedIds,
            selectedIds,
            index
          );
          const selected = selectionGroup.selected;
          const name = sub.senderName ?? sub.senderEmail;
          const age = sub.lastReceivedAt
            ? `${formatLastReceivedValue(sub.lastReceivedAt)} ago`
            : null;
          const itemProps = bindItem(sub.id);
          const { style: itemStyle, ...itemRest } = itemProps;

          return (
            <li
              key={sub.id}
              {...itemRest}
              style={itemStyle}
              onClick={(event) => {
                // While multi-selecting a tap toggles (gesture hook owns it);
                // controls inside the row handle their own clicks.
                if (multiSelecting || isInteractiveTarget(event.target)) return;
                setSheetSubId(sub.id);
              }}
              className={cn(
                "relative flex min-h-[66px] cursor-pointer items-center gap-3 py-2.5 pl-3 pr-1.5 select-none",
                SUBSCRIPTION_ROW_HOVER_CLASS,
                selected
                  ? selectHighlightGroupClassName(selectionGroup, {
                      startRadius: index === 0 ? "xl" : "sm",
                      endRadius:
                        index === subscriptions.length - 1 ? "xl" : "sm",
                    })
                  : null,
                index === 0 && "rounded-t-[15px]",
                index === subscriptions.length - 1 && "rounded-b-[15px]"
              )}
            >
              {insertBeforeId === sub.id ? (
                <div className="absolute inset-x-2 top-0 z-10">
                  <InsertMarker />
                </div>
              ) : null}

              <input
                type="checkbox"
                checked={selected}
                onChange={() => onToggleRow(sub.id)}
                className={selectCheckboxClassName({
                  lastClicked: lastClickedId === sub.id,
                  className: "m-0 h-3.5 w-3.5 shrink-0 cursor-pointer",
                })}
                aria-label={`Select ${sub.senderEmail}`}
              />
              <CompanyLogo
                src={senderLogoSrc(sub.senderEmail)}
                name={name}
                size="md"
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p
                    className={cn(
                      "min-w-0 flex-1 truncate text-[15px] font-medium leading-snug",
                      selected ? "text-muted-foreground" : "text-foreground"
                    )}
                  >
                    {name}
                  </p>
                  {/* Noise is the triage signal — right-aligned anchor. */}
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                      selected
                        ? SELECT_MUTED_PILL_VALUE_CLASSNAME
                        : CLUTTER_VALUE_CLASSES[tier]
                    )}
                    aria-label={`Static ${clutter}%`}
                  >
                    {clutter}%
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {sub.emailCount} {sub.emailCount === 1 ? "email" : "emails"}
                  {age ? ` · ${age}` : ""} · {sub.senderEmail}
                </p>
              </div>

              <RowMenuTrigger
                label={`Actions for ${name}`}
                disabled={selected}
                onClick={() => setSheetSubId(sub.id)}
                className={selected ? "pointer-events-none opacity-55" : undefined}
              />
            </li>
          );
        })}
        {insertAfterLast ? (
          <li className="list-none px-2" aria-hidden>
            <InsertMarker />
          </li>
        ) : null}
      </ul>

      <SubscriptionActionSheet
        sub={sheetSub}
        briefing={sheetSub ? resolveBriefing(sheetSub) : null}
        onOpenChange={(open) => {
          if (!open) setSheetSubId(null);
        }}
        onUnsubscribe={onUnsubscribe}
        onBriefing={onBriefing}
        onViewLastBriefing={onViewLastBriefing}
        onViewLastEmail={onViewLastEmail}
      />
    </>
  );
}
