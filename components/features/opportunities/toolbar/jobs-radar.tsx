"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import type { JobApplication, JobOpportunity } from "@/lib/generated/prisma/client";
import {
  Archive,
  Bell,
  Inbox,
  Send,
} from "lucide-react";
import { toast } from "sonner";

import {
  updateApplicationStatus,
} from "@/app/actions/dispatch";
import {
  getOpportunityMessageIdAction,
  markOpportunityExternalApplied,
  sendOpportunityApplication,
  unmarkApplied,
} from "@/app/actions/opportunities";
import { formatToastError } from "@/lib/utils/ui/toast-format";
import { updateMatchThreshold } from "@/app/actions/profile";
import { DraftReviewDialog } from "@/components/features/opportunities/dialogs/draft-review-dialog";
import { OpportunityDraftDialog } from "@/components/features/opportunities/dialogs/opportunity-draft-dialog";
import { EmptyState } from "@/components/ui/composites/empty-state";
import { ViewEmailDialog } from "@/components/ui/composites/view-email-dialog";
import { OpportunitiesView } from "@/components/features/opportunities/views/opportunities-view";
import { SyncControls } from "@/components/features/opportunities/sync-controls";
import {
  JOB_RADAR_PAGE_TABS,
  JOB_RADAR_TAB_ICON,
  JOB_RADAR_TAB_LABEL,
  clearSidebarPageTab,
  peekSidebarPageTab,
  persistActivePageTab,
  resolveInitialPageTab,
  subscribePageTabs,
} from "@/lib/utils/navigation/page-tabs";
import {
  isInHistory,
  isUserArchived,
  meetsMatchThreshold,
} from "@/lib/opportunities/lifecycle";
import {
  extractApplicationId,
  isApplicationBackedId,
  jobApplicationToOpportunityCard,
} from "@/lib/opportunities/pipeline-filters";
import {
  TAB_SORT_CONFIG,
  sortOpportunities,
  tabKeyFromValue,
  type JobsTabKey,
} from "@/lib/opportunities/sorting";
import type { MasterProfileInput } from "@/lib/validations/profile.schema";
import {
  CommandDeckFrame,
  tabRailRowClassName,
  useTabRailClasses,
  TabCountBadge,
  TabRailIcon,
} from "@/components/ui/tactile/segmented-tabs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LabelTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type JobsRadarProps = {
  accountId: string;
  jobs: JobApplication[];
  opportunities: JobOpportunity[];
  profile: MasterProfileInput | null;
  matchThreshold: number;
  retentionDays?: number;
  initialTab?: string;
  initialOpportunityId?: string;
  isEmbeddedAiEnabled?: boolean;
  isAutoDispatchEnabled?: boolean;
};

const tabDescriptions: Record<string, string> = {
  leads:
    "Sourced opportunities and recruiter outreach matching your profile preferences.",
  applied: "Submitted applications and confirmation tracking records.",
  action:
    "Upcoming assessment links, interview requests, and urgent recruiter actions.",
  history: "Archived, dismissed, and rejected roles stored for reference.",
};

