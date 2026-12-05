param(
    [Parameter(Mandatory, Position=0)][string]$Command,
    [Parameter(ValueFromRemainingArguments)][string[]]$CommandArguments
)
$ErrorActionPreference = 'Stop'
$lock = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../.cache/build.lock'))
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($lock)) | Out-Null
$handle = $null
while ($null -eq $handle) {
    try {
        # The kernel closes the handle and removes this job's lock on process exit.
        $handle = [IO.FileStream]::new($lock, [IO.FileMode]::CreateNew, [IO.FileAccess]::ReadWrite,
            [IO.FileShare]::None, 1, [IO.FileOptions]::DeleteOnClose)
    } catch [IO.IOException] {
        if ($_.Exception.HResult -notin @(-2147024816,-2147024713,-2147024864)) { throw }
        Start-Sleep -Seconds 1
    }
}
try {
    & $Command @CommandArguments
    $code = $LASTEXITCODE
} finally {
    $handle.Dispose()
}
exit $code
