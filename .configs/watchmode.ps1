$configs = @(
    (Join-Path $PSScriptRoot '..\projects\repeaters\src\typescript\tsconfig.json'),
    (Join-Path $PSScriptRoot '..\projects\repeaters\src\serviceworker\tsconfig.json'),
    (Join-Path $PSScriptRoot '..\projects\repeaters\src\apiworker\tsconfig.json')
) | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf }

$configs | ForEach-Object -ThrottleLimit 200 -Parallel {
    tsc --noEmit --pretty false -p $_ -w --preserveWatchOutput
}
