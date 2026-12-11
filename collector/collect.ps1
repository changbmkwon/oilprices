<#
.SYNOPSIS
  국내외 유가 수집기 — 오피넷·페트로넷(한국석유공사)

.DESCRIPTION
  - 국내 판매가격(일별)
      오피넷 주유소 평균판매가격 CSV       → 보통휘발유·고급휘발유·자동차용경유·실내등유
      오피넷 자동차충전소 평균판매가격 CSV → 자동차용부탄(LPG)
  - 국제 원유가격(일별)
      페트로넷 일일국제원유가격            → 두바이·브렌트(ICE)·WTI(NYMEX)·오만
  - 원/달러·원/100엔·원/위안 환율(은행 영업일)
      서울외국환중개 기간별 매매기준율 (차트용 XML, 키 불필요. 한국은행 ECOS 값과 같음)
      위안은 서울외국환중개가 고시하는 위안(CNH) 매매기준율
      계열의 출처가 바뀌면(예: 예전 오피넷 역산 원/달러) 이전 값을 버리고 3년치를 새 출처로 다시 받음

  결과: data/prices.json (데이터), data/prices.js (페이지가 읽는 같은 내용)
  기존 data/prices.json 이 있으면 이어 붙이고(같은 날짜는 새 값으로), 5년 넘은 값은 지웁니다.
  Windows PowerShell 5.1(이 PC)과 PowerShell 7(GitHub Actions 우분투)에서 모두 돕니다.

.EXAMPLE
  ./collector/collect.ps1              # 자동: 데이터가 없으면 3년치, 있으면 최근 45일
.EXAMPLE
  ./collector/collect.ps1 -Days 400    # 지난 400일을 다시 받기
