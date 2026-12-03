"use client";

import { MapPin, Banknote } from "lucide-react";
import { AppIcon } from "@/components/ui/app-icon";
import { MetaChip } from "@/components/ui/tactile/meta-chip";
import { cn } from "@/lib/utils";

export type OpportunityCardBadgesProps = {
  locationRaw?: string | null;
  locationLabel: string;
  salaryRaw?: string | null;
  salaryLabel: string;
  isSelected?: boolean;
};

export function OpportunityCardBadges({
  locationRaw,
  locationLabel,
  salaryRaw,
  salaryLabel,
  isSelected,
}: OpportunityCardBadgesProps) {
  const hasSalary = Boolean(salaryRaw && !/^\$?\s*tbd\b/i.test(salaryRaw));

  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] select-none",
        isSelected && "opacity-55"
      )}
    >
      <MetaChip
        title={`Location: ${locationRaw || "Not specified"}`}
        icon={<AppIcon icon={MapPin} size="sm" />}
        iconSize="sm"
        value={locationLabel}
        divider="rail"
        truncateValue
        selected={isSelected}
        className="max-w-[180px] shrink sm:max-w-[200px]"
        valueClassName="font-medium text-foreground/80"
      />
      <MetaChip
        title={`Salary: ${salaryRaw || "Not specified"}`}
        icon={<AppIcon icon={Banknote} size="sm" />}
        iconSize="sm"
        value={salaryLabel}
        divider="rail"
        selected={isSelected}
        tone={hasSalary ? "success" : "default"}
        className="shrink-0"
        valueClassName="font-semibold"
      />
    </div>
  );
}
