<#
.SYNOPSIS
    Sincroniza automaticamente la tabla ordencargas desde Access (solo lectura via DAO)
    hacia el Portal de Proveedores EMG (POST /api/v1/integration/ordencargas/sync).

.DESCRIPTION
    Script compatible con Windows PowerShell 5.1, ejecutable desde el Programador de
    Tareas de Windows o desde Microsoft Access.
    Abre la base en modo SOLO LECTURA (sin bloquear usuarios ni modificar datos).

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File ".\Sync_OrdenesCarga_Auto.ps1" `
        -DbPath "C:\DEVOPS\TEST EDIT\EMG_UnidadesEspera_BaseEditable.accdb" `
        -BaseUrl "https://portal-proveedores-emg.cloud.run" `
        -ApiKey "MI_API_KEY" `
        -HmacSecret "MI_HMAC_SECRET"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$DbPath = "C:\DEVOPS\TEST EDIT\EMG_UnidadesEspera_BaseEditable.accdb",

    [Parameter(Mandatory = $false)]
    [string]$BaseUrl = $env:EMG_PORTAL_BASE_URL,

    [Parameter(Mandatory = $false)]
    [string]$ApiKey = $env:EMG_PORTAL_API_KEY,

    [Parameter(Mandatory = $false)]
    [string]$HmacSecret = $env:EMG_PORTAL_HMAC_SECRET,

    [Parameter(Mandatory = $false)]
    [int]$DaysBack = 120,

    [Parameter(Mandatory = $false)]
    [int]$BatchSize = 500,

    [Parameter(Mandatory = $false)]
    [string]$LogPath = "",

    [Parameter(Mandatory = $false)]
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Windows PowerShell 5.1: forzar TLS 1.2
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if (-not (Test-Path -LiteralPath $DbPath)) {
    throw "No se encontro la base de datos Access en: $DbPath"
}
if (-not $DryRun) {
    if ([string]::IsNullOrWhiteSpace($BaseUrl)) {
        throw "Debe especificar -BaseUrl o definir EMG_PORTAL_BASE_URL."
    }
    if ([string]::IsNullOrWhiteSpace($ApiKey)) {
        throw "Debe especificar -ApiKey o definir EMG_PORTAL_API_KEY."
    }
    $BaseUrl = $BaseUrl.TrimEnd('/')
}

if ([string]::IsNullOrWhiteSpace($LogPath)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $LogPath = Join-Path $scriptDir "logs\Sync_OrdenesCarga_Auto.log"
}
$logDir = Split-Path -Parent $LogPath
if (-not (Test-Path -LiteralPath $logDir)) {
    New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}

function Write-OcLog {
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
    if ([string]::IsNullOrEmpty($Secret)) { return "" }
    $utf8 = [System.Text.Encoding]::UTF8
    $hmac = New-Object System.Security.Cryptography.HMACSHA256
    $hmac.Key = $utf8.GetBytes($Secret)
    try {
        $hashBytes = $hmac.ComputeHash($utf8.GetBytes($Payload))
        return ([System.BitConverter]::ToString($hashBytes)).Replace("-", "").ToLowerInvariant()
    }
    finally {
        $hmac.Dispose()
    }
}

function ConvertTo-SafeString {
    param($Value)
    if ($null -eq $Value -or $Value -is [System.DBNull]) { return "" }
    return ([string]$Value).Trim()
}

function ConvertTo-IsoDate {
    param($Value)
    if ($null -eq $Value -or $Value -is [System.DBNull]) { return "" }
    try {
        return ([datetime]$Value).ToString("yyyy-MM-dd")
    }
    catch {
        return ([string]$Value).Trim()
    }
}

Write-OcLog "Iniciando lectura SOLO LECTURA de ordencargas en $DbPath (DaysBack=$DaysBack, DryRun=$DryRun)"

$dao = $null
$db  = $null
$rs  = $null
$items = New-Object System.Collections.Generic.List[object]