#>
param(
    [string]$DataDir = '',
    [int]$Days = 0
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
try { [Text.Encoding]::RegisterProvider([Text.CodePagesEncodingProvider]::Instance) } catch {}

if (-not $DataDir) { $DataDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'data' }
$Inv        = [Globalization.CultureInfo]::InvariantCulture
$EucKr      = [Text.Encoding]::GetEncoding(949)
$Utf8       = New-Object Text.UTF8Encoding $false
$UA         = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
$KEEP_YEARS = 5
$KST        = [DateTime]::UtcNow.AddHours(9)
$Today      = $KST.Date
$InActions  = [bool]$env:GITHUB_ACTIONS

# 계열 정의 (페이지도 이 순서·이름을 씀)
$SERIES = [ordered]@{
    gasoline = @{ name = '보통휘발유';        unit = '원/L';  group = 'domestic'; source = '오피넷 · 주유소 평균판매가격' }
    diesel   = @{ name = '자동차용경유';      unit = '원/L';  group = 'domestic'; source = '오피넷 · 주유소 평균판매가격' }
    lpg      = @{ name = 'LPG(자동차용부탄)'; unit = '원/L';  group = 'domestic'; source = '오피넷 · 자동차충전소 평균판매가격' }
    premium  = @{ name = '고급휘발유';        unit = '원/L';  group = 'domestic_extra'; source = '오피넷 · 주유소 평균판매가격' }
    kerosene = @{ name = '실내등유';          unit = '원/L';  group = 'domestic_extra'; source = '오피넷 · 주유소 평균판매가격' }
    dubai    = @{ name = '두바이';            unit = '$/배럴'; group = 'crude'; source = '페트로넷 · 일일국제원유가격 (현물)' }
    brent    = @{ name = '브렌트';            unit = '$/배럴'; group = 'crude'; source = '페트로넷 · 일일국제원유가격 (ICE 선물)' }
    wti      = @{ name = 'WTI';               unit = '$/배럴'; group = 'crude'; source = '페트로넷 · 일일국제원유가격 (NYMEX 선물)' }
    oman     = @{ name = '오만';              unit = '$/배럴'; group = 'crude'; source = '페트로넷 · 일일국제원유가격' }
    usdkrw   = @{ name = '원/달러 환율';      unit = '원';     group = 'fx';    source = '서울외국환중개 · 매매기준율' }
    jpykrw   = @{ name = '원/100엔 환율';     unit = '원';     group = 'fx';    source = '서울외국환중개 · 매매기준율' }
    cnykrw   = @{ name = '원/위안 환율';      unit = '원';     group = 'fx';    source = '서울외국환중개 · 매매기준율 (CNH)' }
}
# 서울외국환중개 통화코드 → 계열 (값이 이 범위를 벗어나면 화면 구조가 바뀐 것으로 보고 멈춤)
$SMBS = [ordered]@{
    USD = @{ key = 'usdkrw'; min = 500; max = 3000 }
    JPY = @{ key = 'jpykrw'; min = 300; max = 3000 }     # 100엔당
    CNH = @{ key = 'cnykrw'; min = 50;  max = 600 }
}
$PrevSource = @{}     # 이전 prices.json 에 적힌 계열별 출처
$Replaced = @{}       # 이번 실행에서 새 출처 값으로 통째로 바꾼 계열

$Store = @{}
foreach ($k in $SERIES.Keys) { $Store[$k] = New-Object 'System.Collections.Generic.SortedDictionary[string,double]' }

# ── 공통 도우미 ─────────────────────────────────────────────────────
function Invoke-Http {
    param([string]$Uri, [string]$Method = 'GET', [string]$Body, $Session, [string]$Referer)
    $p = @{ Uri = $Uri; Method = $Method; UserAgent = $UA; TimeoutSec = 90; UseBasicParsing = $true }
    if ($Body)    { $p.Body = $Body; $p.ContentType = 'application/x-www-form-urlencoded' }
    if ($Session) { $p.WebSession = $Session }
    if ($Referer) { $p.Headers = @{ Referer = $Referer } }
    for ($try = 1; ; $try++) {
        try {
            $r = Invoke-WebRequest @p
            return , ($r.RawContentStream.ToArray())
        } catch {
            if ($try -ge 3) { throw }
            Start-Sleep -Seconds (5 * $try)
        }
    }
}

function Get-DateChunks([datetime]$From, [datetime]$To, [int]$Max = 366) {
    $out = New-Object System.Collections.Generic.List[object]
    $s = $From
    while ($s -le $To) {
        $e = $s.AddDays($Max - 1)
        if ($e -gt $To) { $e = $To }
        $out.Add([pscustomobject]@{ From = $s; To = $e })
        $s = $e.AddDays(1)
    }
    , $out
}

function Format-OpinetRange([datetime]$F, [datetime]$T) {
    '&STA_Y={0}&STA_M={1}&STA_D={2}&END_Y={3}&END_M={4}&END_D={5}' -f `
        $F.ToString('yyyy'), $F.ToString('MM'), $F.ToString('dd'), $T.ToString('yyyy'), $T.ToString('MM'), $T.ToString('dd')
}

function ConvertTo-Number([string]$s) {
    if ($null -eq $s) { return $null }
    $t = $s -replace '[,\s"]', ''
    $v = 0.0
    if ([double]::TryParse($t, [Globalization.NumberStyles]::Float, $Inv, [ref]$v)) { return $v }
    return $null
}

function ConvertTo-IsoDate([string]$s) {
    # '2026년09월01일', '26년09월01일', '2026-09-01', '20260901'
    if ($s -match '(\d{2,4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일') {
        $y = [int]$Matches[1]; if ($y -lt 100) { $y += 2000 }
        return ('{0:0000}-{1:00}-{2:00}' -f $y, [int]$Matches[2], [int]$Matches[3])
    }
    if ($s -match '^\s*(\d{4})-?(\d{2})-?(\d{2})\s*$') { return ('{0}-{1}-{2}' -f $Matches[1], $Matches[2], $Matches[3]) }
    return $null
}

function Split-CsvLine([string]$line) {
    , @($line -split ',(?=(?:[^"]*"[^"]*")*[^"]*$)' | ForEach-Object { $_.Trim().Trim('"').Trim() })
}

function Set-Point([string]$Key, [string]$Date, $Value) {
    if ($Date -and $null -ne $Value) { $Store[$Key][$Date] = [double]$Value }
}

# ── 1·2. 오피넷 CSV (국내 판매가격) ──────────────────────────────────
function Import-OpinetCsv([byte[]]$Bytes, [hashtable]$Map) {
    $isUtf8 = $Bytes.Length -ge 3 -and $Bytes[0] -eq 0xEF -and $Bytes[1] -eq 0xBB -and $Bytes[2] -eq 0xBF
    $text = if ($isUtf8) { $Utf8.GetString($Bytes, 3, $Bytes.Length - 3) } else { $EucKr.GetString($Bytes) }
    $lines = @($text -split "`r?`n" | Where-Object { $_.Trim() })
    if ($lines.Count -lt 1) { throw 'CSV 응답이 비어 있습니다' }
    $head = Split-CsvLine $lines[0]
    $cols = @{}
    for ($i = 1; $i -lt $head.Count; $i++) {
        $name = ($head[$i] -replace '\s*\(.*$', '').Trim()     # '자동차부탄 (원/ℓ)' → '자동차부탄'
        if ($Map.ContainsKey($name)) { $cols[$i] = $Map[$name] }
    }
    if ($cols.Count -eq 0) {
        $peek = $lines[0]; if ($peek.Length -gt 80) { $peek = $peek.Substring(0, 80) }
        throw "CSV 머리줄에서 아는 항목을 찾지 못했습니다 (응답 앞부분: $peek)"
    }
    $n = 0
    for ($r = 1; $r -lt $lines.Count; $r++) {
        $cells = Split-CsvLine $lines[$r]
        $d = ConvertTo-IsoDate $cells[0]
        if (-not $d) { continue }
        foreach ($i in $cols.Keys) {
            if ($i -ge $cells.Count) { continue }
            $v = ConvertTo-Number $cells[$i]
            if ($null -ne $v -and $v -gt 0) { Set-Point $cols[$i] $d $v; $n++ }
        }
    }
    $n
}

function Get-OpinetStation([datetime]$From, [datetime]$To) {
    $map = @{ '보통휘발유' = 'gasoline'; '고급휘발유' = 'premium'; '자동차용경유' = 'diesel'; '실내등유' = 'kerosene' }
    $n = 0
    foreach ($c in (Get-DateChunks $From $To)) {
        $body = 'all_chk_cnt=5&INIF_FLAG=N&chk_cnt=4&TERM=D' + (Format-OpinetRange $c.From $c.To) +
                '&OIL_CD_B034=Y&OIL_CD_B027=Y&OIL_CD_D047=Y&OIL_CD_C004=Y&equal=Y'
        $bytes = Invoke-Http -Uri 'https://www.opinet.co.kr/user/dopospdrg/dopOsPdrgCsv.do' -Method POST -Body $body
        $n += Import-OpinetCsv $bytes $map
    }
    $n
}

function Get-OpinetLpg([datetime]$From, [datetime]$To) {
    $map = @{ '자동차부탄' = 'lpg' }
    $n = 0
    foreach ($c in (Get-DateChunks $From $To)) {
        $body = 'TERM=D' + (Format-OpinetRange $c.From $c.To) + '&OIL_CD_K015_P=Y'
        $bytes = Invoke-Http -Uri 'https://www.opinet.co.kr/user/dopvsavsel/dopVsAvselCsv.do' -Method POST -Body $body
        $n += Import-OpinetCsv $bytes $map
    }
    $n
}

# ── 3. 페트로넷 일일국제원유가격 ─────────────────────────────────────
function Convert-LabelsToDates([string[]]$Labels, [datetime]$Start) {
    # 차트 라벨은 '09월 01일'처럼 연도가 없음 → 시작일 연도부터, 월이 줄어들면 해를 넘긴 것으로 봄
    $y = $Start.Year; $pm = $Start.Month
    $out = New-Object System.Collections.Generic.List[string]
    foreach ($l in $Labels) {
        if ($l -match '(?:(\d{2,4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일') {
            $m = [int]$Matches[2]; $d = [int]$Matches[3]
            if ($Matches[1]) { $y = [int]$Matches[1]; if ($y -lt 100) { $y += 2000 } }
            elseif ($m -lt $pm) { $y++ }
            $pm = $m
            $out.Add(('{0:0000}-{1:00}-{2:00}' -f $y, $m, $d))
        } else {
            $out.Add('')
        }
    }
    , $out.ToArray()
}

function Get-PetronetCrude([datetime]$From, [datetime]$To) {
    $base = 'https://www.petronet.co.kr/v4'
    $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $null = Invoke-Http -Uri "$base/main.jsp" -Session $s
    $menu = 'fmuId=KDFQSTAT&smuId=KDFQ01&tmuId=KDFQ0100&fmuOrd=03&smuOrd=03_01&tmuOrd=03_01_01'
    $null = Invoke-Http -Uri "$base/sub.jsp" -Method POST -Body $menu -Session $s -Referer "$base/main.jsp"

    $codes = @('001', '002', '003', '004')            # Dubai, Brent, WTI, Oman
    $prod = ":ProdCD='" + (($codes | ForEach-Object { "\'$_\'" }) -join '\,') + " '"
    $n = 0
    if (($To - $From).TotalDays -lt 7) { $From = $To.AddDays(-7) }   # 너무 짧으면 휴장일뿐이라 빈 응답이 올 수 있음
    foreach ($c in (Get-DateChunks $From $To)) {
        $f = $c.From.ToString('yyyyMMdd'); $t = $c.To.ToString('yyyyMMdd')
        $file = if (($c.To - $c.From).TotalDays -lt 2) { '국제가격정보(일일국제원유가)(intruser1)' } else { '국제가격정보(일일국제원유가_EXT)(intruser1)' }
        $param = ":T='D',:FromDate='$f',:ToDate='$t',$prod"
        $body = $menu +
            '&Parameter=' + [Uri]::EscapeDataString($param) +
            '&InitialLoadFile=' + [Uri]::EscapeDataString($file) +
            '&ProdCDList=' + ($codes -join ',') + '&firstFlag=F&term=d' +
            # 화면 입력값(년·분기·월·주·일)이 하나라도 빠지면 표 없이 빈 화면이 옴
            ('&by={0}&bq={1}&bm={2}&bw=1&bd={3}&ay={4}&aq={5}&am={6}&aw=1&ad={7}' -f `
                $c.From.ToString('yyyy'), [Math]::Ceiling($c.From.Month / 3), $c.From.ToString('MM'), $c.From.ToString('dd'),
                $c.To.ToString('yyyy'), [Math]::Ceiling($c.To.Month / 3), $c.To.ToString('MM'), $c.To.ToString('dd')) +
            (($codes | ForEach-Object { "&ProdCd=$_" }) -join '')
        $html = $Utf8.GetString((Invoke-Http -Uri "$base/sub.jsp" -Method POST -Body $body -Session $s -Referer "$base/sub.jsp"))

        $i = $html.IndexOf('chartOpt = {')
        if ($i -lt 0) { throw "페트로넷 응답에 원유 가격표가 없습니다 ($f~$t). 화면 구조가 바뀌었거나 접속이 막혔을 수 있습니다" }
        $seg = $html.Substring($i)
        $lm = [regex]::Match($seg, 'labels\s*:\s*\[([^\]]*)\]')
        $labels = @([regex]::Matches($lm.Groups[1].Value, "'([^']*)'") | ForEach-Object { $_.Groups[1].Value })
        if ($labels.Count -eq 0) { continue }
        $dates = Convert-LabelsToDates $labels $c.From
        $last = $dates[$dates.Count - 1]
        if ($last -gt $c.To.ToString('yyyy-MM-dd') -or $last -lt $c.From.ToString('yyyy-MM-dd')) {
            throw "페트로넷 날짜 해석이 기간과 맞지 않습니다 ($f~$t, 마지막 $last)"
        }
        foreach ($dm in [regex]::Matches($seg, 'label\s*:\s*"([^"]+)"\s*,\s*data\s*:\s*\[([^\]]*)\]')) {
            $key = switch -Wildcard ($dm.Groups[1].Value) { 'Dubai*' { 'dubai' } 'Brent*' { 'brent' } 'WTI*' { 'wti' } 'Oman*' { 'oman' } default { $null } }
            if (-not $key) { continue }
            $vals = $dm.Groups[2].Value -split ','
            if ($vals.Count -ne $dates.Count) { throw "페트로넷 $key 값 개수($($vals.Count))가 날짜 개수($($dates.Count))와 다릅니다" }
            for ($k = 0; $k -lt $vals.Count; $k++) {
                $v = ConvertTo-Number $vals[$k]
                if ($null -ne $v -and $v -gt 0 -and $dates[$k]) { Set-Point $key $dates[$k] $v; $n++ }
            }
        }
    }
    $n
}

