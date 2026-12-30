<#
.SYNOPSIS
    Despliega el Portal de Proveedores EMG en Google Cloud Run con configuracion segura de produccion.
.DESCRIPTION
    1. Genera (o reutiliza) secretos criptograficos seguros en .deploy_secrets.local.json (ignorado por Git).
    2. Habilita las APIs necesarias de GCP (Cloud Run, Cloud Build, Artifact Registry, Firestore).
    3. Despliega el contenedor desde Portal_Proveedores_EMG\app con --min-instances 0 (costo minimo).
    4. Obtiene la URL HTTPS resultante y actualiza CORS_ORIGIN automaticamente a esa URL exacta.
.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File ".\deploy_cloud_run.ps1" -ProjectId "mi-proyecto-gcp"
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$ProjectId,

    [string]$Region = "us-central1",
    [string]$ServiceName = "portal-proveedores-emg",
    [ValidateSet("firestore", "local")]
    [string]$StorageMode = "firestore",
    [string]$AlertEmailTo = "jonatan.hidalgo@grupogondi.com",
    [string]$SmtpHost = "",
    [int]$SmtpPort = 587,
    [string]$SmtpUser = "",
    [string]$SmtpPass = "",
    [string]$GoogleDriveClientId = "",
    [string]$GoogleDriveClientSecret = "",
    [string]$GoogleDriveRefreshToken = "",
    [string]$GoogleVisionApiKey = ""
)

$ErrorActionPreference = "Stop"

function Resolve-Gcloud {
    $cmd = Get-Command gcloud.cmd -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $cmd2 = Get-Command gcloud -ErrorAction SilentlyContinue
    if ($cmd2) { return $cmd2.Source }
    $candidates = @(
        "$env:LOCALAPPDATA\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd",
        "C:\Program Files (x86)\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd",
        "C:\Program Files\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"
    )
    foreach ($p in $candidates) {
        if (Test-Path $p) { return $p }
    }
    throw "No se encontro gcloud.cmd. Instala Google Cloud CLI primero y vuelve a intentar."
}

function New-RandomHex {
    param([int]$Bytes = 32)
    $buf = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($buf) } finally { $rng.Dispose() }
    return ([System.BitConverter]::ToString($buf) -replace '-', '').ToLowerInvariant()
}

function New-StrongPassword {
    $upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    $lower = "abcdefghijkmnopqrstuvwxyz"
    $digits = "23456789"
    $special = "!@#$%^&*"
    $all = $upper + $lower + $digits + $special
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $bytes = New-Object byte[] 16
        $rng.GetBytes($bytes)
        $chars = New-Object char[] 16
        $chars[0] = $upper[$bytes[0] % $upper.Length]
        $chars[1] = $lower[$bytes[1] % $lower.Length]
        $chars[2] = $digits[$bytes[2] % $digits.Length]
        $chars[3] = $special[$bytes[3] % $special.Length]
        for ($i = 4; $i -lt 16; $i++) {
            $chars[$i] = $all[$bytes[$i] % $all.Length]
        }
        return (-join $chars)
    } finally {
        $rng.Dispose()
    }
}

$gcloud = Resolve-Gcloud
$rootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$appDir = Join-Path $rootDir "app"
$secretsPath = Join-Path $rootDir ".deploy_secrets.local.json"

if (-not (Test-Path $appDir)) {
    throw "No se encontro el directorio de la aplicacion: $appDir"
}

if (Test-Path $secretsPath) {
    Write-Host "[1/5] Reutilizando secretos locales existentes en .deploy_secrets.local.json" -ForegroundColor Cyan
    $secrets = Get-Content $secretsPath -Raw | ConvertFrom-Json
} else {
    Write-Host "[1/5] Generando secretos criptograficos seguros..." -ForegroundColor Cyan
    $secrets = [PSCustomObject]@{
        JWT_SECRET              = (New-RandomHex -Bytes 32)
        INTEGRATION_API_KEY     = "emg_live_" + (New-RandomHex -Bytes 24)
        INTEGRATION_HMAC_SECRET = (New-RandomHex -Bytes 32)
        ADMIN_INITIAL_PASSWORD  = (New-StrongPassword)
        CREATED_AT              = (Get-Date).ToString("o")
    }
    $secrets | ConvertTo-Json -Depth 4 | Set-Content -Path $secretsPath -Encoding UTF8
    Write-Host "      Guardados localmente en: $secretsPath (NO compartir ni subir a Git)" -ForegroundColor Yellow
}

