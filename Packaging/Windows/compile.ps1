[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string] $OutDir,
    [switch] $CheckOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$compiler = @('Framework64', 'Framework') | ForEach-Object {
    Join-Path $env:WINDIR "Microsoft.NET\$_\v4.0.30319\csc.exe"
} | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $compiler) {
    throw 'The Windows .NET Framework 4.x compiler (csc.exe) was not found.'
}

$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir)
$target = Join-Path $output 'charaAuto.exe'
$source = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\SSS\Core\Platform\Windows'))
foreach ($name in @('Launcher.cs', 'Catalog.cs')) {
    if (!(Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) { throw "Missing $name" }
}
if ($CheckOnly) {
    # Compile as an in-memory library. Do not create a launcher or release directory.
    $provider = New-Object Microsoft.CSharp.CSharpCodeProvider
    $settings = New-Object System.CodeDom.Compiler.CompilerParameters
    $settings.GenerateInMemory = $true
    $settings.CompilerOptions = '/codepage:65001 /target:library /warn:4'
    $settings.ReferencedAssemblies.AddRange([string[]]@(
        'System.dll','System.Core.dll','System.Web.Extensions.dll',
        'System.Drawing.dll','System.Windows.Forms.dll'
    ))
    try {
        $result = $provider.CompileAssemblyFromFile($settings,[string[]]@(
            (Join-Path $source 'Launcher.cs'), (Join-Path $source 'Catalog.cs')
        ))
        if ($result.Errors.HasErrors) { throw ($result.Errors -join [Environment]::NewLine) }
    } finally { $provider.Dispose() }
    $issues = $null
    [void][Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'release.ps1'),[ref]$null,[ref]$issues)
    if ($issues) { throw ($issues -join [Environment]::NewLine) }
    Write-Output 'OK Windows launcher and release script'
    return
}
[void][System.IO.Directory]::CreateDirectory($output)
$options = @(
    '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/debug-',
    '/codepage:65001', '/utf8output', '/warn:4',
    '/reference:System.dll,System.Core.dll,System.Web.Extensions.dll,System.Drawing.dll,System.Windows.Forms.dll',
    "/out:$target", (Join-Path $source 'Launcher.cs'), (Join-Path $source 'Catalog.cs')
)
& $compiler @options
if ($LASTEXITCODE -ne 0) {
    throw "Failed to compile charaAuto.exe (csc exit $LASTEXITCODE)."
}
Write-Output $target
