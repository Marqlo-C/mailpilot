"use client";

import {
  ToolbarDivider,
  ToolbarHalf,
  ToolbarHistoryStatusFilter,
  ToolbarMetaRow,
  ToolbarRoot,
  ToolbarScoreSlider,
  ToolbarSearch,
  ToolbarSearchAddon,
  ToolbarSelectAll,
  ToolbarSortSelect,
  ToolbarSourceFilter,
  ToolbarTelemetry,
} from "@/components/features/opportunities/toolbar/pipeline-toolbar-primitives";
import { ToolbarPageNav, ToolbarPageSizeSelect } from "@/components/ui/composites/pipeline-pagination";
import type {
  HistoryStatusFilter,
  PipelineTab,
  SourceFilter,
} from "@/lib/opportunities/pipeline-filters";

export type PipelineToolbarProps = {
  activeTab: PipelineTab;
  totalCount: number;
  visibleCount: number;
  selectedCount: number;
  isAllSelected: boolean;
  onToggleSelectAll: () => void;
  minScore?: number;
  onMinScoreChange?: (score: number) => void;
  onMinScoreCommit?: (score: number) => void;
  scoreDisabled?: boolean;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  sourceFilter?: SourceFilter;
  onSourceFilterChange?: (filter: SourceFilter) => void;
  historyFilter?: HistoryStatusFilter;
  onHistoryFilterChange?: (filter: HistoryStatusFilter) => void;
  sortOption: string;
  onSortOptionChange: (sort: string) => void;
  showTelemetry?: boolean;
  pageSize?: number;
  pageSizeOptions?: readonly number[];
  onPageSizeChange?: (size: number) => void;
  currentPage?: number;
  totalPages?: number;
  onPageChange?: (page: number) => void;
  hasActiveTransientFilters?: boolean;
  onResetTransientFilters?: () => void;
};

/**
 * Two-row Job Radar filter chrome:
 * 1) Filter card — Select All, Score, Search (+ Source/History/Sort addons)
 * 2) Meta bar — result counts (left) + page readout and page size (right)
 */
