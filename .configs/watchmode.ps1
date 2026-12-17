Get-ChildItem "$PSScriptRoot\tsconfig*.json" | ForEach-Object -ThrottleLimit 200 -Parallel {
    tsc -p $_.FullName -w --preserveWatchOutput
}