# ── 4. 서울외국환중개 매매기준율 → 원/달러·원/100엔·원/위안 ──────────
function Get-SmbsFx([datetime]$From, [datetime]$To) {
    # 기간별 매매기준율 화면의 차트 자료: <set label='26.12.11' value='816.53' />
    # 처음 받는 계열이거나 출처가 바뀐 계열은 3년치를 받아 이전 값을 통째로 바꿈(출처가 섞이지 않게)
    $n = 0
    foreach ($cur in $SMBS.Keys) {
        $it = $SMBS[$cur]
        $replace = $Store[$it.key].Count -eq 0 -or ($PrevSource[$it.key] -and $PrevSource[$it.key] -ne $SERIES[$it.key].source)
        $f = if ($replace) { $Today.AddDays(-(3 * 365 + 7)) } else { $From }
        $got = New-Object 'System.Collections.Generic.SortedDictionary[string,double]'
        foreach ($c in (Get-DateChunks $f $To 732)) {
            $url = 'http://www.smbs.biz/ExRate/StdExRate_xml.jsp?arr_value={0}_{1}_{2}' -f $cur, $c.From.ToString('yyyy-MM-dd'), $c.To.ToString('yyyy-MM-dd')
            $xml = $EucKr.GetString((Invoke-Http -Uri $url -Referer 'http://www.smbs.biz/ExRate/StdExRate.jsp'))
            $sets = [regex]::Matches($xml, "<set\b[^>]*\blabel='(\d{2})\.(\d{2})\.(\d{2})'[^>]*\bvalue='([\d.,]+)'")
            if ($sets.Count -eq 0) {
                if ($xml -notmatch '<chart') { throw "서울외국환중개 응답이 차트 자료가 아닙니다 ($cur). 화면 구조가 바뀌었거나 접속이 막혔을 수 있습니다" }
                continue                                                                # 이 기간 고시 없음(휴일)
            }
            foreach ($s in $sets) {
                $d = '20{0}-{1}-{2}' -f $s.Groups[1].Value, $s.Groups[2].Value, $s.Groups[3].Value
                if ($d -lt $c.From.ToString('yyyy-MM-dd') -or $d -gt $c.To.ToString('yyyy-MM-dd')) { throw "서울외국환중개 날짜가 기간 밖입니다 ($cur $d)" }
                $v = ConvertTo-Number $s.Groups[4].Value
                if ($null -eq $v -or $v -lt $it.min -or $v -gt $it.max) { throw "서울외국환중개 $cur 값이 이상합니다 ($d = $($s.Groups[4].Value))" }
                $got[$d] = $v
            }
        }
        if ($got.Count -eq 0) { continue }
        if ($replace) { $Store[$it.key].Clear(); $script:Replaced[$it.key] = $true }   # 한 통화를 다 받은 뒤에만 지움
        foreach ($kv in $got.GetEnumerator()) { Set-Point $it.key $kv.Key $kv.Value; $n++ }
    }
    $n
}

