"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot } from "lucide-react";
import { toast } from "sonner";
import { formatToastError } from "@/lib/utils/ui/toast-format";
import { useHydrated } from "@/hooks/use-hydrated";

import {
  updateBridgeSecret,
  updateLlmProvider,
  updateOllamaModel,
  updateOllamaUrl,
  updateOllamaConcurrency,
} from "@/app/actions/settings";
import type { CloudLlmProvider } from "@/lib/ai/provider.schema";
import { SETTINGS_CARD_CLASSNAME } from "@/lib/utils/navigation/settings-chrome";
import { WaveToggle } from "@/components/ui/tactile/wave-toggle";
import { SettingsSectionCard } from "@/components/ui/tactile/nested-settings-card";
import type { ScrapingAntUsage, HasDataUsage } from "@/lib/validations/rules.schema";
import {
  type StoredOllamaAccordionState,
  loadStoredOllamaAccordion,
  saveStoredOllamaAccordion,
} from "@/lib/utils/navigation/settings-accordion";
import { OllamaBridgeCard } from "./ollama-bridge";
import type { ConnectionStatus } from "./ollama-bridge/connected-model-picker";
import { CloudProviderCard } from "./cloud-provider-card";
import { BotBypassCard } from "./bot-bypass-card";

export type AiModelsCardProps = {
  accountId: string | null;
  accountEmail: string | null;
  llmProvider: string;
  localOllamaUrl: string;
  ollamaModel: string;
  ollamaConcurrency?: number;
  isDev?: boolean;
  bridgeSecret: string;
  availableModels?: string[];
  bridgeConnected?: boolean;
  allowCloudFallback?: boolean;
  cloudProvider?: CloudLlmProvider;
  cloudModel?: string | null;
  cloudModelProvider?: CloudLlmProvider | null;
  maskedApiKey?: string | null;
  maskedScrapingAntApiKey?: string | null;
  scrapingAntUsage?: ScrapingAntUsage | null;
  maskedHasDataApiKey?: string | null;
  hasDataUsage?: HasDataUsage | null;
  maskedJinaApiKey?: string | null;
  enableWebScrapingProxies?: boolean;
  initialAccordion?: StoredOllamaAccordionState | null;
  serverOrigin?: string;
};

type VerifyResponse = {
  connected?: boolean;
  status?: ConnectionStatus;
  models?: string[];
  activeUrl?: string;
  error?: string;
  cleared?: boolean;
  trustedCli?: boolean;
};

function deriveConnectionStatus(
  bridgeConnected: boolean,
  storedUrl: string
): ConnectionStatus {
  if (bridgeConnected && storedUrl.trim()) return "connected";
  if (!storedUrl.trim()) return "waiting";
  return "offline";
}

