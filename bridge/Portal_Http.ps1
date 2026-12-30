param(
    [Parameter(Mandatory = $true)][string]$Method,
    [Parameter(Mandatory = $true)][string]$Url,
    [Parameter(Mandatory = $true)][string]$ApiKey,
    [Parameter(Mandatory = $false)][string]$HmacSecret = "",
    [Parameter(Mandatory = $false)][string]$BodyFile = "",
    [Parameter(Mandatory = $true)][string]$OutFile,
    [Parameter(Mandatory = $true)][string]$StatusFile
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$bodyBytes = $null
$sigPayloadBytes = $null

if ($BodyFile -and (Test-Path $BodyFile)) {
    $bodyBytes = [System.IO.File]::ReadAllBytes($BodyFile)
    # Quitar BOM UTF-8 si llegara presente
    if ($bodyBytes.Length -ge 3 -and $bodyBytes[0] -eq 0xEF -and $bodyBytes[1] -eq 0xBB -and $bodyBytes[2] -eq 0xBF) {
        $tmp = New-Object byte[] ($bodyBytes.Length - 3)
        [Array]::Copy($bodyBytes, 3, $tmp, 0, $tmp.Length)
        $bodyBytes = $tmp
    }
    $sigPayloadBytes = $bodyBytes
} else {
    $sigPayloadBytes = $utf8NoBom.GetBytes("{}")
}

$ts = [Math]::Floor(([DateTimeOffset]::UtcNow).ToUnixTimeSeconds()).ToString()
$req = [System.Net.HttpWebRequest]::Create($Url)
$req.Method = $Method.ToUpperInvariant()
$req.Timeout = 60000
$req.ReadWriteTimeout = 60000
$req.Headers.Add("X-EMG-API-Key", $ApiKey)
$req.Headers.Add("X-EMG-Timestamp", $ts)

if ($HmacSecret) {
    $hmac = New-Object System.Security.Cryptography.HMACSHA256
    $hmac.Key = $utf8NoBom.GetBytes($HmacSecret)
    try {
        $hash = $hmac.ComputeHash($sigPayloadBytes)
        $sig = ([System.BitConverter]::ToString($hash) -replace '-', '').ToLowerInvariant()
        $req.Headers.Add("X-EMG-Signature", $sig)
    } finally {
        $hmac.Dispose()
    }
}

if ($req.Method -in @("POST", "PATCH", "PUT") -and $null -ne $bodyBytes) {
    $req.ContentType = "application/json; charset=utf-8"
    $req.ContentLength = $bodyBytes.Length
    $stream = $req.GetRequestStream()
    try {
        $stream.Write($bodyBytes, 0, $bodyBytes.Length)
    } finally {
        $stream.Close()
    }
}

$status = 0
$respText = ""
try {
    $resp = $req.GetResponse()
    try {
        $status = [int]$resp.StatusCode
        $sr = New-Object System.IO.StreamReader($resp.GetResponseStream(), $utf8NoBom)
        try { $respText = $sr.ReadToEnd() } finally { $sr.Close() }
    } finally {
        $resp.Close()
    }
} catch [System.Net.WebException] {
    if ($_.Exception.Response) {
        $errResp = $_.Exception.Response
        try {
            $status = [int]$errResp.StatusCode
            $sr = New-Object System.IO.StreamReader($errResp.GetResponseStream(), $utf8NoBom)
            try { $respText = $sr.ReadToEnd() } finally { $sr.Close() }
        } finally {
            $errResp.Close()
        }
    } else {
        $status = 0
        $respText = $_.Exception.Message
    }
}

[System.IO.File]::WriteAllText($OutFile, $respText, $utf8NoBom)
[System.IO.File]::WriteAllText($StatusFile, $status.ToString(), $utf8NoBom)
