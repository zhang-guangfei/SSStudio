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
$allowed = @(
    'charaAuto.exe', 'README.md',
    'app/index.html', 'app/charaAuto.css', 'app/charaAuto.js',
    'assets/manifest.json', 'assets/THIRD_PARTY.txt',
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
try {
    if ((Get-Item -LiteralPath $package).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Linked app folder'}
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