function generateBridgeSecret(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

export function AiModelsCard({
  accountId,
  accountEmail,
  llmProvider,
  localOllamaUrl,
  ollamaModel,
  ollamaConcurrency: initialOllamaConcurrency = 1,
  bridgeSecret: initialBridgeSecret,
  availableModels: initialModels = [],
  bridgeConnected: initialConnected = false,
  allowCloudFallback = false,
  cloudProvider = "OPENROUTER",
  cloudModel = null,
  cloudModelProvider = null,
  maskedApiKey = null,
  maskedScrapingAntApiKey = null,
  scrapingAntUsage = null,
  maskedHasDataApiKey = null,
  hasDataUsage = null,
  maskedJinaApiKey = null,
  enableWebScrapingProxies = true,
  initialAccordion,
  serverOrigin,
}: AiModelsCardProps) {
  const router = useRouter();
  const [url, setUrl] = useState(localOllamaUrl);
  const [selectedModel, setSelectedModel] = useState(ollamaModel);
  const [ollamaConcurrency, setOllamaConcurrency] = useState(
    initialOllamaConcurrency
  );
  const [prevOllamaConcurrency, setPrevOllamaConcurrency] = useState(
    initialOllamaConcurrency
  );
  if (prevOllamaConcurrency !== initialOllamaConcurrency) {
    setPrevOllamaConcurrency(initialOllamaConcurrency);
    setOllamaConcurrency(initialOllamaConcurrency);
  }
  const [models, setModels] = useState<string[]>(
    initialModels.length > 0
      ? initialModels
      : ollamaModel
        ? [ollamaModel]
        : []
  );
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    () => deriveConnectionStatus(initialConnected, localOllamaUrl)
  );
  const [bridgeSecret, setBridgeSecret] = useState(initialBridgeSecret);
  const [copiedOsCommand, setCopiedOsCommand] = useState<"mac" | "win" | null>(
    null
  );
  const mounted = useHydrated();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [pending, startTransition] = useTransition();

  const useOllama = llmProvider === "LOCAL_OLLAMA";
  const initialOllamaState =
    initialAccordion ?? loadStoredOllamaAccordion(accountId);
  const [ollamaSubOpen, setOllamaSubOpen] = useState<boolean>(() =>
    useOllama ? initialOllamaState.ollamaSubOpen : false
  );
  const [step1Open, setStep1Open] = useState<boolean>(() =>
    useOllama ? initialOllamaState.step1Open : false
  );
  const [step2Open, setStep2Open] = useState<boolean>(() =>
    useOllama ? initialOllamaState.step2Open : false
  );
  const [step3Open, setStep3Open] = useState<boolean>(() =>
    useOllama ? initialOllamaState.step3Open : false
  );

  const accordionStateRef = useRef<StoredOllamaAccordionState>({
    ollamaSubOpen: useOllama ? initialOllamaState.ollamaSubOpen : false,
    step1Open: useOllama ? initialOllamaState.step1Open : false,
    step2Open: useOllama ? initialOllamaState.step2Open : false,
    step3Open: useOllama ? initialOllamaState.step3Open : false,
  });

  const handleToggleOllamaSub = () => {
    if (!useOllama) return;
    setOllamaSubOpen((prev) => {
      const next = !prev;
      const nextState = {
        ...accordionStateRef.current,
        ollamaSubOpen: next,
      };
      accordionStateRef.current = nextState;
      saveStoredOllamaAccordion(accountId, nextState);
      return next;
    });
  };

  const handleToggleStep1 = () => {
    if (!useOllama) return;
    setStep1Open((prev) => {
      const next = !prev;
      const nextState = {
        ...accordionStateRef.current,
        step1Open: next,
      };
      accordionStateRef.current = nextState;
      saveStoredOllamaAccordion(accountId, nextState);
      return next;
    });
  };

  const handleToggleStep2 = () => {
    if (!useOllama) return;
    setStep2Open((prev) => {
      const next = !prev;
      const nextState = {
        ...accordionStateRef.current,
        step2Open: next,
      };
      accordionStateRef.current = nextState;
      saveStoredOllamaAccordion(accountId, nextState);
      return next;
    });
  };

  const handleToggleStep3 = () => {
    if (!useOllama) return;
    setStep3Open((prev) => {
      const next = !prev;
      const nextState = {
        ...accordionStateRef.current,
        step3Open: next,
      };
      accordionStateRef.current = nextState;
      saveStoredOllamaAccordion(accountId, nextState);
      return next;
    });
  };

  const disabled = !accountId || pending;
  const hasSecret = bridgeSecret.trim().length > 0;

  const [prevUseOllama, setPrevUseOllama] = useState(useOllama);
  if (prevUseOllama !== useOllama) {
    setPrevUseOllama(useOllama);
    if (!useOllama) {
      setOllamaSubOpen(false);
      setStep1Open(false);
      setStep2Open(false);
      setStep3Open(false);
    }
  }

  const [prevBridgeSecret, setPrevBridgeSecret] = useState(initialBridgeSecret);
  if (prevBridgeSecret !== initialBridgeSecret) {
    setPrevBridgeSecret(initialBridgeSecret);
    setBridgeSecret(initialBridgeSecret);
  }

  const [prevConnProps, setPrevConnProps] = useState({
    localOllamaUrl,
    initialConnected,
    initialModels,
    initialOllamaConcurrency,
  });
  if (
    prevConnProps.localOllamaUrl !== localOllamaUrl ||
    prevConnProps.initialConnected !== initialConnected ||
    prevConnProps.initialModels !== initialModels ||
    prevConnProps.initialOllamaConcurrency !== initialOllamaConcurrency
  ) {
    setPrevConnProps({
      localOllamaUrl,
      initialConnected,
      initialModels,
      initialOllamaConcurrency,
    });
    setUrl(localOllamaUrl);
    setConnectionStatus(
      deriveConnectionStatus(initialConnected, localOllamaUrl)
    );
    setOllamaConcurrency(initialOllamaConcurrency);
    if (initialConnected && initialModels.length > 0) {
      setModels(initialModels);
    } else if (!initialConnected) {
      setModels([]);
    }
  }

  const [prevAccountId, setPrevAccountId] = useState(accountId);
  if (prevAccountId !== accountId) {
    setPrevAccountId(accountId);
    const restored = loadStoredOllamaAccordion(accountId);
    if (useOllama) {
      setOllamaSubOpen(restored.ollamaSubOpen);
      setStep1Open(restored.step1Open);
      setStep2Open(restored.step2Open);
      setStep3Open(restored.step3Open);
    }
  }

  useEffect(() => {
    const restored = loadStoredOllamaAccordion(accountId);
    accordionStateRef.current = restored;
    saveStoredOllamaAccordion(accountId, restored);
  }, [accountId]);

  const origin =
    serverOrigin ||
    (typeof window !== "undefined"
      ? window.location.origin
      : "https://mailpilot-prod.vercel.app");

  const selectOptions =
    models.length > 0 ? models : selectedModel ? [selectedModel] : [];
  const isConnected = connectionStatus === "connected";
  const displayStatus: ConnectionStatus = verifying
    ? "checking"
    : connectionStatus === "offline"
      ? "error"
      : connectionStatus;

  const emailForCommand = (accountEmail?.trim() ?? "").toLowerCase();
  const secretForCommand = bridgeSecret.trim();
  const parallelQuery =
    ollamaConcurrency > 1 ? `&parallel=${ollamaConcurrency}` : "";
  const macBridgeUrl =
    hasSecret && emailForCommand
      ? `${origin}/api/bridge/mac?email=${encodeURIComponent(emailForCommand)}&secret=${encodeURIComponent(secretForCommand)}${parallelQuery}`
      : null;
  const winBridgeUrl =
    hasSecret && emailForCommand
      ? `${origin}/api/bridge/win?email=${encodeURIComponent(emailForCommand)}&secret=${encodeURIComponent(secretForCommand)}${parallelQuery}`
      : null;
  const macBridgeCommand = macBridgeUrl
    ? `curl -sSL "${macBridgeUrl}" | bash`
    : "# Generate a bridge secret above to unlock your command";
  const winBridgeCommand = winBridgeUrl
    ? `irm "${winBridgeUrl}" | iex`
    : "# Generate a bridge secret above to unlock your command";

  async function handleVerifyConnection(
    overrideUrl?: string
  ): Promise<ConnectionStatus> {
    if (!accountId || verifying) return connectionStatus;

    setVerifying(true);
    try {
      const payload: { url?: string } = {};
      if (
        overrideUrl &&
        !overrideUrl.includes("localhost") &&
        !overrideUrl.includes("127.0.0.1")
      ) {
        payload.url = overrideUrl.trim();
      }

      const res = await fetch("/api/ollama/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as VerifyResponse;

      const status: ConnectionStatus =
        data.status ??
        (data.connected ? "connected" : data.error ? "error" : "waiting");

      if (status === "connected" && Array.isArray(data.models)) {
        setConnectionStatus("connected");
        setModels(data.models);
        if (data.activeUrl) setUrl(data.activeUrl);
        setStatusMessage(
          data.trustedCli
            ? `${data.models.length} model${data.models.length === 1 ? "" : "s"} via bridge CLI (cloud probe skipped)`
            : `${data.models.length} model${data.models.length === 1 ? "" : "s"} available`
        );

        if (
          data.models.length > 0 &&
          !data.models.includes(selectedModel) &&
          accountId
        ) {
          const next = data.models[0]!;
          setSelectedModel(next);
          const active = data.activeUrl ?? overrideUrl ?? url;
          if (active.trim()) {
            await updateOllamaUrl(accountId, active.trim(), next);
          }
        }

        router.refresh();
        return "connected";
      }

      setConnectionStatus(status);
      if (data.cleared) {
        setUrl("");
        setModels([]);
      } else if (status === "offline" || status === "error") {
        setModels([]);
      }
      setStatusMessage(
        data.error ??
          "Tunnel unreachable from the cloud. Keep the bridge terminal open, then try again."
      );

      router.refresh();
      return status;
    } catch {
      setConnectionStatus("offline");
      setModels([]);
      setStatusMessage(
        "Failed to reach tunnel endpoint. Is the bridge still running?"
      );
      return "offline";
    } finally {
      setVerifying(false);
    }
  }

  const [checkingLocalOllama, setCheckingLocalOllama] = useState(false);

  async function handleLaunchOrDownloadOllama() {
    if (checkingLocalOllama) return;
    setCheckingLocalOllama(true);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 600);
      await fetch("http://127.0.0.1:11434/api/version", {
        mode: "no-cors",
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      toast.success("Ollama is running");
      setCheckingLocalOllama(false);
      return;
    } catch {
      // Port 11434 is closed or not reachable, proceed to launch attempt
    }

    toast.info("Checking Ollama…");

    let appOpened = false;
    const handleBlur = () => {
      appOpened = true;
    };
    window.addEventListener("blur", handleBlur, { once: true });

    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let maxTimeout: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (pollInterval) clearInterval(pollInterval);
      if (maxTimeout) clearTimeout(maxTimeout);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener("blur", handleBlur);
      setCheckingLocalOllama(false);
    };

    pollInterval = setInterval(async () => {
      try {
        await fetch("http://127.0.0.1:11434/api/version", { mode: "no-cors" });
        cleanup();
        toast.success("Ollama launched");
      } catch {
        // Still booting
      }
    }, 500);

    fallbackTimer = setTimeout(() => {
      if (!appOpened && document.hasFocus()) {
        cleanup();
        toast.info("Opening Ollama download…");
        window.open("https://ollama.com/download", "_blank", "noreferrer");
      }
    }, 1800);

    maxTimeout = setTimeout(() => {
      cleanup();
    }, 8000);

    try {
      const link = document.createElement("a");
      link.href = "ollama://";
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      cleanup();
      window.open("https://ollama.com/download", "_blank", "noreferrer");
    }
  }

  function persistSecret(next: string, successMessage: string) {
    if (!accountId) return;
    startTransition(async () => {
      const result = await updateBridgeSecret(accountId, next);
      if (!result.ok) {
        toast.error(formatToastError(result.error));
        return;
      }
      setBridgeSecret(result.data?.bridgeSecret ?? "");
      toast.success(successMessage);
      router.refresh();
    });
  }

  function handleGenerateSecret(isRegen: boolean) {
    const next = generateBridgeSecret();
    setBridgeSecret(next);
    persistSecret(
      next,
      isRegen ? "Secret regenerated" : "Secret generated"
    );
  }

  async function copyOsCommand(os: "mac" | "win") {
    const command = os === "mac" ? macBridgeCommand : winBridgeCommand;
    if (!hasSecret || !accountEmail) {
      toast.error("Bridge secret required");
      return;
    }
    try {
      await navigator.clipboard.writeText(command);
      setCopiedOsCommand(os);
      window.setTimeout(() => setCopiedOsCommand(null), 1600);
      toast.success("Command copied");
    } catch {
      toast.error("Could not copy command");
    }
  }

  return (
    <div className="space-y-4">
      <SettingsSectionCard
        className={SETTINGS_CARD_CLASSNAME}
        icon={
          <Bot
            className="size-8 -translate-y-0.5 scale-[1.15] origin-center text-primary shrink-0"
            aria-hidden="true"
          />
        }
        title="Local AI & Ollama Bridge"
        subtitle="Run private inference locally on your machine via secure CLI bridge."
        toggle={
          <WaveToggle
            id="use-local-ollama"
            checked={useOllama}
            disabled={disabled}
            onCheckedChange={(checked) => {
              if (!accountId) return;
              if (checked) {
                const restored = loadStoredOllamaAccordion(accountId);
                accordionStateRef.current = restored;
                setOllamaSubOpen(restored.ollamaSubOpen);
                setStep1Open(restored.step1Open);
                setStep2Open(restored.step2Open);
                setStep3Open(restored.step3Open);
                saveStoredOllamaAccordion(accountId, restored);
              } else {
                setOllamaSubOpen(false);
                setStep1Open(false);
                setStep2Open(false);
                setStep3Open(false);
              }
              startTransition(async () => {
                const result = await updateLlmProvider(
                  accountId,
                  checked ? "LOCAL_OLLAMA" : "OPENROUTER"
                );
                if (!result.ok) {
                  toast.error(formatToastError(result.error));
                  return;
                }
                if (!checked) {
                  toast.success("Routed to Cloud AI");
                } else {
                  toast.success("Local Ollama active");
                }
                router.refresh();
              });
            }}
          />
        }
        curvedDivider
      >
        {!accountId && (
          <p className="text-sm text-muted-foreground">
            Connect an account to configure AI routing.
          </p>
        )}

        <OllamaBridgeCard
          mounted={mounted}
          useOllama={useOllama}
          isConnected={isConnected}
          displayStatus={displayStatus}
          ollamaSubOpen={ollamaSubOpen}
          step1Open={step1Open}
          step2Open={step2Open}
          step3Open={step3Open}
          onToggleOllamaSub={handleToggleOllamaSub}
          onToggleStep1={handleToggleStep1}
          onToggleStep2={handleToggleStep2}
          onToggleStep3={handleToggleStep3}
          checkingLocalOllama={checkingLocalOllama}
          onLaunchOrDownloadOllama={() => void handleLaunchOrDownloadOllama()}
          disabled={disabled}
          pending={pending}
          hasSecret={hasSecret}
          accountEmail={accountEmail}
          macBridgeCommand={macBridgeCommand}
          winBridgeCommand={winBridgeCommand}
          copiedOsCommand={copiedOsCommand}
          onGenerateSecret={handleGenerateSecret}
          onCopyOsCommand={(os) => void copyOsCommand(os)}
          verifying={verifying}
          url={url}
          statusMessage={statusMessage}
          models={models}
          selectOptions={selectOptions}
          selectedModel={selectedModel}
          ollamaConcurrency={ollamaConcurrency}
          onSelectConcurrency={(next) => {
            const prev = ollamaConcurrency;
            setOllamaConcurrency(next);
            if (!accountId) return;
            startTransition(async () => {
              const res = await updateOllamaConcurrency(accountId, next);
              if (!res.success) {
                setOllamaConcurrency(prev);
                toast.error(res.error);
                return;
              }
              toast.success(
                `Ollama concurrency set to ${next}. Restart the bridge to apply OLLAMA_NUM_PARALLEL.`
              );
              router.refresh();
            });
          }}
          onCheckSignal={() => {
            void handleVerifyConnection().then((status) => {
              if (status === "connected") {
                toast.success("Ollama connected");
              } else {
                toast.error("Could not reach Ollama");
              }
            });
          }}
          onRefreshModels={() => {
            void handleVerifyConnection().then((status) => {
              if (status === "connected") {
                toast.success("Models refreshed");
              } else {
                toast.error("Could not refresh models");
              }
            });
          }}
          onSelectModel={(next) => {
            setSelectedModel(next);
            if (!accountId) return;
            startTransition(async () => {
              if (url.trim()) {
                await updateOllamaUrl(accountId, url, next);
              } else {
                await updateOllamaModel(accountId, next);
              }
              router.refresh();
            });
          }}
        />
      </SettingsSectionCard>

      {/* Cloud AI Provider & Credentials Card */}
      <CloudProviderCard
        accountId={accountId}
        allowCloudFallback={allowCloudFallback}
        cloudProvider={cloudProvider}
        cloudModel={cloudModel}
        cloudModelProvider={cloudModelProvider}
        maskedApiKey={maskedApiKey}
      />

      {/* Bot Bypass & Web Scraping Card (Level 1) */}
      <BotBypassCard
        accountId={accountId}
        enableWebScrapingProxies={enableWebScrapingProxies}
        maskedScrapingAntApiKey={maskedScrapingAntApiKey}
        scrapingAntUsage={scrapingAntUsage}
        maskedHasDataApiKey={maskedHasDataApiKey}
        hasDataUsage={hasDataUsage}
        maskedJinaApiKey={maskedJinaApiKey}
      />
    </div>
  );
}