try {
    $dao = New-Object -ComObject DAO.DBEngine.120
    # OpenDatabase(Name, Options=False [shared], ReadOnly=True)
    $db = $dao.OpenDatabase($DbPath, $false, $true)

    $cutoffDate = (Get-Date).AddDays(-$DaysBack).ToString("MM/dd/yyyy")
    $sql = "SELECT ID, [transp_razsoc:Id Proveedor] AS supplierId, estatus, contrarecibo, " +
           "fecha_carga, [destino:n_destin] AS destino, placa_trailer, tipoUnidad " +
           "FROM ordencargas " +
           "WHERE fecha_carga >= #$cutoffDate# OR Nz(contrarecibo, '') = ''"

    # 4 = dbOpenSnapshot (solo lectura)
    $rs = $db.OpenRecordset($sql, 4)

    while (-not $rs.EOF) {
        $ocId = ConvertTo-SafeString $rs.Fields.Item("ID").Value
        if (-not [string]::IsNullOrWhiteSpace($ocId)) {
            $items.Add([pscustomobject]@{
                ordenCargaId = $ocId
                supplierId   = ConvertTo-SafeString $rs.Fields.Item("supplierId").Value
                estatus      = ConvertTo-SafeString $rs.Fields.Item("estatus").Value
                contrarecibo = ConvertTo-SafeString $rs.Fields.Item("contrarecibo").Value
                fechaCarga   = ConvertTo-IsoDate    $rs.Fields.Item("fecha_carga").Value
                destino      = ConvertTo-SafeString $rs.Fields.Item("destino").Value
                placaTrailer = ConvertTo-SafeString $rs.Fields.Item("placa_trailer").Value
                tipoUnidad   = ConvertTo-SafeString $rs.Fields.Item("tipoUnidad").Value
            })
        }
        $rs.MoveNext()
    }
}
catch {
    Write-OcLog "Error leyendo ordencargas via DAO: $($_.Exception.Message)" "ERROR"
    throw
}
finally {
    if ($null -ne $rs)  { try { $rs.Close() } catch {}; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($rs) }
    if ($null -ne $db)  { try { $db.Close() } catch {}; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($db) }
    if ($null -ne $dao) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($dao) }
}

Write-OcLog "Ordenes de carga leidas: $($items.Count)"

if ($items.Count -eq 0) {
    Write-OcLog "No hay registros de ordencargas para sincronizar."
    exit 0
}

if ($DryRun) {
    $sample = $items | Select-Object -First 3 | ConvertTo-Json -Depth 4
    Write-OcLog "[DRY-RUN] Primeros registros:`n$sample"
    exit 0
}

$endpoint = "$BaseUrl/api/v1/integration/ordencargas/sync"
$totalSynced = 0

for ($offset = 0; $offset -lt $items.Count; $offset += $BatchSize) {
    $take = [Math]::Min($BatchSize, $items.Count - $offset)
    $batch = $items.GetRange($offset, $take)
    $payload = @{ items = $batch } | ConvertTo-Json -Depth 5 -Compress

    $headers = @{
        "X-EMG-API-Key" = $ApiKey
    }
    if (-not [string]::IsNullOrEmpty($HmacSecret)) {
        $headers["X-EMG-Signature"] = Get-HmacSha256Hex -Secret $HmacSecret -Payload $payload
    }

    try {
        $resp = Invoke-RestMethod -Uri $endpoint -Method Post -Headers $headers -ContentType "application/json; charset=utf-8" -Body ([System.Text.Encoding]::UTF8.GetBytes($payload)) -TimeoutSec 60
        $syncedNow = if ($null -ne $resp.synced) { [int]$resp.synced } else { $take }
        $totalSynced += $syncedNow
        Write-OcLog "Lote offset=$offset ($take registros) sincronizado OK."
    }
    catch {
        Write-OcLog "ERROR sincronizando lote offset=$offset : $($_.Exception.Message)" "ERROR"
        throw
    }
}

Write-OcLog "Sincronizacion finalizada correctamente. Total sincronizado: $totalSynced"
exit 0
