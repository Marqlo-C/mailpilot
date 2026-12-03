/**
 * Shared helpers for zero-clone Ollama bridge script generation.
 * Scripts download a standalone cloudflared binary — no Node.js / npx required.
 */

import { clampOllamaConcurrency } from "@/lib/ai/ollama-scheduler";

const DEFAULT_HOST = "mailpilot-prod.vercel.app";

export function resolveBridgeApiBase(request: Request): string {
  const hostHeader =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const host = hostHeader?.split(",")[0]?.trim() || DEFAULT_HOST;
  const protoHeader = request.headers.get("x-forwarded-proto");
  const protocol =
    protoHeader?.split(",")[0]?.trim() ||
    (host.includes("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${protocol}://${host}`;
}

/** Escape a value for safe inclusion inside a double-quoted bash string. */
export function escapeBashDoubleQuoted(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\$/g, "\\$")
    .replace(/`/g, "\\`");
}

/** Escape a value for safe inclusion inside a PowerShell double-quoted string. */
export function escapePowerShellDoubleQuoted(value: string): string {
  return value
    .replace(/`/g, "``")
    .replace(/\$/g, "`$")
    .replace(/"/g, '`"')
    .replace(/\r/g, "")
    .replace(/\n/g, "`n");
}

export function buildMacBridgeScript(opts: {
  email: string;
  secret: string;
  apiBase: string;
  ollamaConcurrency?: number;
}): string {
  const email = escapeBashDoubleQuoted(opts.email);
  const secret = escapeBashDoubleQuoted(opts.secret);
  const apiBase = escapeBashDoubleQuoted(opts.apiBase);
  const parallel = clampOllamaConcurrency(opts.ollamaConcurrency);

  return `#!/usr/bin/env bash
set -euo pipefail

EMAIL="${email}"
SECRET="${secret}"
API_BASE="${apiBase}"
OLLAMA_PARALLEL="${parallel}"
CONFIG_FILE="$HOME/.mailpilot-bridge.json"

if [ -z "$EMAIL" ] || [ -z "$SECRET" ]; then
  echo "Error: Missing email or secret in bridge command."
  exit 1
fi

normalize_dev_base() {
  local raw="$1"
  raw=$(printf '%s' "$raw" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//;s#/*$##')
  if [ -z "$raw" ]; then
    echo "http://localhost:3000"
    return
  fi
  case "$raw" in
    http://*|https://*) echo "$raw" ;;
    *) echo "http://$raw" ;;
  esac
}

detect_lan_ip() {
  local ip=""
  if command -v ipconfig >/dev/null 2>&1; then
    ip=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
  fi
  if [ -z "$ip" ] && command -v hostname >/dev/null 2>&1; then
    ip=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
  fi
  echo "$ip"
}

MODE="website"
TARGET_BASE="$API_BASE"

if [ -r /dev/tty ]; then
  SAVED_MODE=""
  SAVED_BASE=""
  if [ -f "$CONFIG_FILE" ] && command -v python3 >/dev/null 2>&1; then
    SAVED_MODE=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("mode",""))' "$CONFIG_FILE" 2>/dev/null || true)
    SAVED_BASE=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("apiBase",""))' "$CONFIG_FILE" 2>/dev/null || true)
  fi

  USE_SAVED="n"
  if [ -n "$SAVED_MODE" ] && [ -n "$SAVED_BASE" ]; then
    DESC="Internet (Mail Pilot website / remote dev)"
    if [ "$SAVED_MODE" = "local-same" ]; then
      DESC="Local app on this computer ($SAVED_BASE)"
    elif [ "$SAVED_MODE" = "local-wifi" ]; then
      DESC="Local app on Wi-Fi ($SAVED_BASE)"
    fi
    printf "\\nUse saved setup — %s? [Y/n]: " "$DESC" > /dev/tty
    read -r USE_ANS < /dev/tty || USE_ANS=""
    case "$USE_ANS" in
      ""|y|Y|yes|YES)
        MODE="$SAVED_MODE"
        TARGET_BASE="$SAVED_BASE"
        USE_SAVED="y"
        ;;
    esac
  fi

  if [ "$USE_SAVED" != "y" ]; then
    {
      echo ""
      echo "How are you running Mail Pilot?"
      echo "  1) Over the internet — Mail Pilot website or remote dev  (default)"
      echo "  2) Locally on this computer or Wi-Fi (developer)"
      printf "Choose [1/2]: "
    } > /dev/tty
    read -r Q1 < /dev/tty || Q1=""

    if [ "$Q1" = "2" ]; then
      {
        echo ""
        echo "Where is your local Mail Pilot server running?"
        echo "  1) On this computer (http://localhost:3000)  (default)"
        echo "  2) On another computer on my Wi-Fi"
        printf "Choose [1/2]: "
      } > /dev/tty
      read -r Q2 < /dev/tty || Q2=""

      if [ "$Q2" = "2" ]; then
        {
          echo ""
          echo "Enter your dev server's Network address:"
          echo '  (Copy the "Network:" URL shown when you run \`npm run dev\`, e.g. http://192.168.1.50:3000,'
          echo "   or use your Mac's .local name like my-mac.local:3000)"
          printf "> "
        } > /dev/tty
        read -r DEV_HOST < /dev/tty || DEV_HOST=""
        MODE="local-wifi"
        TARGET_BASE=$(normalize_dev_base "$DEV_HOST")
      else
        MODE="local-same"
        TARGET_BASE="http://localhost:3000"
      fi
    else
      MODE="website"
      TARGET_BASE="$API_BASE"
    fi

    if command -v python3 >/dev/null 2>&1; then
      python3 -c 'import json,sys; json.dump({"mode":sys.argv[1],"apiBase":sys.argv[2]}, open(sys.argv[3],"w"), indent=2)' "$MODE" "$TARGET_BASE" "$CONFIG_FILE" 2>/dev/null || true
    fi
  fi
fi

API_BASE="$TARGET_BASE"

echo "Checking local Ollama on port 11434..."
if ! curl -s --max-time 3 "http://127.0.0.1:11434/api/tags" > /dev/null; then
  echo "Ollama is not running at http://127.0.0.1:11434."
  echo "  Please open the Ollama desktop app first."
  exit 1
fi
echo "Local Ollama is running."

# Emit a JSON array of model names from localhost /api/tags (no cloud dependency).
collect_models_json() {
  local tags
  tags=\$(curl -sS --max-time 3 "http://127.0.0.1:11434/api/tags" 2>/dev/null || true)
  if [ -z "\$tags" ]; then
    echo "[]"
    return
  fi
  printf '%s' "\$tags" | python3 -c 'import json,sys
try:
  d=json.load(sys.stdin)
  print(json.dumps([m.get("name") or m.get("model") or "" for m in d.get("models",[]) if (m.get("name") or m.get("model"))]))
except Exception:
  print("[]")' 2>/dev/null || echo "[]"
}

build_bridge_payload() {
  local url="\$1"
  local models_json="\$2"
  EMAIL="\$EMAIL" TUNNEL_URL="\$url" SECRET="\$SECRET" MODELS_JSON="\$models_json" OLLAMA_PARALLEL="\$OLLAMA_PARALLEL" python3 - <<'PY'
import json, os
print(json.dumps({
  "email": os.environ["EMAIL"],
  "ollamaUrl": os.environ["TUNNEL_URL"],
  "bridgeSecret": os.environ["SECRET"],
  "models": json.loads(os.environ.get("MODELS_JSON") or "[]"),
  "ollamaConcurrency": int(os.environ.get("OLLAMA_PARALLEL") or "1"),
}))
PY
}

TUNNEL_PID=""
TUNNEL_LOG=""

cleanup() {
  echo ""
  echo "Disconnecting bridge from MailPilot..."
  curl -s -X POST "$API_BASE/api/settings/ollama-bridge" \\
    -H "Content-Type: application/json" \\
    -d "{\\"email\\":\\"$EMAIL\\",\\"action\\":\\"disconnect\\",\\"bridgeSecret\\":\\"$SECRET\\"}" > /dev/null 2>&1 || true
  if [ -n "$TUNNEL_PID" ]; then
    kill "$TUNNEL_PID" 2>/dev/null || true
    wait "$TUNNEL_PID" 2>/dev/null || true
  fi
  if [ -n "$TUNNEL_LOG" ]; then
    rm -f "$TUNNEL_LOG"
  fi
  echo "Bridge closed cleanly. Goodbye!"
}
trap cleanup EXIT INT TERM

if [ "$MODE" = "local-same" ] || [ "$MODE" = "local-wifi" ]; then
  if [ "$MODE" = "local-same" ]; then
    BRIDGE_URL="http://127.0.0.1:11434"
  else
    LAN_IP=$(detect_lan_ip)
    if [ -z "$LAN_IP" ]; then
      echo "Could not detect a local Wi-Fi IP address."
      exit 1
    fi
    BRIDGE_URL="http://$LAN_IP:11434"
  fi

  MODELS_JSON=$(collect_models_json)
  PAYLOAD=$(build_bridge_payload "$BRIDGE_URL" "$MODELS_JSON")
  RESP=$(curl -s -X POST "$API_BASE/api/settings/ollama-bridge" \\
    -H "Content-Type: application/json" \\
    -d "$PAYLOAD")

  if echo "$RESP" | grep -q '"success":true'; then
    echo ""
    echo "=========================================================="
    echo "MAILPILOT LOCAL OLLAMA BRIDGE ACTIVE (No Internet)"
    echo "  Connected account: $EMAIL"
    echo "  Local URL: $BRIDGE_URL"
    echo "  Linked to: $API_BASE"
    echo "=========================================================="
    echo "Keep this terminal window open. Press Ctrl+C to disconnect."
    echo ""
    while true; do
      sleep 5
    done
  else
    echo "Error from MailPilot: $RESP"
    exit 1
  fi
fi

# Resolve cloudflared: system PATH → /tmp cache → download
if command -v cloudflared >/dev/null 2>&1; then
  CF_PATH="$(command -v cloudflared)"
  echo "Found system cloudflared at $CF_PATH"
elif [ -x "/tmp/cloudflared" ]; then
  CF_PATH="/tmp/cloudflared"
  echo "Using cached /tmp/cloudflared"
else
  echo "Downloading standalone tunnel client..."
  OS=$(uname -s | tr '[:upper:]' '[:lower:]')
  ARCH=$(uname -m)
  CF_PATH="/tmp/cloudflared"

  if [ "$OS" = "darwin" ]; then
    TAR_URL="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-amd64.tgz"
    if [ "$ARCH" = "arm64" ]; then
      ARM_URL="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-arm64.tgz"
      if curl -sLI -f "$ARM_URL" > /dev/null 2>&1; then
        TAR_URL="$ARM_URL"
      fi
    fi
    if ! curl -fsSL "$TAR_URL" | tar -xz -C /tmp; then
      echo "Failed to download and extract cloudflared."
      exit 1
    fi
    if [ ! -f "$CF_PATH" ]; then
      EXTRACTED=$(find /tmp -maxdepth 1 -type f -name 'cloudflared*' | head -n 1 || true)
      if [ -n "$EXTRACTED" ] && [ "$EXTRACTED" != "$CF_PATH" ]; then
        mv "$EXTRACTED" "$CF_PATH"
      fi
    fi
    chmod +x "$CF_PATH"
    xattr -d com.apple.quarantine "$CF_PATH" 2>/dev/null || true
  else
    case "$ARCH" in
      aarch64|arm64) CF_BIN="cloudflared-linux-arm64" ;;
      x86_64)        CF_BIN="cloudflared-linux-amd64" ;;
      *)
        echo "Unsupported Linux architecture: $ARCH"
        exit 1
        ;;
    esac
    if ! curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/$CF_BIN" -o "$CF_PATH"; then
      echo "Failed to download cloudflared."
      exit 1
    fi
    chmod +x "$CF_PATH"
  fi

  if [ ! -x "$CF_PATH" ]; then
    echo "cloudflared binary missing after download."
    exit 1
  fi
fi

start_and_register_tunnel() {
  if [ -n "$TUNNEL_PID" ]; then
    kill "$TUNNEL_PID" 2>/dev/null || true
    wait "$TUNNEL_PID" 2>/dev/null || true
    TUNNEL_PID=""
  fi
  if [ -n "$TUNNEL_LOG" ]; then
    rm -f "$TUNNEL_LOG"
  fi

  echo "Launching Cloudflare Quick Tunnel..."
  TUNNEL_LOG=$(mktemp)
  "$CF_PATH" tunnel --url http://127.0.0.1:11434 --http-host-header localhost:11434 > "$TUNNEL_LOG" 2>&1 &
  TUNNEL_PID=$!

  TUNNEL_URL=""
  for _ in $(seq 1 50); do
    TUNNEL_URL=$(grep -oE 'https://[a-zA-Z0-9-]+\\.trycloudflare\\.com' "$TUNNEL_LOG" | head -n 1 || true)
    if [ -n "$TUNNEL_URL" ]; then break; fi
    sleep 0.5
  done

  if [ -z "$TUNNEL_URL" ]; then
    echo "Failed to establish Cloudflare tunnel within 25s."
    cat "$TUNNEL_LOG" 2>/dev/null || true
    return 1
  fi

  MODELS_JSON=$(collect_models_json)
  PAYLOAD=$(build_bridge_payload "$TUNNEL_URL" "$MODELS_JSON")
  RESP=$(curl -s -X POST "$API_BASE/api/settings/ollama-bridge" \\
    -H "Content-Type: application/json" \\
    -d "$PAYLOAD")

  if echo "$RESP" | grep -q '"success":true'; then
    echo ""
    echo "=========================================================="
    echo "MAILPILOT LOCAL OLLAMA BRIDGE ACTIVE"
    echo "  Connected account: $EMAIL"
    echo "  Tunnel URL: $TUNNEL_URL"
    echo "  Auto-reconnect enabled if this computer sleeps."
    echo "=========================================================="
    echo "Keep this terminal window open. Press Ctrl+C to disconnect."
    echo ""
    return 0
  else
    echo "Error from MailPilot: $RESP"
    return 1
  fi
}

if ! start_and_register_tunnel; then
  exit 1
fi

LAST_TICK=$(date +%s)
while true; do
  sleep 5
  NOW=$(date +%s)
  ELAPSED=$((NOW - LAST_TICK))
  LAST_TICK=$NOW
  if [ "$ELAPSED" -gt 15 ] || ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
    echo ""
    echo "[Wake/Health] Connection interrupted — reconnecting tunnel..."
    start_and_register_tunnel || sleep 5
    LAST_TICK=$(date +%s)
  fi
done
`;
}

export function buildWinBridgeScript(opts: {
  email: string;
  secret: string;
  apiBase: string;
  ollamaConcurrency?: number;
}): string {
  const email = escapePowerShellDoubleQuoted(opts.email);
  const secret = escapePowerShellDoubleQuoted(opts.secret);
  const apiBase = escapePowerShellDoubleQuoted(opts.apiBase);
  const parallel = clampOllamaConcurrency(opts.ollamaConcurrency);

  return `$email = "${email}"
$secret = "${secret}"
$apiUrl = "${apiBase}/api/settings/ollama-bridge"
$ollamaParallel = "${parallel}"
$configPath = Join-Path $HOME ".mailpilot-bridge.json"

if (-not $email -or -not $secret) {
    Write-Host "Error: Missing email or secret in bridge command." -ForegroundColor Red
    return
}

function Normalize-DevApiUrl([string]$raw) {
    $trimmed = $raw.Trim().TrimEnd('/')
    if (-not $trimmed) { return "http://localhost:3000/api/settings/ollama-bridge" }
    if ($trimmed -notmatch '^https?://') { $trimmed = "http://$trimmed" }
    if ($trimmed.EndsWith("/api/settings/ollama-bridge")) { return $trimmed }
    return "$trimmed/api/settings/ollama-bridge"
}

function Get-LanIpv4 {
    try {
        $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object {
                $_.IPAddress -ne '127.0.0.1' -and
                -not $_.IPAddress.StartsWith('169.254.') -and
                $_.PrefixOrigin -ne 'WellKnown'
            } | Select-Object -ExpandProperty IPAddress
        $preferred = $ips | Where-Object { $_.StartsWith('192.168.') } | Select-Object -First 1
        if ($preferred) { return $preferred }
        $ten = $ips | Where-Object { $_.StartsWith('10.') } | Select-Object -First 1
        if ($ten) { return $ten }
        return ($ips | Select-Object -First 1)
    } catch {
        return $null
    }
}

$mode = "website"
$targetApiUrl = $apiUrl
$useSaved = $false

if (Test-Path $configPath) {
    try {
        $saved = Get-Content $configPath -Raw | ConvertFrom-Json
        if ($saved.mode -and $saved.apiUrl) {
            $desc = switch ($saved.mode) {
                "local-same" { "Local app on this computer ($($saved.apiUrl -replace '/api/settings/ollama-bridge$',''))" }
                "local-wifi" { "Local app on Wi-Fi ($($saved.apiUrl -replace '/api/settings/ollama-bridge$',''))" }
                default      { "Internet (Mail Pilot website / remote dev)" }
            }
            $ans = Read-Host "Use saved setup — $($desc)? [Y/n]"
            if ([string]::IsNullOrWhiteSpace($ans) -or $ans -match '^(y|yes)$') {
                $mode = $saved.mode
                $targetApiUrl = $saved.apiUrl
                $useSaved = $true
            }
        }
    } catch {}
}

if (-not $useSaved) {
    Write-Host ""
    Write-Host "How are you running Mail Pilot?" -ForegroundColor Cyan
    Write-Host "  1) Over the internet — Mail Pilot website or remote dev  (default)"
    Write-Host "  2) Locally on this computer or Wi-Fi (developer)"
    $q1 = (Read-Host "Choose [1/2]").Trim()

    if ($q1 -eq "2") {
        Write-Host ""
        Write-Host "Where is your local Mail Pilot server running?" -ForegroundColor Cyan
        Write-Host "  1) On this computer (http://localhost:3000)  (default)"
        Write-Host "  2) On another computer on my Wi-Fi"
        $q2 = (Read-Host "Choose [1/2]").Trim()

        if ($q2 -eq "2") {
            Write-Host ""
            Write-Host "Enter your dev server's Network address:" -ForegroundColor Cyan
            Write-Host '  (Copy the "Network:" URL shown when you run \`npm run dev\`, e.g. http://192.168.1.50:3000,' -ForegroundColor DarkGray
            Write-Host "   or use your Mac's .local name like my-mac.local:3000)" -ForegroundColor DarkGray
            $devHost = Read-Host ">"
            $mode = "local-wifi"
            $targetApiUrl = Normalize-DevApiUrl $devHost
        } else {
            $mode = "local-same"
            $targetApiUrl = "http://localhost:3000/api/settings/ollama-bridge"
        }
    } else {
        $mode = "website"
        $targetApiUrl = $apiUrl
    }
}

$apiUrl = $targetApiUrl

function Save-BridgeConfig {
    try {
        @{ mode = $mode; apiUrl = $targetApiUrl } | ConvertTo-Json | Set-Content $configPath -Encoding UTF8
    } catch {}
}

Write-Host "Checking local Ollama on port 11434..." -ForegroundColor Cyan
try {
    $tags = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -ErrorAction Stop
    $modelNames = @($tags.models | ForEach-Object { $_.name } | Where-Object { $_ })
    Write-Host "Local Ollama is running. Models: $($modelNames -join ', ')" -ForegroundColor Green
} catch {
    Write-Host "Cannot connect to local Ollama at http://127.0.0.1:11434" -ForegroundColor Red
    Write-Host "Please ensure the Ollama desktop app is open and running." -ForegroundColor Yellow
    return
}

if ($mode -eq "local-same" -or $mode -eq "local-wifi") {
    $lanRuleName = "MailPilot Ollama LAN Bridge (Temporary)"
    $openedFirewall = $false
    $startedLanOllama = $false
    $ollamaProc = $null

    if ($mode -eq "local-same") {
        $activeUrl = "http://127.0.0.1:11434"
    } else {
        $lanIp = Get-LanIpv4
        if (-not $lanIp) {
            Write-Host "Could not detect a local Wi-Fi IPv4 address." -ForegroundColor Red
            return
        }
        $activeUrl = "http://$($lanIp):11434"

        Write-Host "Temporarily binding Ollama to Wi-Fi (0.0.0.0:11434) for this session..." -ForegroundColor Cyan
        Get-Process -Name "ollama*", "ollama app*" -ErrorAction SilentlyContinue | Stop-Process -Force
        Start-Sleep -Seconds 1
        $env:OLLAMA_HOST = "0.0.0.0:11434"
        $env:OLLAMA_NUM_PARALLEL = $ollamaParallel
        # Disable Flash Attention unconditionally to avoid KV-cache corruption on long prompts (even at parallel=1)
        $env:OLLAMA_FLASH_ATTENTION = "0"
        $ollamaProc = Start-Process -FilePath "ollama" -ArgumentList "serve" -NoNewWindow -PassThru
        $startedLanOllama = $true
        Start-Sleep -Seconds 2

        $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        if ($isAdmin) {
            Remove-NetFirewallRule -DisplayName $lanRuleName -ErrorAction SilentlyContinue
            New-NetFirewallRule -DisplayName $lanRuleName -Direction Inbound -LocalPort 11434 -Protocol TCP -Action Allow -Profile Private | Out-Null
            $openedFirewall = $true
        } else {
            Write-Host "Note: If your dev server can't reach port 11434 over Wi-Fi, re-run PowerShell as Administrator so this script can open a temporary firewall rule." -ForegroundColor Yellow
        }
    }

    try {
        Write-Host "Connecting to $apiUrl ..." -ForegroundColor Cyan
        $body = @{ email = $email; ollamaUrl = $activeUrl; bridgeSecret = $secret; models = $modelNames; ollamaConcurrency = [int]$ollamaParallel } | ConvertTo-Json
        Invoke-RestMethod -Uri $apiUrl -Method Post -Body $body -ContentType "application/json" -ErrorAction Stop | Out-Null
        Save-BridgeConfig
        Write-Host ""
        Write-Host "=======================================================" -ForegroundColor Cyan
        Write-Host " OLLAMA BRIDGE ONLINE (Local / Wi-Fi — No Internet)" -ForegroundColor Green
        Write-Host " Local URL: $activeUrl" -ForegroundColor Cyan
        Write-Host " Linked to: $($apiUrl -replace '/api/settings/ollama-bridge$','')" -ForegroundColor Cyan
        Write-Host "=======================================================" -ForegroundColor Cyan
        Write-Host "Keep this PowerShell window open. Press Ctrl+C to disconnect." -ForegroundColor Yellow

        $lastTick = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        while ($true) {
            Start-Sleep -Seconds 5
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
            if (($now - $lastTick) -gt 15 -and $mode -eq "local-wifi") {
                $freshIp = Get-LanIpv4
                if ($freshIp) {
                    $nextUrl = "http://$($freshIp):11434"
                    if ($nextUrl -ne $activeUrl) {
                        Write-Host "[Wake] Wi-Fi IP changed — updating dev server to $nextUrl..." -ForegroundColor Yellow
                        try {
                            $body = @{ email = $email; ollamaUrl = $nextUrl; bridgeSecret = $secret; models = $modelNames; ollamaConcurrency = [int]$ollamaParallel } | ConvertTo-Json
                            Invoke-RestMethod -Uri $apiUrl -Method Post -Body $body -ContentType "application/json" -ErrorAction Stop | Out-Null
                            $activeUrl = $nextUrl
                        } catch {}
                    }
                }
            }
            $lastTick = $now
        }
    } catch {
        $serverMsg = $null
        try {
            $resp = $_.Exception.Response
            if ($resp) {
                $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
                $serverMsg = $reader.ReadToEnd()
            }
        } catch {}
        Write-Host ""
        Write-Host "Failed to connect to MailPilot at $apiUrl" -ForegroundColor Red
        Write-Host "Details: $($_.Exception.Message)" -ForegroundColor Yellow
        if ($serverMsg) {
            Write-Host "Server said: $serverMsg" -ForegroundColor Yellow
        }
        if ($mode -eq "local-wifi") {
            Write-Host "Check that 'npm run dev' is up to date (git pull) and running on your other computer." -ForegroundColor DarkGray
        }
    } finally {
        Write-Host "Disconnecting and reverting to localhost-only..." -ForegroundColor Yellow
        try {
            $body = @{ email = $email; action = "disconnect"; bridgeSecret = $secret } | ConvertTo-Json
            Invoke-RestMethod -Uri $apiUrl -Method Post -Body $body -ContentType "application/json" -TimeoutSec 3 | Out-Null
        } catch {}
        if ($startedLanOllama) {
            if ($ollamaProc -and -not $ollamaProc.HasExited) { $ollamaProc.Kill() }
            Get-Process -Name "ollama*" -ErrorAction SilentlyContinue | Stop-Process -Force
            Remove-Item Env:OLLAMA_HOST -ErrorAction SilentlyContinue
            Remove-Item Env:OLLAMA_NUM_PARALLEL -ErrorAction SilentlyContinue
            Remove-Item Env:OLLAMA_FLASH_ATTENTION -ErrorAction SilentlyContinue
            try {
                Start-Process -FilePath "ollama" -ArgumentList "serve" -WindowStyle Hidden | Out-Null
            } catch {}
        }
        if ($openedFirewall) {
            Remove-NetFirewallRule -DisplayName $lanRuleName -ErrorAction SilentlyContinue
        }
        Write-Host "Disconnected cleanly. Goodbye!" -ForegroundColor Green
    }
    return
}

$cfPath = "$env:TEMP\\cloudflared.exe"
if (-not (Test-Path $cfPath)) {
    Write-Host "Downloading standalone tunnel client..." -ForegroundColor Cyan
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    try {
        Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cfPath -UseBasicParsing
    } catch {
        Write-Host "Failed to download cloudflared. Please check your internet connection." -ForegroundColor Red
        return
    }
}

$proc = $null
$tempLog = $null

function Start-And-Register-Tunnel {
    if ($script:proc -and -not $script:proc.HasExited) { $script:proc.Kill() }
    if ($script:tempLog) { Remove-Item $script:tempLog -Force -ErrorAction SilentlyContinue }

    Write-Host "Launching Cloudflare Quick Tunnel..." -ForegroundColor Cyan
    $tempLog = [System.IO.Path]::GetTempFileName()
    $script:tempLog = $tempLog
    $script:proc = Start-Process -FilePath $cfPath -ArgumentList "tunnel --url http://127.0.0.1:11434 --http-host-header localhost:11434" -RedirectStandardError $tempLog -NoNewWindow -PassThru

    $tunnelUrl = $null
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if (Test-Path $script:tempLog) {
            $content = Get-Content $script:tempLog -Raw -ErrorAction SilentlyContinue
            if ($content -match '(https://[a-zA-Z0-9-]+\\.trycloudflare\\.com)') {
                $tunnelUrl = $Matches[1]
                break
            }
        }
    }

    if (-not $tunnelUrl) {
        Write-Host "Failed to establish Cloudflare tunnel." -ForegroundColor Red
        if (Test-Path $script:tempLog) {
            Get-Content $script:tempLog -ErrorAction SilentlyContinue | Write-Host
        }
        if ($script:proc -and -not $script:proc.HasExited) { $script:proc.Kill() }
        return $false
    }

    Write-Host ""
    Write-Host "=======================================================" -ForegroundColor Cyan
    Write-Host " OLLAMA BRIDGE ONLINE" -ForegroundColor Green
    Write-Host " Tunnel URL: $tunnelUrl" -ForegroundColor Cyan
    Write-Host " Auto-reconnect enabled if this computer sleeps." -ForegroundColor DarkGray
    Write-Host "=======================================================" -ForegroundColor Cyan
    Write-Host ""

    try {
        $body = @{ email = $email; ollamaUrl = $tunnelUrl; bridgeSecret = $secret; models = $modelNames; ollamaConcurrency = [int]$ollamaParallel } | ConvertTo-Json
        Invoke-RestMethod -Uri $apiUrl -Method Post -Body $body -ContentType "application/json" -ErrorAction Stop | Out-Null
        Save-BridgeConfig
        Write-Host "Successfully linked! Your local GPU is handling requests." -ForegroundColor Green
        Write-Host "Keep this PowerShell window open. Press Ctrl+C to disconnect." -ForegroundColor Yellow
        return $true
    } catch {
        Write-Host "Failed to register tunnel URL with MailPilot: $_" -ForegroundColor Red
        if ($script:proc -and -not $script:proc.HasExited) { $script:proc.Kill() }
        return $false
    }
}

if (-not (Start-And-Register-Tunnel)) {
    return
}

try {
    $lastTick = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    while ($true) {
        Start-Sleep -Seconds 3
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        $wokeFromSleep = ($now - $lastTick) -gt 15
        $lastTick = $now
        if ($wokeFromSleep -or -not $proc -or $proc.HasExited) {
            Write-Host ""
            Write-Host "[Wake/Health] Connection interrupted — reconnecting tunnel..." -ForegroundColor Yellow
            Start-And-Register-Tunnel | Out-Null
            $lastTick = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        }
    }
} finally {
    Write-Host "Shutting down tunnel..." -ForegroundColor Yellow
    try {
        $body = @{ email = $email; action = "disconnect"; bridgeSecret = $secret } | ConvertTo-Json
        Invoke-RestMethod -Uri $apiUrl -Method Post -Body $body -ContentType "application/json" -TimeoutSec 3 | Out-Null
    } catch {}
    if ($proc -and -not $proc.HasExited) { $proc.Kill() }
    if ($tempLog) { Remove-Item $tempLog -Force -ErrorAction SilentlyContinue }
    Write-Host "Disconnected cleanly. Goodbye!" -ForegroundColor Green
}
`;
}