# ── 이전 데이터 불러오기 ─────────────────────────────────────────────
$jsonPath = Join-Path $DataDir 'prices.json'
$hadData = $false
if (Test-Path -LiteralPath $jsonPath) {
    try {
        $prev = [IO.File]::ReadAllText($jsonPath, $Utf8) | ConvertFrom-Json
        foreach ($k in $SERIES.Keys) {
            $sr = $prev.series.$k
            if ($sr -and $sr.source) { $PrevSource[$k] = [string]$sr.source }
            if ($sr -and $sr.points) {
                foreach ($p in $sr.points.PSObject.Properties) { $Store[$k][[string]$p.Name] = [double]$p.Value; $hadData = $true }
            }
        }
    } catch {
        Write-Warning "이전 데이터를 읽지 못해 새로 시작합니다: $($_.Exception.Message)"
    }
}

if ($Days -le 0) { $Days = if ($hadData) { 45 } else { 3 * 365 + 7 } }
$From = $Today.AddDays(-$Days)
$To = $Today
Write-Host ("수집 기간: {0} ~ {1} ({2}일) / 이전 데이터: {3}" -f $From.ToString('yyyy-MM-dd'), $To.ToString('yyyy-MM-dd'), $Days, $(if ($hadData) { '있음' } else { '없음' }))

