# Hasil ada di dist/. File asli tidak pernah diubah atau di-rename.
#   -Acak     : nama folder & file di dist/ diacak (pakai untuk publik)
#   -CekDrive : cek ID Drive lewat internet
param([switch]$Acak, [switch]$CekDrive)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$global:rand = [System.Random]::new()
. "$root/src-v3/engine/helpers.ps1"
function Read-Json($p) { Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json }
function Read-Raw($p) { Get-Content -LiteralPath $p -Raw -Encoding UTF8 }
function Obf($t) { ConvertTo-ObfuscatedArray -Text ([string]$t) }
$dist = Join-Path $root "dist"
if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory $dist | Out-Null
$copied = @{}; $dirNames = @{}; $vaults = @(); $seen = @(); $errors = @{}
foreach ($owner in Get-ChildItem "$root/src-v3/profiles" -Directory) {
    $o = $owner.FullName
    $port = Read-Json "$o/portfolio/file.json"
    $drive = Read-Json "$o/portfolio/gdrive.json"
    $base = if ([IO.Path]::IsPathRooted($port.folder)) { $port.folder } else { Join-Path $root $port.folder }
    foreach ($cv in Get-ChildItem $o -Directory | Where-Object { Test-Path "$($_.FullName)/profile.json" }) {
        $p = Read-Json "$($cv.FullName)/profile.json"
        if (-not $p.aktif) { continue }
        $cards = @(); $usedCk = @(); $usedFn = @()
        foreach ($it in $port.items) {
            if (-not ($it.groups | Where-Object { $p.groups -contains $_ })) { continue }
            $title = $it.title; $note = ""; $sr = ""
            if ($it.secureKey) {
                $id = $drive.($it.secureKey).id
                $bad = -not $id
                if ($id -and $CekDrive) {
                    $u = if ($drive.($it.secureKey).driveType -eq "folder") { "https://drive.google.com/drive/folders/$id" } else { "https://drive.google.com/file/d/$id/view" }
                    try { Invoke-WebRequest -Uri $u -Method Head -UseBasicParsing | Out-Null } catch { $bad = $true }
                }
                $note = ""
                if ($bad) { $title = "[ERROR] $title"; $errors["$($owner.Name): drive $($it.secureKey)"] = 1 }
            } else {
                $full = Join-Path $base $it.path
                if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
                    $title = "[ERROR] $title"; $note = "File tidak ada: $($port.folder)/$($it.path)"; $errors["$($owner.Name): $($it.path)"] = 1
                } else {
                    if (-not $copied.ContainsKey($full)) {
                        $rel = "assets/$($owner.Name)/$($it.path)"
                        if ($Acak) {
                            $dir = Split-Path $full
                            if (-not $dirNames.ContainsKey($dir)) { $dirNames[$dir] = Get-RandomString -Length 10 }
                            $rel = "assets/$($dirNames[$dir])/$(Get-RandomString -Length 14)$([IO.Path]::GetExtension($full).ToLower())"
                        }
                        New-Item -ItemType Directory (Split-Path (Join-Path $dist $rel)) -Force | Out-Null
                        Copy-Item -LiteralPath $full -Destination (Join-Path $dist $rel)
                        $copied[$full] = $rel
                    }
                    $sr = $copied[$full].Replace('%','%25').Replace('#','%23').Replace('?','%3F')
                }
            }
            if ($it.isPasFoto) { $sr = "SECURE_PHOTO_ASSET" }
            $usedCk += $it.companyKey; $usedFn += $it.fn
            $f = [ordered]@{ ck = $it.companyKey; fn = $it.fn; st = "$title $($it.domain) $($it.company)".ToLower(); ex = $it.ext; tt = $title; dc = "Berkas arsip: $($it.title) &bull; $($it.company) $note"; dm = $it.domain; cn = $it.company; sr = $sr; sk = $it.secureKey }
            $pairs = foreach ($k in $f.Keys) { '"{0}":{1}' -f $k, (Obf $f[$k]) }
            $cards += '{' + ($pairs -join ',') + ',"pf":' + "$($it.isPasFoto)".ToLower() + ',"ob":' + "$($it.isObfuscatedName)".ToLower() + '}'
        }
        $cvs = foreach ($name in $p.tampilkanCv) {
            $dictSrc = [ordered]@{}
            foreach ($file in "$o/identity.json", "$o/$name/identity.json") {
                if (Test-Path $file) { foreach ($x in (Read-Json $file).PSObject.Properties) { $dictSrc[$x.Name] = $x.Value } }
            }
            $dict = foreach ($k in $dictSrc.Keys) { '"{0}":{1}' -f $k, (Obf $dictSrc[$k]) }
            $label = (Read-Json "$o/$name/profile.json").nama
            $html = [string](Read-Raw "$o/$name/cv.html")
            '{"name":' + (ConvertTo-Json $label) + ',"html":' + (ConvertTo-Json $html) + ',"dict":{' + ($dict -join ',') + '}}'
        }
        $opt = @{}
        foreach ($k in "perusahaan", "fungsi") {
            $used = if ($k -eq "perusahaan") { $usedCk } else { $usedFn }; $opt[$k] = -join ($port.$k.PSObject.Properties | Where-Object { $_.Name -eq "all" -or $used -contains $_.Name } | ForEach-Object { "<option value=`"$($_.Name)`">$($_.Value)</option>" })
        }
        $map = foreach ($x in $drive.PSObject.Properties) { '"{0}":{{"id":{1},"type":"{2}","driveType":"{3}"}}' -f $x.Name, (Obf $x.Value.id), $x.Value.type, $x.Value.driveType }
        $first = @($cvs)[0] | ConvertFrom-Json
        $plain = '{"obfDict":' + (ConvertTo-Json $first.dict -Depth 5 -Compress) + ',"hero":' + (ConvertTo-Json ([string]$p.deskripsi)) + ',"cvs":[' + (@($cvs) -join ',') + '],"options":' + (ConvertTo-Json $opt -Compress) + ',"secureAssetsMap":{' + ($map -join ',') + '},"cardData":[' + ($cards -join ',') + ']}'
        foreach ($pw in $p.passwords) {
            if ($seen -ccontains $pw) { throw "Sandi dipakai dua kali: $($owner.Name)/$($cv.Name)" }
            $seen += $pw
            $vaults += (Protect-PortfolioVault -PlainText $plain -Password $pw) -replace '^\s*const _encryptedVault\s*=\s*', '' -replace ';\s*$', ''
        }
        Write-Host "OK $($owner.Name)/$($cv.Name): $($cards.Count) item"
    }
}
$e = "$root/src-v3/engine"
$html = (Read-Raw "$e/template.html").Replace('/* STYLES_INJECTION_POINT */', (Read-Raw "$e/styles.css")).Replace('/* SCRIPTS_INJECTION_POINT */', (Read-Raw "$e/app.js")).Replace('/* ENCRYPTED_VAULT_INJECTION */', "const _encryptedVaults = [$($vaults -join ',')];")
Set-Content -LiteralPath "$dist/index.html" -Value $html -Encoding UTF8
Write-Host "Selesai: dist/index.html | file disalin: $($copied.Count) | error: $($errors.Count)"
