[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$OutDir, [switch]$Personal)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$package = (Resolve-Path -LiteralPath $OutDir -ErrorAction Stop).ProviderPath
$releases = [IO.Path]::GetDirectoryName($package)
$expected = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\Releases')) + '\'
if (!$package.StartsWith($expected,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected release directory' }
if ((Get-Item -LiteralPath $releases).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked release folder' }
$target = if ($Personal) { Join-Path $releases 'charaAuto-0000-Windows.zip' } else { Join-Path $releases 'SSS.zip' }
$library = 'abdata'
$core = @('app/index.html','app/charaAuto.css','app/charaAuto.js','assets/THIRD_PARTY.txt')
$allowed = @(
    'charaAuto.exe', 'README.md', 'assets/manifest.json',
    "$library/README.md", "$library/plans/layout.json", "$library/plans/requirements-0000.json"
)
$empty = @(
    'UserData/chara/female/', 'UserData/library/sources/', 'UserData/library/records/',
    'UserData/library/assemblies/0000/', 'UserData/library/characters/0000/'
)
$layout = [IO.File]::ReadAllText((Join-Path $package "$library/plans/layout.json")) | ConvertFrom-Json
foreach ($relative in $layout.offlineFolders) {
    if ($relative -notmatch '^[a-z0-9_]+(/[a-z0-9_]+)*$') {throw 'Invalid empty library directory'}
    $empty += "$library/$relative/"
}
$staging = Join-Path $releases ('SSS-' + [Guid]::NewGuid().ToString('N') + '.building')
$encoding = [Text.Encoding]::UTF8
$sha = [Security.Cryptography.SHA256]::Create()
function Get-BinaryDigest([IO.Stream]$fileStream) {
    try { return [BitConverter]::ToString($sha.ComputeHash($fileStream)).Replace('-','').ToLowerInvariant() }
    finally { $fileStream.Dispose() }
}
function Get-AppEntries($manifest) {
    if ($manifest.format -cne 'charaAuto.Library' -or $manifest.version -ne 1) {throw 'Invalid application manifest'}
    $registered = @{}
    foreach ($item in $manifest.files) {
        $name = $item.path
        if ($name -isnot [string] -or $registered.ContainsKey($name) -or
            $item.sha256 -cnotmatch '\A[a-f0-9]{64}\z' -or $item.bytes -le 0) {throw 'Invalid manifest entry'}
        if ($core -cnotcontains $name) {
            if (!$Personal -or $name -cnotmatch '\Aapp/library/[a-f0-9]{64}\.(bin|png)\z' -or
                $name.Substring('app/library/'.Length,64) -cne $item.sha256) {throw "Unexpected application asset $name"}
        }
        $registered.Add($name,$item)
    }
    foreach ($name in $core) {
        if (!$registered.ContainsKey($name)) {throw "Missing application entry $name"}
    }
    return $registered
}
try {
    if ((Get-Item -LiteralPath $package).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Linked app folder'}
    foreach ($relative in @('app','assets','assets/manifest.json')) {
        if ((Get-Item -LiteralPath (Join-Path $package $relative)).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw "Linked input $relative"}
    }
    $manifest = [IO.File]::ReadAllText((Join-Path $package 'assets/manifest.json')) | ConvertFrom-Json
    $registered = Get-AppEntries $manifest
    if ($registered.Count -gt $core.Count -and
        ((Get-Item -LiteralPath (Join-Path $package 'app/library')).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Linked library folder'
    }
    # Never enumerate the app or user directories. Only this build's assets
    # may join the launcher, docs and empty folders in the release archive.
    $allowed += @($manifest.files.path)
    # The model bytes can be inside the application script itself.
    $prefix = 'const __CA_START__=/*CA_FOUNDATION*/null/*CA_END*/;'
    $reader = [IO.File]::OpenText((Join-Path $package 'app/charaAuto.js'))
    try {
        $first = New-Object char[] $prefix.Length
        $n = $reader.ReadBlock($first,0,$prefix.Length)
        if ($n -ne $prefix.Length) { throw 'Incomplete application script' }
        $isEmpty = ([String]::new($first) -ceq $prefix)
    } finally { $reader.Dispose() }
    if (!$Personal -and !$isEmpty) {throw 'Embedded character detected. Use -Personal or build with --empty for SSS.zip.'}
    if ($Personal -and $isEmpty) {throw 'Expected an embedded preset for the personal build.'}
    $zip = [IO.Compression.ZipFile]::Open($staging,[IO.Compression.ZipArchiveMode]::Create,$encoding)
    try {
        foreach ($file in $allowed) {
            $source = Join-Path $package $file
            if ((Get-Item -LiteralPath $source).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw "Linked input $file"}
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$source,("SSS/"+$file),[IO.Compression.CompressionLevel]::Optimal)
        }
        foreach ($d in $empty) { [void]$zip.CreateEntry(("SSS/"+$d)) }
    } finally { $zip.Dispose() }

    $read = [IO.Compression.ZipFile]::OpenRead($staging)
    try {
        if ($read.Entries.Count -ne $allowed.Count + $empty.Count) {throw 'Unexpected release file count'}
        foreach ($file in $allowed) {
            $entry = $read.GetEntry('SSS/'+$file)
            if (!$entry) {throw "Missing $file"}
            $digest = Get-BinaryDigest $entry.Open()
            $actual = Get-BinaryDigest ([IO.File]::OpenRead((Join-Path $package $file)))
            if ($digest -ne $actual) {throw "Mismatch $file"}
            if ($registered.ContainsKey($file)) {
                $record = $registered[$file]
                if ($entry.Length -ne $record.bytes -or $digest -cne $record.sha256) {throw "Manifest mismatch $file"}
            }
        }
        foreach ($d in $empty) {
            if ($read.GetEntry("SSS/"+$d).Length -ne 0) {throw "Expected empty folder $d"}
        }
    } finally { $read.Dispose() }
    if ([IO.File]::Exists($target)) {
        if ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Linked archive'}
        [IO.File]::Replace($staging,$target,[NullString]::Value)
    } else {
        [IO.File]::Move($staging,$target)
    }
    Write-Output ('RELEASE ' + $target)
    Write-Output ('SHA256 ' + (Get-BinaryDigest ([IO.File]::OpenRead($target))))
} finally {
    $sha.Dispose()
    if ([IO.File]::Exists($staging)) { [IO.File]::Delete($staging) }
}