# ── 수집 ────────────────────────────────────────────────────────────
$jobs = @(
    @{ id = 'opinet_station'; label = '오피넷 주유소 판매가격(휘발유·경유)'; run = { Get-OpinetStation $From $To } },
    @{ id = 'opinet_lpg';     label = '오피넷 자동차충전소 판매가격(LPG)';   run = { Get-OpinetLpg $From $To } },
    @{ id = 'petronet_crude'; label = '페트로넷 국제원유가격';               run = { Get-PetronetCrude $From $To } },
    @{ id = 'smbs_fx';        label = '서울외국환중개 매매기준율(달러·엔·위안)'; run = { Get-SmbsFx $From $To } }
)
$status = [ordered]@{}
$failed = 0
foreach ($j in $jobs) {
    $t0 = Get-Date
    try {
        $n = & $j.run
        if ($n -le 0) { throw '받은 값이 없습니다' }
        $status[$j.id] = "성공 · 값 ${n}개"     # $n개 로 쓰면 '개'까지 변수 이름으로 읽힘
        Write-Host ("[성공] {0}: 값 {1}개 ({2:0.0}초)" -f $j.label, $n, ((Get-Date) - $t0).TotalSeconds)
    } catch {
        $failed++
        $msg = $_.Exception.Message -replace '\s+', ' '
        if ($msg.Length -gt 240) { $msg = $msg.Substring(0, 240) }
        $status[$j.id] = "실패 · $msg"
        if ($InActions) { Write-Host "::warning title=$($j.label) 실패::$msg" } else { Write-Host "[실패] $($j.label): $msg" }
    }
}