export function JobsRadar({
  accountId,
  jobs,
  opportunities,
  profile,
  matchThreshold,
  retentionDays = 30,
  initialTab,
  initialOpportunityId,
  isEmbeddedAiEnabled,
  isAutoDispatchEnabled,
}: JobsRadarProps) {
  const router = useRouter();
  const {
    listClassName: segmentedTabsListClassName,
    triggerClassName: segmentedTabsTriggerClassName,
  } = useTabRailClasses();
  const [pending, startTransition] = useTransition();
  const [draftJob, setDraftJob] = useState<JobApplication | null>(null);
  const [draftOpportunity, setDraftOpportunity] =
    useState<JobOpportunity | null>(null);
  const [threshold, setThreshold] = useState(matchThreshold);
  const [prevMatchThreshold, setPrevMatchThreshold] = useState(matchThreshold);
  if (prevMatchThreshold !== matchThreshold) {
    setPrevMatchThreshold(matchThreshold);
    setThreshold(matchThreshold);
  }
  const jobRadarTabValues = useMemo(
    () => JOB_RADAR_PAGE_TABS.map((item) => item.value),
    []
  );
  const fallbackTab = initialTab ?? "leads";
  const activeTab: string = useSyncExternalStore(
    subscribePageTabs,
    () =>
      resolveInitialPageTab({
        href: "/jobs",
        allowed: jobRadarTabValues,
        fallback: fallbackTab,
        accountId,
      }),
    () => fallbackTab
  );
  const [sortByTab, setSortByTab] = useState<Record<JobsTabKey, string>>(() => ({
    leads: TAB_SORT_CONFIG.leads.defaultSort,
    applied: TAB_SORT_CONFIG.applied.defaultSort,
    action_required: TAB_SORT_CONFIG.action_required.defaultSort,
    history: TAB_SORT_CONFIG.history.defaultSort,
  }));
  const activeTabKey = tabKeyFromValue(activeTab);
  const sort = sortByTab[activeTabKey];
  const setSort = useCallback(
    (nextSort: string) => {
      setSortByTab((prev) =>
        prev[activeTabKey] === nextSort
          ? prev
          : { ...prev, [activeTabKey]: nextSort }
      );
    },
    [activeTabKey]
  );
  const [dragDropZone, setDragDropZone] = useState<string | null>(null);
  const suppressTabChangeRef = useRef(false);

  const [viewEmailMessageId, setViewEmailMessageId] = useState<string | null>(
    null
  );
  const [viewEmailSubject, setViewEmailSubject] = useState<string | null>(null);
  const [viewEmailFrom, setViewEmailFrom] = useState<string | null>(null);

  const handleViewOriginalEmail = useCallback(async (opp: JobOpportunity) => {
    try {
      const res = await getOpportunityMessageIdAction(opp.id);
      if (res.ok && res.data) {
        setViewEmailMessageId(res.data.messageId);
        setViewEmailSubject(res.data.subject);
        setViewEmailFrom(res.data.from);
      } else {
        toast.error(res.ok ? "Message not found" : formatToastError(res.error));
      }
    } catch {
      toast.error("Failed to load email message");
    }
  }, []);

  function handleTabChange(nextTab: string) {
    if (suppressTabChangeRef.current) return;
    persistActivePageTab("/jobs", nextTab, accountId);
  }

  useEffect(() => {
    const pending = peekSidebarPageTab("/jobs", jobRadarTabValues);
    if (!pending) return;
    persistActivePageTab("/jobs", pending, accountId);
    const clearId = window.setTimeout(() => clearSidebarPageTab(), 0);
    return () => window.clearTimeout(clearId);
  }, [accountId, jobRadarTabValues, activeTab]);

  const handleDragZoneChange = useCallback((zoneId: string | null) => {
    setDragDropZone(zoneId);
  }, []);

  function commitThreshold(value: number) {
    const next = Math.min(100, Math.max(0, Math.round(value)));
    setThreshold(next);
    startTransition(async () => {
      const result = await updateMatchThreshold(accountId, next);
      if (!result.ok) {
        toast.error(formatToastError(result.error));
        setThreshold(matchThreshold);
        return;
      }
      router.refresh();
    });
  }

  // Leads: discoveries not user-archived, filtered by live threshold (0% = all).
  const opportunityLeadsAll = useMemo(() => {
    return opportunities.filter(
      (o) =>
        o.status === "DISCOVERED" &&
        !isUserArchived(o) &&
        meetsMatchThreshold(o.matchScore, threshold)
    );
  }, [opportunities, threshold]);

  const actionApplications = useMemo(
    () =>
      jobs
        .filter(
          (j) =>
            (j.status === "OA" ||
              j.status === "INTERVIEW" ||
              j.status === "OFFER") &&
            !j.isTrashed
        )
        .map((j) => jobApplicationToOpportunityCard(j, accountId)),
    [jobs, accountId]
  );

  const appliedApplications = useMemo(
    () =>
      jobs
        .filter((j) => j.status === "APPLIED")
        .map((j) => jobApplicationToOpportunityCard(j, accountId)),
    [jobs, accountId]
  );

  const historyApplications = useMemo(
    () =>
      jobs
        .filter((j) => ["REJECTION", "ARCHIVED"].includes(j.status))
        .map((j) => jobApplicationToOpportunityCard(j, accountId)),
    [jobs, accountId]
  );

  const opportunityAction = useMemo(
    () => [
      ...opportunities.filter(
        (o) => o.status === "REVIEW_READY" && !isUserArchived(o)
      ),
      ...actionApplications,
    ],
    [opportunities, actionApplications]
  );
  const opportunityApplied = useMemo(
    () => [
      ...opportunities.filter(
        (o) => o.status === "APPLIED" && !isUserArchived(o)
      ),
      ...appliedApplications,
    ],
    [opportunities, appliedApplications]
  );

  // History: dismissed + user-archived opportunities + rejected/archived applications.
  const opportunityHistory = useMemo(
    () => [
      ...opportunities.filter((o) => isInHistory(o)),
      ...historyApplications,
    ],
    [opportunities, historyApplications]
  );

  const sortedOpportunityLeads = useMemo(
    () => sortOpportunities(opportunityLeadsAll, sortByTab.leads),
    [opportunityLeadsAll, sortByTab.leads]
  );
  const sortedOpportunityApplied = useMemo(
    () => sortOpportunities(opportunityApplied, sortByTab.applied),
    [opportunityApplied, sortByTab.applied]
  );
  const sortedOpportunityAction = useMemo(
    () => sortOpportunities(opportunityAction, sortByTab.action_required),
    [opportunityAction, sortByTab.action_required]
  );
  const sortedOpportunityHistory = useMemo(
    () => sortOpportunities(opportunityHistory, sortByTab.history),
    [opportunityHistory, sortByTab.history]
  );
  const archivedLeadCount = useMemo(
    () =>
      opportunities.filter(
        (o) =>
          o.status === "DISCOVERED" &&
          !isUserArchived(o) &&
          !meetsMatchThreshold(o.matchScore, threshold)
      ).length,
    [opportunities, threshold]
  );
  const hasOpportunityLeads = useMemo(
    () =>
      opportunities.some(
        (o) => o.status === "DISCOVERED" && !isUserArchived(o)
      ),
    [opportunities]
  );
  const discoveredLeadCount = useMemo(
    () =>
      opportunities.filter(
        (o) => o.status === "DISCOVERED" && !isUserArchived(o)
      ).length,
    [opportunities]
  );

  const leadCount = discoveredLeadCount;
  const appliedCount = opportunityApplied.length;
  const actionCount = opportunityAction.length;
  const historyCount = opportunityHistory.length;

  function handleApplicationDismiss(opp: JobOpportunity) {
    if (!isApplicationBackedId(opp.id)) return;
    startTransition(async () => {
      const result = await updateApplicationStatus(
        extractApplicationId(opp.id),
        "ARCHIVED"
      );
      if (!result.success) {
        toast.error(formatToastError(result.error));
        return;
      }
      toast.success("Archived");
      router.refresh();
    });
  }

  function handleApplicationRestore(opp: JobOpportunity) {
    if (!isApplicationBackedId(opp.id)) return;
    const targetStatus = opp.status === "REJECTION" ? "APPLIED" : "LEAD";
    startTransition(async () => {
      const result = await updateApplicationStatus(
        extractApplicationId(opp.id),
        targetStatus
      );
      if (!result.success) {
        toast.error(formatToastError(result.error));
        return;
      }
      toast.success(
        targetStatus === "APPLIED"
          ? "Restored to applied"
          : "Restored to leads"
      );
      router.refresh();
    });
  }

  function handleOpportunitySend(opp: JobOpportunity) {
    startTransition(async () => {
      const result = await sendOpportunityApplication(opp.id, false);
      if (!result.ok) {
        toast.error(formatToastError(result.error));
        return;
      }
      toast.success("Application sent");
      router.refresh();
    });
  }

  const deckVariant: "leads" | "applied" | "action" | "history" =
    activeTab === "applied"
      ? "applied"
      : activeTab === "action"
        ? "action"
        : activeTab === "history"
          ? "history"
          : "leads";
  const deckOpportunities =
    deckVariant === "applied"
      ? sortedOpportunityApplied
      : deckVariant === "action"
        ? sortedOpportunityAction
        : deckVariant === "history"
          ? sortedOpportunityHistory
          : sortedOpportunityLeads;
  const showOpportunityDeck =
    deckOpportunities.length > 0 ||
    (deckVariant === "leads" && archivedLeadCount > 0);
  const deckEmptyText =
    deckVariant === "applied"
      ? "No applied opportunities."
      : deckVariant === "action"
        ? "No drafts awaiting review."
        : deckVariant === "history"
          ? "No matching history items."
          : archivedLeadCount > 0
            ? `All ${archivedLeadCount} lead${archivedLeadCount === 1 ? "" : "s"} scored below your ${threshold}% match threshold. Adjust the threshold slider above to view them.`
            : "No matching opportunities.";

  return (
    <>
    <OpportunitiesView
      key={deckVariant}
      accountId={accountId}
      opportunities={deckOpportunities}
      matchThreshold={threshold}
      retentionDays={retentionDays}
      variant={deckVariant}
      pending={pending}
      isEmbeddedAiEnabled={isEmbeddedAiEnabled}
      isAutoDispatchEnabled={isAutoDispatchEnabled}
      emptyText={deckEmptyText}
      showThresholdControl={deckVariant === "leads"}
      onThresholdChange={deckVariant === "leads" ? setThreshold : undefined}
      onThresholdCommit={deckVariant === "leads" ? commitThreshold : undefined}
      hiddenCount={deckVariant === "leads" ? archivedLeadCount : 0}
      sortOption={sort}
      onSortOptionChange={setSort}
      suppressTabChangeRef={suppressTabChangeRef}
      onDragZoneChange={handleDragZoneChange}
      onReviewDraft={
        deckVariant === "leads" || deckVariant === "action"
          ? (opp) => setDraftOpportunity(opp)
          : undefined
      }
      onSendNow={
        deckVariant === "leads" || deckVariant === "action"
          ? handleOpportunitySend
          : undefined
      }
      onDismiss={
        deckVariant === "action" ? handleApplicationDismiss : undefined
      }
      onRestore={
        deckVariant === "history" ? handleApplicationRestore : undefined
      }
      onViewOriginalEmail={handleViewOriginalEmail}
      onMarkApplied={
        deckVariant === "leads"
          ? (opp) => {
              startTransition(async () => {
                await markOpportunityExternalApplied(opp.id);
                toast.success("Marked as applied");
                router.refresh();
              });
            }
          : undefined
      }
      onUnmarkApplied={
        deckVariant === "applied"
          ? (opp) => {
              startTransition(async () => {
                if (isApplicationBackedId(opp.id)) {
                  const res = await updateApplicationStatus(
                    extractApplicationId(opp.id),
                    "LEAD"
                  );
                  if (!res.success) {
                    toast.error(formatToastError(res.error));
                    return;
                  }
                } else {
                  await unmarkApplied(opp.id);
                }
                toast.success("Moved back to leads");
                router.refresh();
              });
            }
          : undefined
      }
    >
    {(toolbar, opportunityBody) => (
    <div>
      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <CommandDeckFrame
          toolbar={showOpportunityDeck ? toolbar : null}
          rail={
        <div className={cn(tabRailRowClassName, "mb-0")}>
          <div className="flex items-center gap-1.5">
            <TabsList
              className={segmentedTabsListClassName}
              data-mp-tab-rail=""
              // Phones: full-width segmented control (globals.css).
              data-mp-tab-rail-fit=""
            >
              {/*
                Tip wraps a span — not TabsTrigger. Tooltip asChild would
                overwrite data-state and kill the teal active edge indicator.
              */}
              <LabelTooltip
                label={tabDescriptions.leads}
                side="bottom"
                contentClassName="text-left"
              >
                <span className="inline-flex">
                  <TabsTrigger
                    value="leads"
                    data-dnd-drop-zone="leads"
                    className={cn(
                      segmentedTabsTriggerClassName,
                      dragDropZone === "leads" &&
                        "ring-2 ring-brand/70 ring-offset-2 ring-offset-background"
                    )}
                  >
                    <TabRailIcon icon={JOB_RADAR_TAB_ICON.leads} />
                    <span>{JOB_RADAR_TAB_LABEL.leads}</span>
                    <TabCountBadge count={leadCount} />
                  </TabsTrigger>
                </span>
              </LabelTooltip>
              <LabelTooltip
                label={tabDescriptions.applied}
                side="bottom"
                contentClassName="text-left"
              >
                <span className="inline-flex">
                  <TabsTrigger
                    value="applied"
                    data-dnd-drop-zone="applied"
                    className={cn(
                      segmentedTabsTriggerClassName,
                      dragDropZone === "applied" &&
                        "ring-2 ring-brand/70 ring-offset-2 ring-offset-background"
                    )}
                  >
                    <TabRailIcon icon={JOB_RADAR_TAB_ICON.applied} />
                    <span>{JOB_RADAR_TAB_LABEL.applied}</span>
                    <TabCountBadge count={appliedCount} />
                  </TabsTrigger>
                </span>
              </LabelTooltip>
              <LabelTooltip
                label={tabDescriptions.action}
                side="bottom"
                contentClassName="text-left"
              >
                <span className="inline-flex">
                  <TabsTrigger
                    value="action"
                    data-dnd-drop-zone="action_required"
                    className={cn(
                      segmentedTabsTriggerClassName,
                      dragDropZone === "action_required" &&
                        "ring-2 ring-[#955823]/70 ring-offset-2 ring-offset-background dark:ring-[#eba970]/70"
                    )}
                  >
                    <TabRailIcon icon={JOB_RADAR_TAB_ICON.action} />
                    <span className="truncate">
                      <span className="max-[743px]:hidden">{JOB_RADAR_TAB_LABEL.action}</span>
                      <span className="min-[744px]:hidden">Action</span>
                    </span>
                    <TabCountBadge count={actionCount} />
                  </TabsTrigger>
                </span>
              </LabelTooltip>
              <LabelTooltip
                label={tabDescriptions.history}
                side="bottom"
                contentClassName="text-left"
              >
                <span className="inline-flex">
                  <TabsTrigger
                    value="history"
                    data-dnd-drop-zone="history"
                    className={cn(
                      segmentedTabsTriggerClassName,
                      dragDropZone === "history" &&
                        "ring-2 ring-[#c21f10]/70 ring-offset-2 ring-offset-background"
                    )}
                  >
                    <TabRailIcon icon={JOB_RADAR_TAB_ICON.history} />
                    <span>{JOB_RADAR_TAB_LABEL.history}</span>
                    <TabCountBadge count={historyCount} />
                  </TabsTrigger>
                </span>
              </LabelTooltip>
            </TabsList>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SyncControls accountId={accountId} />
          </div>
        </div>
          }
        >

        <TabsContent value="leads" className="relative z-0 mt-0 space-y-3">
          {leadCount === 0 && !hasOpportunityLeads ? (
            <EmptyState
              icon={Inbox}
              title="No leads in the queue yet"
              description="Synced roles that meet your match threshold show up here."
            />
          ) : (
            <div className="space-y-4">
              {showOpportunityDeck && deckVariant === "leads" ? (
                opportunityBody
              ) : null}
            </div>
          )}
        </TabsContent>

        <TabsContent value="applied" className="relative z-0 mt-0 space-y-4">
          {appliedCount === 0 ? (
            <EmptyState
              icon={Send}
              title="No active applications"
              description="Roles you've marked applied wait here for a response."
            />
          ) : showOpportunityDeck && deckVariant === "applied" ? (
            opportunityBody
          ) : null}
        </TabsContent>

        <TabsContent value="action" className="relative z-0 mt-0 space-y-4">
          {actionCount === 0 ? (
            <EmptyState
              icon={Bell}
              title="Nothing needs your attention"
              description="Assessments, deadlines, and follow-ups land in this tab."
            />
          ) : showOpportunityDeck && deckVariant === "action" ? (
            opportunityBody
          ) : null}
        </TabsContent>

        <TabsContent value="history" className="relative z-0 mt-0 space-y-4">
          {historyCount === 0 ? (
            <EmptyState
              icon={Archive}
              title="No history yet"
              description="Archived, dismissed, and rejected roles collect here."
            />
          ) : showOpportunityDeck && deckVariant === "history" ? (
            opportunityBody
          ) : null}
        </TabsContent>
        </CommandDeckFrame>
      </Tabs>
    </div>
    )}
    </OpportunitiesView>

      <DraftReviewDialog
        open={Boolean(draftJob)}
        onOpenChange={(open) => !open && setDraftJob(null)}
        application={draftJob}
        onCompleted={() => router.refresh()}
      />
      <OpportunityDraftDialog
        open={Boolean(draftOpportunity)}
        onOpenChange={(open) => !open && setDraftOpportunity(null)}
        opportunity={draftOpportunity}
        onCompleted={() => router.refresh()}
      />
      <ViewEmailDialog
        open={Boolean(viewEmailMessageId)}
        onOpenChange={(open) => {
          if (!open) {
            setViewEmailMessageId(null);
            setViewEmailSubject(null);
            setViewEmailFrom(null);
          }
        }}
        messageId={viewEmailMessageId}
        initialSubject={viewEmailSubject}
        initialFrom={viewEmailFrom}
      />
    </>
  );
}