Write-Host "[2/5] Configurando proyecto GCP: $ProjectId" -ForegroundColor Cyan
& $gcloud config set project $ProjectId
if ($LASTEXITCODE -ne 0) { throw "Fallo gcloud config set project" }

Write-Host "[3/5] Habilitando APIs necesarias en GCP..." -ForegroundColor Cyan
& $gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com firestore.googleapis.com --project $ProjectId
if ($LASTEXITCODE -ne 0) { throw "Fallo la habilitacion de APIs en GCP (verifica facturacion/permisos del proyecto)." }

$envVars = @(
    "NODE_ENV=production",
    "STORAGE_MODE=$StorageMode",
    "GCP_PROJECT_ID=$ProjectId",
    "ALLOW_SEED_DEMO_USERS=false",
    "INTEGRATION_REQUIRE_HMAC=true",
    "CORS_ORIGIN=https://$ServiceName-pending.a.run.app",
    "JWT_SECRET=$($secrets.JWT_SECRET)",
    "INTEGRATION_API_KEY=$($secrets.INTEGRATION_API_KEY)",
    "INTEGRATION_HMAC_SECRET=$($secrets.INTEGRATION_HMAC_SECRET)",
    "ADMIN_INITIAL_PASSWORD=$($secrets.ADMIN_INITIAL_PASSWORD)",
    "ALERT_EMAIL_TO=$AlertEmailTo"
)

if ($SmtpHost) { $envVars += "SMTP_HOST=$SmtpHost"; $envVars += "SMTP_PORT=$SmtpPort" }
if ($SmtpUser) { $envVars += "SMTP_USER=$SmtpUser" }
if ($SmtpPass) { $envVars += "SMTP_PASS=$SmtpPass" }
if ($GoogleDriveClientId) { $envVars += "GOOGLE_DRIVE_CLIENT_ID=$GoogleDriveClientId" }
if ($GoogleDriveClientSecret) { $envVars += "GOOGLE_DRIVE_CLIENT_SECRET=$GoogleDriveClientSecret" }
if ($GoogleDriveRefreshToken) { $envVars += "GOOGLE_DRIVE_REFRESH_TOKEN=$GoogleDriveRefreshToken" }
if ($GoogleVisionApiKey) { $envVars += "GOOGLE_VISION_API_KEY=$GoogleVisionApiKey" }

$envVarsArg = ($envVars -join ",")

Write-Host "[4/5] Desplegando $ServiceName en Cloud Run ($Region)..." -ForegroundColor Cyan
& $gcloud run deploy $ServiceName `
    --source $appDir `
    --project $ProjectId `
    --region $Region `
    --allow-unauthenticated `
    --min-instances 0 `
    --max-instances 5 `
    --memory 512Mi `
    --cpu 1 `
    --timeout 120 `
    --set-env-vars $envVarsArg

if ($LASTEXITCODE -ne 0) { throw "Fallo gcloud run deploy" }

Write-Host "[5/5] Obteniendo URL final y ajustando CORS_ORIGIN exacto..." -ForegroundColor Cyan
$serviceUrl = (& $gcloud run services describe $ServiceName --project $ProjectId --region $Region --format "value(status.url)").Trim()
if (-not $serviceUrl) { throw "No se pudo obtener la URL del servicio Cloud Run." }

& $gcloud run services update $ServiceName `
    --project $ProjectId `
    --region $Region `
    --update-env-vars "CORS_ORIGIN=$serviceUrl"

if ($LASTEXITCODE -ne 0) { throw "Fallo la actualizacion de CORS_ORIGIN." }

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Green
Write-Host " DESPLIEGUE COMPLETADO EN VIVO" -ForegroundColor Green
Write-Host " URL: $serviceUrl" -ForegroundColor Green
Write-Host " Admin inicial: admin@emg.local" -ForegroundColor Yellow
Write-Host " Password admin y llaves: $secretsPath" -ForegroundColor Yellow
Write-Host "=====================================================" -ForegroundColor Green
