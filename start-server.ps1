param(
    [int]$Port = 4173
)

Add-Type -AssemblyName System.Web
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$DefaultFolderId = "1D0hbq3zAclvzqLLrcz7ZCRovvBoc8VeL"
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://127.0.0.1:$Port/")
$Listener.Start()

Write-Host "Census 2027 Nagar Nigam Madhubani running at http://127.0.0.1:$Port/" -ForegroundColor Green
Write-Host "Press Ctrl+C to stop."

$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".webp" = "image/webp"
}

function Infer-Category([string]$Name, [string]$Fallback = "moments") {
    $low = $Name.ToLowerInvariant()
    if ($low -match "train|prashikshan|workshop|batch|day-") { return "training" }
    if ($low -match "kit|logistic|distribut|lena") { return "logistics" }
    if ($low -match "jan|upyogi|welfare|work|karya") { return "janUpyogi" }
    if ($low -match "officer|dm|adhikari|team") { return "officers" }
    if ($low -match "phase|charan|survey|field") { return "phases" }
    return $Fallback
}

function Get-PublicDriveFolder([string]$FolderId, [string]$Category = "moments", [bool]$Recursive = $true) {
    $Url = "https://drive.google.com/embeddedfolderview?id=$FolderId#list"
    $Req = [System.Net.HttpWebRequest]::Create($Url)
    $Req.AllowAutoRedirect = $false
    $Req.UserAgent = "Mozilla/5.0"
    try {
        $Resp = $Req.GetResponse()
    } catch [System.Net.WebException] {
        return @{ accessible = $false; items = @(); folders = @() }
    }
    if ([int]$Resp.StatusCode -ge 300) {
        $Resp.Close()
        return @{ accessible = $false; items = @(); folders = @() }
    }
    $Reader = New-Object System.IO.StreamReader($Resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
    $Html = $Reader.ReadToEnd()
    $Reader.Close()
    $Resp.Close()

    $Pattern = '<div class="flip-entry" id="entry-([a-zA-Z0-9_-]+)"[\s\S]*?<a href="https://drive\.google\.com/(drive/folders|file/d)/[^"]*"[\s\S]*?<div class="flip-entry-title">([^<]+)</div>'
    $Matches = [regex]::Matches($Html, $Pattern)
    $Folders = @()
    $Items = @()
    foreach ($m in $Matches) {
        $id = $m.Groups[1].Value
        $kind = $m.Groups[2].Value
        $rawTitle = [System.Net.WebUtility]::HtmlDecode($m.Groups[3].Value).Trim()
        if ($kind -eq "drive/folders") {
            $Folders += @{ id = $id; name = $rawTitle; category = (Infer-Category $rawTitle $Category) }
        } else {
            $isVideo = $rawTitle -match '\.(mp4|mov|m4v|webm|avi|mkv|3gp)$'
            $isDoc = $rawTitle -match '\.(pptx?|pdf|docx?)$'
            $itemType = if ($isVideo) { "video" } elseif ($isDoc) { "document" } else { "image" }
            $clean = ($rawTitle -replace '\.[^/.]+$', '' -replace '[_-]+', ' ').Trim()
            $Items += @{
                id = $id
                name = $rawTitle
                title = $clean
                description = ""
                type = $itemType
                category = $(if ($Category -eq "all") { "moments" } else { $Category })
                thumbUrl = "https://drive.google.com/thumbnail?id=$id&sz=w800"
                imageUrl = $(if ($itemType -eq "image") { "https://lh3.googleusercontent.com/d/$id=w1600" } else { "https://drive.google.com/thumbnail?id=$id&sz=w1600" })
                fallbackImageUrl = "https://drive.google.com/thumbnail?id=$id&sz=w1600"
                videoEmbedUrl = "https://drive.google.com/file/d/$id/preview"
                driveViewUrl = "https://drive.google.com/file/d/$id/view"
            }
        }
    }
    if ($Recursive -and $Folders.Count -gt 0) {
        foreach ($sf in ($Folders | Select-Object -First 16)) {
            $sub = Get-PublicDriveFolder $sf.id $sf.category $true
            foreach ($it in $sub.items) {
                $it["folderName"] = $sf.name
                $Items += $it
            }
        }
    }
    return @{ accessible = $true; items = $Items; folders = $Folders }
}

try {
    while ($Listener.IsListening) {
        $Context = $Listener.GetContext()
        try {
            $LocalPath = $Context.Request.Url.LocalPath

            if ($LocalPath -eq "/api/drive") {
                $qs = [System.Web.HttpUtility]::ParseQueryString($Context.Request.Url.Query)
                $fid = $qs["folderId"]
                if ([string]::IsNullOrWhiteSpace($fid)) { $fid = $DefaultFolderId }
                $cat = $qs["category"]
                if ([string]::IsNullOrWhiteSpace($cat)) { $cat = "all" }

                $res = Get-PublicDriveFolder $fid $cat $true
                if (-not $res.accessible) {
                    $payload = @{
                        configured = $false
                        folderId = $fid
                        message = "Google Drive folder is currently restricted/private. Set General Access to 'Anyone with the link -> Viewer'."
                        items = @()
                        folders = @()
                    }
                } else {
                    $payload = @{
                        configured = $true
                        mode = "public-folder"
                        folderId = $fid
                        count = $res.items.Count
                        folders = $res.folders
                        items = $res.items
                    }
                }
                $Json = $payload | ConvertTo-Json -Depth 6
                $Bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
                $Context.Response.ContentType = "application/json; charset=utf-8"
                $Context.Response.ContentLength64 = $Bytes.Length
                $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
                $Context.Response.Close()
                continue
            }

            $RelPath = $LocalPath.TrimStart('/')
            if ([string]::IsNullOrWhiteSpace($RelPath)) { $RelPath = "index.html" }
            $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $RelPath))

            if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $FullPath -PathType Leaf)) {
                $Context.Response.StatusCode = 404
                $Bytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
                $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
                $Context.Response.Close()
                continue
            }

            $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
            $Context.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
            $Context.Response.Headers["Cache-Control"] = "no-store"
            $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
            $Context.Response.ContentLength64 = $Bytes.Length
            $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
            $Context.Response.Close()
        } catch {
            try { $Context.Response.Abort() } catch {}
        }
    }
} finally {
    $Listener.Stop()
}
