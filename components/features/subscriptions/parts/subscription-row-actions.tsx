"use client";

import { useRef, useState } from "react";
import type { Subscription } from "@/lib/generated/prisma/client";
import { Eye, Mail, UserRoundMinus } from "lucide-react";
import { CreateSnapshotButton } from "@/components/ui/composites/create-snapshot-button";
import { SnapshotIcon } from "@/components/ui/icons/snapshot-icon";
import { RowMenuTrigger } from "@/components/ui/composites/row-menu-trigger";
import {
  AppMenuContent,
  AppMenuItem,
} from "@/components/ui/app-menu";
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LabelTooltip } from "@/components/ui/tooltip";
import {
  PRIMARY_ACTION_BTN_CLASSNAME,
  PRIMARY_ACTION_BTN_MUTED_CLASSNAME,
} from "@/components/ui/styles/primary-action-btn";
import { cn } from "@/lib/utils";
import type { ResolvedBriefing } from "./types";

export function LastBriefingIconButton({
  briefing,
  onView,
  disabled = false,
}: {
  briefing: ResolvedBriefing;
  onView: (briefing: ResolvedBriefing) => void;
  disabled?: boolean;
}) {
  const tip =
    briefing.source === "db"
      ? "View snap (cloud)"
      : "View snap (this device)";

  return (
    <LabelTooltip label={disabled ? null : tip} side="top">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onView(briefing)}
        aria-label="View snap"
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
          disabled
            ? "pointer-events-none text-muted-foreground"
            : "text-primary hover:bg-primary/10 hover:text-primary"
        )}
      >
        <Eye className="size-3" />
        Snapshot
      </button>
    </LabelTooltip>
  );
}

/** Matches `@container (min-width: 760px)` on `.mp-sub-table` in globals.css. */
const SUB_TABLE_COMPACT_BREAKPOINT_PX = 760;

export function SubscriptionRowActions({
  sub,
  onBriefing,
  onUnsubscribe,
  onViewLastEmail,
  disabled = false,
}: {
  sub: Subscription;
  onBriefing: (sub: Subscription) => void;
  onUnsubscribe: (sub: Subscription) => void;
  onViewLastEmail: (sub: Subscription) => void;
  disabled?: boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [snapshotInMenu, setSnapshotInMenu] = useState(false);

  return (
    <>
      <CreateSnapshotButton
        disabled={disabled}
        onClick={() => onBriefing(sub)}
        className="mp-sub-inline-snapshot h-8 shrink-0"
      >
        <span className="mp-sub-snapshot-prefix">Send </span>Snapshot
      </CreateSnapshotButton>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onUnsubscribe(sub)}
        className={cn(
          disabled
            ? PRIMARY_ACTION_BTN_MUTED_CLASSNAME
            : PRIMARY_ACTION_BTN_CLASSNAME,
          "h-8 shrink-0"
        )}
      >
        <UserRoundMinus className="h-3.5 w-3.5" />
        <span>Unsubscribe</span>
      </button>
      <DropdownMenu
        onOpenChange={(open) => {
          if (!open) return;
          const table = triggerRef.current?.closest(".mp-sub-table");
          setSnapshotInMenu(
            Boolean(table && table.clientWidth < SUB_TABLE_COMPACT_BREAKPOINT_PX)
          );
        }}
      >
        <DropdownMenuTrigger asChild>
          <RowMenuTrigger
            ref={triggerRef}
            label="Subscription actions"
            disabled={disabled}
            className={
              disabled
                ? "pointer-events-none opacity-55 hover:bg-[#e4f7f3] hover:text-[#181e26]"
                : undefined
            }
          />
        </DropdownMenuTrigger>
        <AppMenuContent align="end">
          {snapshotInMenu ? (
            <AppMenuItem
              className="cursor-paper-plane gap-2"
              disabled={disabled}
              onClick={() => onBriefing(sub)}
            >
              <SnapshotIcon
                width={15}
                height={15}
                className="shrink-0 overflow-visible text-muted-foreground"
              />
              <span>Send Snapshot</span>
            </AppMenuItem>
          ) : null}
          <AppMenuItem
            className="cursor-pointer gap-2"
            disabled={disabled}
            onClick={() => onViewLastEmail(sub)}
          >
            <Mail className="size-4 text-muted-foreground" />
            <span>View Original Email</span>
          </AppMenuItem>
        </AppMenuContent>
      </DropdownMenu>
    </>
  );
}
