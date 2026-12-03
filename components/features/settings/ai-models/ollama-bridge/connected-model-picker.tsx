"use client";

import { Cpu, Globe, RefreshCw } from "lucide-react";
import { Loader } from "@/components/ui/loader";
import { Badge } from "@/components/ui/badge";
import { AppMenuSelect } from "@/components/ui/app-menu";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SettingsStatusCard } from "@/components/ui/tactile/nested-settings-card";
import { cn } from "@/lib/utils";

export type ConnectionStatus =
  | "connected"
  | "waiting"
  | "offline"
  | "error"
  | "checking";

export interface ConnectedModelPickerProps {
  mounted: boolean;
  isConnected: boolean;
  displayStatus: ConnectionStatus;
  url: string;
  statusMessage: string | null;
  models: string[];
  selectOptions: string[];
  selectedModel: string;
  ollamaConcurrency: number;
  useOllama: boolean;
  disabled: boolean;
  verifying: boolean;
  onRefreshModels: () => void;
  onSelectModel: (model: string) => void;
  onSelectConcurrency: (concurrency: number) => void;
}

export function ConnectedModelPicker({
  mounted,
  isConnected,
  displayStatus,
  url,
  statusMessage,
  models,
  selectOptions,
  selectedModel,
  ollamaConcurrency,
  useOllama,
  disabled,
  verifying,
  onRefreshModels,
  onSelectModel,
  onSelectConcurrency,
}: ConnectedModelPickerProps) {
  const activeOption = selectOptions.includes(selectedModel)
    ? selectedModel
    : selectOptions[0] ?? "";

  return (
    <SettingsStatusCard
      className="mx-9"
      statusDot={
        <span
          className={cn(
            "relative flex h-2.5 w-2.5 rounded-full shrink-0",
            isConnected
              ? "bg-emerald-500"
              : displayStatus === "checking"
                ? "bg-teal-500"
                : "bg-amber-500"
          )}
        >
          <span
            className={cn(
              "absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping",
              isConnected
                ? "bg-emerald-400"
                : displayStatus === "checking"
                  ? "bg-teal-400"
                  : "bg-amber-400"
            )}
          />
        </span>
      }
      title={
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-foreground truncate">
            {isConnected
              ? "Local Ollama Connected & Active"
              : displayStatus === "checking"
                ? "Verifying Bridge Connection…"
                : "Waiting for bridge connection"}
          </span>
          {isConnected && (
            <Badge
              variant="outline"
              className="h-4.5 px-1.5 text-[10px] font-medium border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            >
              Active
            </Badge>
          )}
        </div>
      }
      subtitle={
        <div className="space-y-1">
          <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-1.5">
            {isConnected ? (
              <>
                <span>Tunnel registered and listening via</span>
                <code className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-normal text-foreground">
                  <Globe className="size-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{url.trim() || "local endpoint"}</span>
                </code>
                <Badge
                  variant="outline"
                  className="h-4.5 px-1.5 text-[10px] font-medium border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-400"
                >
                  Active embedding model: nomic-embed-text
                </Badge>
              </>
            ) : (
              <span>Run either command above to connect your local GPU/CPU</span>
            )}
          </div>
          {statusMessage && !statusMessage.toLowerCase().includes("model") && (
            <p className="text-[11px] text-muted-foreground">{statusMessage}</p>
          )}
        </div>
      }
      badge={
        isConnected ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-[11px] font-medium text-foreground">
              <Cpu className="size-3 text-primary" />
              <span>
                {models.length > 0
                  ? `${models.length} model${models.length === 1 ? "" : "s"} available`
                  : statusMessage ||
                    `${selectOptions.length} model${selectOptions.length === 1 ? "" : "s"} available`}
              </span>
            </span>
          </div>
        ) : null
      }
      curvedDivider={Boolean(mounted && isConnected)}
    >
      {mounted && isConnected ? (
        <div className="space-y-3 transition-all animate-in fade-in-50 duration-200">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <Label
                htmlFor="ollama-model"
                className="text-xs font-semibold tracking-tight text-foreground cursor-pointer"
              >
                Active local model
              </Label>
              <p className="text-[11px] text-muted-foreground leading-normal">
                {useOllama
                  ? "Requests for this account run against this model."
                  : "Requests will run against this model when Local Ollama is enabled."}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
              disabled={disabled || verifying}
              onClick={onRefreshModels}
              title="Refresh models"
              aria-label="Refresh models"
            >
              {verifying ? (
                <Loader size="sm" className="text-primary" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>

          {selectOptions.length > 0 ? (
            <AppMenuSelect
              id="ollama-model"
              surface="light"
              disabled={disabled}
              value={activeOption}
              triggerClassName="font-mono"
              options={selectOptions.map((name) => ({
                value: name,
                label: <span className="font-mono">{name}</span>,
              }))}
              onChange={(name) => {
                if (name === activeOption) return;
                onSelectModel(name);
              }}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              No models returned. Click Refresh.
            </p>
          )}

          <div className="space-y-1.5 pt-2 border-t border-border/40">
            <div className="flex items-center justify-between gap-2">
              <Label
                htmlFor="ollama-embed-model"
                className="text-xs font-semibold tracking-tight text-foreground"
              >
                Active embedding model
              </Label>
              <Badge
                variant="outline"
                className="h-4.5 px-1.5 text-[10px] font-medium border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-400"
              >
                Calibrated
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground leading-normal">
              Used for vector crossover scoring and semantic transferable skills.
            </p>
            <div className="flex items-center justify-between rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs font-mono text-foreground">
              <span>nomic-embed-text</span>
              <span className="text-[10px] font-sans text-muted-foreground">Default</span>
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-border/40">
            <div className="flex items-center justify-between gap-2">
              <Label
                htmlFor="ollama-concurrency"
                className="text-xs font-semibold tracking-tight text-foreground"
              >
                Concurrent requests
              </Label>
              <span className="text-[10px] font-medium text-muted-foreground">
                OLLAMA_NUM_PARALLEL
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-normal">
              Interactive drafts always jump ahead of background sync. Raise this only on 16GB+ VRAM GPUs, then restart your bridge.
            </p>
            <AppMenuSelect
              id="ollama-concurrency"
              surface="light"
              disabled={disabled}
              value={String(ollamaConcurrency)}
              options={[
                { value: "1", label: "1 slot — Safe default (8GB+ VRAM)" },
                { value: "2", label: "2 slots — Parallel sync + drafts (16GB+ VRAM)" },
                { value: "3", label: "3 slots — High throughput (24GB+ VRAM)" },
                { value: "4", label: "4 slots — Maximum parallel (24GB+ VRAM)" },
              ]}
              onChange={(val) => {
                const parsed = Number(val);
                if (!Number.isFinite(parsed) || parsed === ollamaConcurrency) return;
                onSelectConcurrency(parsed);
              }}
            />
          </div>
        </div>
      ) : null}
    </SettingsStatusCard>
  );
}