export function PipelineToolbar({
  activeTab,
  totalCount,
  visibleCount,
  selectedCount,
  isAllSelected,
  onToggleSelectAll,
  minScore = 0,
  onMinScoreChange,
  onMinScoreCommit,
  scoreDisabled = false,
  searchQuery,
  onSearchQueryChange,
  sourceFilter = "all",
  onSourceFilterChange,
  historyFilter = "all",
  onHistoryFilterChange,
  sortOption,
  onSortOptionChange,
  showTelemetry = true,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
  currentPage,
  totalPages,
  onPageChange,
  hasActiveTransientFilters = false,
  onResetTransientFilters,
}: PipelineToolbarProps) {
  const showScore = activeTab === "leads" && Boolean(onMinScoreChange);
  const showSource =
    (activeTab === "leads" || activeTab === "applied") &&
    Boolean(onSourceFilterChange);
  const showHistoryStatus =
    activeTab === "history" && Boolean(onHistoryFilterChange);
  const canSelect = visibleCount > 0;
  const isIndeterminate =
    selectedCount > 0 && selectedCount < visibleCount && !isAllSelected;
  const selectLabel = isAllSelected ? "Deselect All" : "Select All";
  const hiddenCount = Math.max(0, totalCount - visibleCount);

  return (
    // Above the listing grid so the search filters panel isn't painted under cards.
    <div className="relative z-20 mb-0">
      <ToolbarRoot className="mb-1.5">
        {showScore ? (
          <>
            {/* Desktop/tablet: select-all + match slider get their own half.
                Phones: hidden — select-all joins the search row and the slider
                moves into the Filters panel, so the deck is one row tall. */}
            <ToolbarHalf className="max-[743px]:hidden">
              {/* 12px each side — same as subscription row checkboxes (pl-3 / gap-3).
                  pl-1 + ToolbarRoot px-2 = 12px from the plate edge. */}
              <div className="flex shrink-0 items-center gap-3 pl-1">
                <ToolbarSelectAll
                  checked={isAllSelected}
                  indeterminate={isIndeterminate}
                  onToggle={onToggleSelectAll}
                  label={selectLabel}
                  disabled={!canSelect}
                />
                <ToolbarDivider className="mx-0" />
              </div>
              <ToolbarScoreSlider
                value={minScore}
                disabled={scoreDisabled}
                onChange={onMinScoreChange}
                onCommit={onMinScoreCommit}
              />
            </ToolbarHalf>
            <ToolbarDivider className="hidden min-[744px]:block" />
            <ToolbarHalf>
              <div className="flex shrink-0 items-center gap-3 pl-1 min-[744px]:hidden">
                <ToolbarSelectAll
                  checked={isAllSelected}
                  indeterminate={isIndeterminate}
                  onToggle={onToggleSelectAll}
                  label={selectLabel}
                  disabled={!canSelect}
                />
                <ToolbarDivider className="mx-0" />
              </div>
              <ToolbarSearch
                searchQuery={searchQuery}
                onSearchChange={onSearchQueryChange}
                placeholder="Looking for a role, company, or city? Let's get started..."
                ariaLabel="Search jobs by role, company, or city"
              >
                {/* Phones only: the match slider lives in the Filters panel. */}
                <ToolbarSearchAddon label="Match" className="w-[min(17rem,calc(100vw-5rem))] min-[744px]:hidden">
                  <ToolbarScoreSlider
                    value={minScore}
                    disabled={scoreDisabled}
                    onChange={onMinScoreChange}
                    onCommit={onMinScoreCommit}
                  />
                </ToolbarSearchAddon>

                {showSource ? (
                  <ToolbarSearchAddon label="Filter · Type">
                    <ToolbarSourceFilter
                      value={sourceFilter}
                      onChange={onSourceFilterChange!}
                    />
                  </ToolbarSearchAddon>
                ) : null}

                {showHistoryStatus ? (
                  <ToolbarSearchAddon label="Filter · Status">
                    <ToolbarHistoryStatusFilter
                      value={historyFilter}
                      onChange={onHistoryFilterChange!}
                    />
                  </ToolbarSearchAddon>
                ) : null}

                <ToolbarSearchAddon label="Sort">
                  <ToolbarSortSelect
                    activeTab={activeTab}
                    sortOption={sortOption}
                    onSortOptionChange={onSortOptionChange}
                  />
                </ToolbarSearchAddon>
              </ToolbarSearch>
            </ToolbarHalf>
          </>
        ) : (
          // One half so select-all and search share a row on phones too
          // (separate items wrapped into two rows under the toolbar's flex-wrap).
          <ToolbarHalf>
            <div className="flex shrink-0 items-center gap-3 pl-1">
              <ToolbarSelectAll
                checked={isAllSelected}
                indeterminate={isIndeterminate}
                onToggle={onToggleSelectAll}
                label={selectLabel}
                disabled={!canSelect}
              />
              <ToolbarDivider className="mx-0" />
            </div>
            <ToolbarSearch
              searchQuery={searchQuery}
              onSearchChange={onSearchQueryChange}
              placeholder="Looking for a role, company, or city? Let's get started..."
              ariaLabel="Search jobs by role, company, or city"
            >
              {showSource ? (
                <ToolbarSearchAddon label="Filter · Type">
                  <ToolbarSourceFilter
                    value={sourceFilter}
                    onChange={onSourceFilterChange!}
                  />
                </ToolbarSearchAddon>
              ) : null}

              {showHistoryStatus ? (
                <ToolbarSearchAddon label="Filter · Status">
                  <ToolbarHistoryStatusFilter
                    value={historyFilter}
                    onChange={onHistoryFilterChange!}
                  />
                </ToolbarSearchAddon>
              ) : null}

              <ToolbarSearchAddon label="Sort">
                <ToolbarSortSelect
                  activeTab={activeTab}
                  sortOption={sortOption}
                  onSortOptionChange={onSortOptionChange}
                />
              </ToolbarSearchAddon>
            </ToolbarSearch>
          </ToolbarHalf>
        )}
      </ToolbarRoot>

      <ToolbarMetaRow>
        <div className="min-w-0">
          {showTelemetry ? (
            <ToolbarTelemetry
              visibleCount={visibleCount}
              totalCount={totalCount}
              hiddenCount={hiddenCount}
              onResetFilters={
                hasActiveTransientFilters
                  ? onResetTransientFilters
                  : undefined
              }
            />
          ) : null}
        </div>
        {/* Phones use the pagination under the list instead of this mini nav. */}
        <div className="flex shrink-0 items-center gap-2 max-[743px]:hidden">
          {typeof currentPage === "number" &&
          typeof totalPages === "number" &&
          onPageChange ? (
            <ToolbarPageNav
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={onPageChange}
            />
          ) : null}
          {typeof pageSize === "number" && onPageSizeChange ? (
            <ToolbarPageSizeSelect
              value={pageSize}
              options={pageSizeOptions}
              onChange={onPageSizeChange}
            />
          ) : null}
        </div>
      </ToolbarMetaRow>
    </div>
  );
}