# ── 정리·저장 ───────────────────────────────────────────────────────
$cutoff = $Today.AddYears(-$KEEP_YEARS).ToString('yyyy-MM-dd')
foreach ($k in $SERIES.Keys) {
    foreach ($d in @($Store[$k].Keys | Where-Object { $_ -lt $cutoff })) { [void]$Store[$k].Remove($d) }
}

function J([string]$s) {
    '"' + ($s -replace '\\', '\\' -replace '"', '\"' -replace "`r", '\r' -replace "`n", '\n' -replace "`t", '\t') + '"'
}

$sb = New-Object Text.StringBuilder
[void]$sb.Append('{"meta":{')
[void]$sb.Append('"updated_at":' + (J $KST.ToString("yyyy-MM-dd'T'HH:mm:ss'+09:00'", $Inv)))
[void]$sb.Append(',"requested":{"from":' + (J $From.ToString('yyyy-MM-dd')) + ',"to":' + (J $To.ToString('yyyy-MM-dd')) + '}')
[void]$sb.Append(',"status":{' + (($status.Keys | ForEach-Object { (J $_) + ':' + (J $status[$_]) }) -join ',') + '}')
[void]$sb.Append(',"sources":[{"name":"오피넷","url":"https://www.opinet.co.kr/"},{"name":"페트로넷","url":"https://www.petronet.co.kr/"},{"name":"서울외국환중개","url":"http://www.smbs.biz/"}]')
[void]$sb.Append(',"order":[' + (($SERIES.Keys | ForEach-Object { J $_ }) -join ',') + ']')
[void]$sb.Append('},"series":{')
$firstSeries = $true
foreach ($k in $SERIES.Keys) {
    if (-not $firstSeries) { [void]$sb.Append(',') }
    $firstSeries = $false
    $m = $SERIES[$k]
    $src = $m.source
    # 출처를 바꾸려 했지만 이번에 새 값을 못 받은 환율은 예전 값·예전 출처를 그대로 둠(다음 실행에서 다시 바꿈)
    $isSmbs = @($SMBS.Values | Where-Object { $_.key -eq $k }).Count -gt 0
    if ($isSmbs -and $PrevSource[$k] -and $PrevSource[$k] -ne $src -and -not $Replaced[$k]) { $src = $PrevSource[$k] }
    [void]$sb.Append((J $k) + ':{"name":' + (J $m.name) + ',"unit":' + (J $m.unit) + ',"group":' + (J $m.group) + ',"source":' + (J $src) + ',"points":{')
    $first = $true
    foreach ($kv in $Store[$k].GetEnumerator()) {
        if (-not $first) { [void]$sb.Append(',') }
        $first = $false
        [void]$sb.Append('"' + $kv.Key + '":' + $kv.Value.ToString('0.##', $Inv))
    }
    [void]$sb.Append('}}')
}
[void]$sb.Append('}}')
$json = $sb.ToString()

