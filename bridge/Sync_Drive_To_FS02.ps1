<#
.SYNOPSIS
    Sincroniza archivos pendientes desde el Portal de Proveedores EMG (Google Drive / API)
    hacia el servidor local \\ggemg-fs02\evidencias emg\Portal_Proveedores\ y opcionalmente
    hacia una carpeta local de OneDrive (Evidencias EMG).

.DESCRIPTION
    Script compatible con Windows PowerShell 5.1, invocable manualmente, por Tarea Programada
    o directamente desde Microsoft Access (modEMG_PortalBridge.bas -> PORTAL_EjecutarSyncFS02).

    Flujo:
      1. GET  /api/v1/integration/files/pending-fs02
      2. GET  /api/v1/integration/files/{id}/download
      3. Guarda en {DestRoot}\{entityType}\{supplierId}\{YYYY-MM}\{fileName}
      4. (Opcional) Copia en {OneDriveRoot}\{entityType}\{supplierId}\{YYYY-MM}\{fileName}
      5. POST /api/v1/integration/files/{id}/mark-fs02

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File ".\Sync_Drive_To_FS02.ps1" `
        -BaseUrl "https://portal-proveedores-emg.cloud.run" `
        -ApiKey "MI_API_KEY" `
        -HmacSecret "MI_HMAC_SECRET"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$BaseUrl = $env:EMG_PORTAL_BASE_URL,

    [Parameter(Mandatory = $false)]
    [string]$ApiKey = $env:EMG_PORTAL_API_KEY,

    [Parameter(Mandatory = $false)]
    [string]$HmacSecret = $env:EMG_PORTAL_HMAC_SECRET,

    [Parameter(Mandatory = $false)]
    [string]$DestRoot = "\\ggemg-fs02\evidencias emg\Portal_Proveedores",

    [Parameter(Mandatory = $false)]
    [string]$OneDriveRoot = "",

    [Parameter(Mandatory = $false)]
    [string]$LogPath = "",

    [Parameter(Mandatory = $false)]
    [int]$Limit = 100,

    [Parameter(Mandatory = $false)]
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Windows PowerShell 5.1: forzar TLS 1.2
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if ([string]::IsNullOrWhiteSpace($BaseUrl)) {
    throw "Debe especificar -BaseUrl o definir la variable de entorno EMG_PORTAL_BASE_URL."
}
if ([string]::IsNullOrWhiteSpace($ApiKey)) {
    throw "Debe especificar -ApiKey o definir la variable de entorno EMG_PORTAL_API_KEY."
}

$BaseUrl = $BaseUrl.TrimEnd('/')

if ([string]::IsNullOrWhiteSpace($LogPath)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $LogPath = Join-Path $scriptDir "logs\Sync_Drive_To_FS02.log"
}

$logDir = Split-Path -Parent $LogPath
if (-not (Test-Path -LiteralPath $logDir)) {
    New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}

function Write-SyncLog {
    param(
        [string]$Message,
        [ValidateSet("INFO", "WARN", "ERROR")]
        [string]$Level = "INFO"
    )
    $stamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "$stamp [$Level] $Message"
    Write-Output $line
    Add-Content -LiteralPath $LogPath -Value $line -Encoding UTF8
}

function Get-HmacSha256Hex {
    param(
        [string]$Secret,
        [string]$Payload
    )
    if ([string]::IsNullOrEmpty($Secret)) {
        return ""
    }
    $utf8 = [System.Text.Encoding]::UTF8
    $keyBytes = $utf8.GetBytes($Secret)
    $payloadBytes = $utf8.GetBytes($Payload)
    $hmac = New-Object System.Security.Cryptography.HMACSHA256
    $hmac.Key = $keyBytes
    try {
        $hashBytes = $hmac.ComputeHash($payloadBytes)
        return ([System.BitConverter]::ToString($hashBytes)).Replace("-", "").ToLowerInvariant()
    }
    finally {
        $hmac.Dispose()
    }
}

function New-PortalHeaders {
    param(
        [string]$BodyText = ""
    )
    $headers = @{
        "X-EMG-API-Key" = $ApiKey
    }
    if (-not [string]::IsNullOrEmpty($HmacSecret)) {
        $sigPayload = if ([string]::IsNullOrEmpty($BodyText)) { "{}" } else { $BodyText }
        $headers["X-EMG-Signature"] = Get-HmacSha256Hex -Secret $HmacSecret -Payload $sigPayload
        $headers["X-EMG-Timestamp"] = [Math]::Floor(([DateTimeOffset]::UtcNow).ToUnixTimeSeconds()).ToString()
    }
    return $headers
}

function Get-SafePathSegment {
    param([string]$Value, [string]$Fallback = "GENERAL")
    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $Fallback
    }
    $invalid = [System.IO.Path]::GetInvalidFileNameChars()
    $clean = $Value
    foreach ($ch in $invalid) {
        $clean = $clean.Replace([string]$ch, "_")
    }
    return $clean.Trim()
}

function Get-ObjectPropertyValue {
    param(
        [object]$Object,
        [string[]]$Names,
        [string]$Default = ""
    )
    if ($null -eq $Object) { return $Default }
    foreach ($name in $Names) {
        $prop = $Object.PSObject.Properties[$name]
        if ($null -ne $prop -and -not [string]::IsNullOrWhiteSpace([string]$prop.Value)) {
            return [string]$prop.Value
        }
    }
    return $Default
}

Write-SyncLog "Iniciando sincronizacion Portal -> FS02 (BaseUrl=$BaseUrl, DestRoot=$DestRoot, DryRun=$DryRun)"

$pendingUrl = "$BaseUrl/api/v1/integration/files/pending-fs02?limit=$Limit"
$pendingHeaders = New-PortalHeaders -BodyText ""

try {
    $pendingResponse = Invoke-RestMethod -Uri $pendingUrl -Method Get -Headers $pendingHeaders -TimeoutSec 60
}
catch {
    Write-SyncLog "Error consultando pendientes ($pendingUrl): $($_.Exception.Message)" "ERROR"
    throw
}

$files = @()
if ($null -ne $pendingResponse) {
    if ($pendingResponse -is [System.Array]) {
        $files = $pendingResponse
    }
    elseif ($null -ne $pendingResponse.PSObject.Properties["files"]) {
        $files = @($pendingResponse.files)
    }
    elseif ($null -ne $pendingResponse.PSObject.Properties["items"]) {
        $files = @($pendingResponse.items)
    }
    elseif ($null -ne $pendingResponse.PSObject.Properties["data"]) {
        $files = @($pendingResponse.data)
    }
}

if ($files.Count -eq 0) {
    Write-SyncLog "No hay archivos pendientes por sincronizar hacia FS02."
    exit 0
}

Write-SyncLog "Archivos pendientes encontrados: $($files.Count)"

$okCount = 0
$errCount = 0

foreach ($item in $files) {
    $fileId = Get-ObjectPropertyValue -Object $item -Names @("id", "fileId")
    if ([string]::IsNullOrWhiteSpace($fileId)) {
        Write-SyncLog "Registro sin id valido; se omite." "WARN"
        $errCount++
        continue
    }

    $entityType = Get-SafePathSegment (Get-ObjectPropertyValue -Object $item -Names @("entityType", "entityFolder", "category") -Default "Otros")
    $supplierId = Get-SafePathSegment (Get-ObjectPropertyValue -Object $item -Names @("supplierId", "id_proveedor") -Default "SIN_PROVEEDOR")
    $rawDate    = Get-ObjectPropertyValue -Object $item -Names @("createdAt", "uploadedAt", "yearMonth") -Default ""
    $yearMonth  = (Get-Date).ToString("yyyy-MM")
    if ($rawDate -match '^(\d{4}-\d{2})') {
        $yearMonth = $Matches[1]
    }
    $fileName   = Get-SafePathSegment (Get-ObjectPropertyValue -Object $item -Names @("fileName", "originalName", "name") -Default "$fileId.bin")

    $relativeDir = Join-Path (Join-Path $entityType $supplierId) $yearMonth
    $targetDir   = Join-Path $DestRoot $relativeDir
    $targetFile  = Join-Path $targetDir $fileName

    if ($DryRun) {
        Write-SyncLog "[DRY-RUN] Descargaria fileId=$fileId -> $targetFile"
        $okCount++
        continue
    }

    try {
        if (-not (Test-Path -LiteralPath $targetDir)) {
            New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
        }

        $downloadUrl = "$BaseUrl/api/v1/integration/files/$fileId/download"
        $downloadHeaders = New-PortalHeaders -BodyText ""

        Invoke-WebRequest -Uri $downloadUrl -Method Get -Headers $downloadHeaders -OutFile $targetFile -UseBasicParsing -TimeoutSec 120

        if (-not (Test-Path -LiteralPath $targetFile)) {
            throw "El archivo descargado no existe en $targetFile"
        }

        $fileInfo = Get-Item -LiteralPath $targetFile
        $sizeBytes = $fileInfo.Length

        # Copia opcional a OneDrive local (Evidencias EMG)
        if (-not [string]::IsNullOrWhiteSpace($OneDriveRoot)) {
            $odDir  = Join-Path $OneDriveRoot $relativeDir
            $odFile = Join-Path $odDir $fileName
            if (-not (Test-Path -LiteralPath $odDir)) {
                New-Item -ItemType Directory -Path $odDir -Force | Out-Null
            }
            Copy-Item -LiteralPath $targetFile -Destination $odFile -Force
            Write-SyncLog "Copia opcional OneDrive OK: $odFile"
        }

        # Confirmar sincronizacion en el Portal
        $markPayload = @{
            fs02Path  = $targetFile
            syncedBy  = $env:USERNAME
            sizeBytes = $sizeBytes
        } | ConvertTo-Json -Compress

        $markUrl = "$BaseUrl/api/v1/integration/files/$fileId/mark-fs02"
        $markHeaders = New-PortalHeaders -BodyText $markPayload

        Invoke-RestMethod -Uri $markUrl -Method Post -Headers $markHeaders -ContentType "application/json; charset=utf-8" -Body ([System.Text.Encoding]::UTF8.GetBytes($markPayload)) -TimeoutSec 60 | Out-Null

        Write-SyncLog "OK fileId=$fileId ($sizeBytes bytes) -> $targetFile"
        $okCount++
    }
    catch {
        Write-SyncLog "ERROR procesando fileId=$fileId : $($_.Exception.Message)" "ERROR"
        $errCount++
    }
}

Write-SyncLog "Resumen final: OK=$okCount, Errores=$errCount"

if ($errCount -gt 0) {
    exit 1
}
exit 0