if (-not (Test-Path -LiteralPath $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
[IO.File]::WriteAllText($jsonPath, $json, $Utf8)
[IO.File]::WriteAllText((Join-Path $DataDir 'prices.js'), "window.OIL_DATA = $json;`n", $Utf8)

Write-Host ''
Write-Host '계열별 최신값:'
foreach ($k in $SERIES.Keys) {
    $c = $Store[$k].Count
    if ($c) { $lastKey = @($Store[$k].Keys)[$c - 1]; Write-Host ("  {0,-8} {1,6}개  마지막 {2} = {3}" -f $k, $c, $lastKey, $Store[$k][$lastKey]) }
    else { Write-Host ("  {0,-8} 값 없음" -f $k) }
}
Write-Host "저장: $jsonPath ($([Math]::Round($json.Length / 1KB))KB)"

if ($env:GITHUB_STEP_SUMMARY) {
    $lines = @('### 유가 수집 결과', '', '| 출처 | 결과 |', '|---|---|')
    foreach ($j in $jobs) { $lines += "| $($j.label) | $($status[$j.id]) |" }
    [IO.File]::AppendAllText($env:GITHUB_STEP_SUMMARY, ($lines -join "`n") + "`n", $Utf8)
}
if ($env:GITHUB_OUTPUT) { [IO.File]::AppendAllText($env:GITHUB_OUTPUT, "fail_count=$failed`n", $Utf8) }

# 모든 출처가 실패하고 남은 데이터도 없을 때만 오류로 끝냄 (일부 실패는 경고만)
$total = 0; foreach ($k in $SERIES.Keys) { $total += $Store[$k].Count }
if ($failed -eq $jobs.Count -and $total -eq 0) { exit 1 }
exit 0
