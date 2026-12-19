param(
    [Parameter(Mandatory = $true)]
    [string] $ComputerName,

    [Parameter(Mandatory = $true)]
    [string] $UserName,

    [SecureString] $Password,

    [int] $Port = 22,

    [Parameter(Mandatory = $true)]
    [string] $RemotePath
)

$ErrorActionPreference = "Stop"

if (-not (Get-Module -ListAvailable -Name Posh-SSH)) {
    Write-Output "Posh-SSH module not found. Installing..."
    $null = Install-Module -Name Posh-SSH -Scope CurrentUser -Force -AllowClobber
}
Import-Module Posh-SSH -ErrorAction Stop

if ($null -eq $Password) {
    $Password = Read-Host -AsSecureString ("Password for {0}@{1}" -f $UserName, $ComputerName)
}

$credential = New-Object System.Management.Automation.PSCredential($UserName, $Password)

$projectRoot = Split-Path -Parent $PSScriptRoot
$normalizedRemoteRoot = $RemotePath.TrimEnd("/")

$files = @()

foreach ($directoryName in @("src", "bin", "public", "apache", "systemd", "config")) {
    $directoryPath = Join-Path $projectRoot $directoryName
    if (Test-Path -LiteralPath $directoryPath) {
        $files += Get-ChildItem -LiteralPath $directoryPath -File -Recurse
    }
}

foreach ($rootFileName in @("README.md", "install-apache-php.sh")) {
    $rootFilePath = Join-Path $projectRoot $rootFileName
    if (Test-Path -LiteralPath $rootFilePath) {
        $files += Get-Item -LiteralPath $rootFilePath
    }
}

$uploadFiles = @()
foreach ($file in $files) {
    $relativePath = [IO.Path]::GetRelativePath($projectRoot, $file.FullName).Replace("\", "/")
    if ($relativePath -ieq "config/config.php") { continue }
    if ($relativePath -match "\.log$") { continue }

    $uploadFiles += [PSCustomObject]@{
        LocalPath = $file.FullName
        RelativePath = $relativePath
        RemoteDirectory = ($normalizedRemoteRoot + "/" + (Split-Path $relativePath -Parent)).Replace("\", "/").TrimEnd("/")
        RemotePath = $normalizedRemoteRoot + "/" + $relativePath
        PreserveIfExists = ($relativePath -match "^config/banned.*\.json$")
    }
}

$sshSession = $null
$sftpSession = $null

try {
    Write-Output ("Connecting to {0}@{1}:{2}..." -f $UserName, $ComputerName, $Port)

    $sshSession = New-SSHSession -ComputerName $ComputerName -Credential $credential -Port $Port -AcceptKey -ErrorAction Stop
    $sftpSession = New-SFTPSession -ComputerName $ComputerName -Credential $credential -Port $Port -AcceptKey -ErrorAction Stop

    $directories = @($normalizedRemoteRoot) + ($uploadFiles | Select-Object -ExpandProperty RemoteDirectory -Unique)
    $mkdirCommand = ($directories | ForEach-Object { "mkdir -p '" + $_ + "'" }) -join " && "
    $mkdirResult = Invoke-SSHCommand -SessionId $sshSession.SessionId -Command ($mkdirCommand + " && mkdir -p '" + $normalizedRemoteRoot + "/var'") -TimeOut 60

    if ($mkdirResult.ExitStatus -ne 0) {
        throw "Remote directory creation failed: $($mkdirResult.Error)"
    }

    foreach ($uploadFile in $uploadFiles) {

        if ($uploadFile.PreserveIfExists) {
            $exists = Test-SFTPPath -SessionId $sftpSession.SessionId -Path $uploadFile.RemotePath
            if ($exists) {
                Write-Output ("Skipping existing config: {0}" -f $uploadFile.RelativePath)
                continue
            }
        }

        Write-Output ("Uploading {0}" -f $uploadFile.RelativePath)
        $null = Set-SFTPItem -SessionId $sftpSession.SessionId -Path $uploadFile.LocalPath -Destination $uploadFile.RemoteDirectory -Force -ErrorAction Stop
    }

    $postCommand = "cd '" + $normalizedRemoteRoot + "' && " +
        "mkdir -p var && " +
        "if [ ! -f config/config.php ]; then cp config/config.sample.php config/config.php; fi && " +
        "sed -i -E 's#(r/52/05/300)[[:space:]]+-t/oimqstunw#\1#g; s#(r/12/-69/165)[[:space:]]+-t/oimqstunw#\1#g; s#ringBufferSize(.*)=>[[:space:]]*[0-9]+#ringBufferSize\1=> 500#g' config/config.php && " +
        "chmod +x bin/aprs-ingest.php install-apache-php.sh && " +
        "(chmod 640 config/config.php 2>/dev/null || true)"

    $postResult = Invoke-SSHCommand -SessionId $sshSession.SessionId -Command $postCommand -TimeOut 60
    if ($postResult.ExitStatus -ne 0) {
        throw "Remote post-deploy step failed: $($postResult.Error)"
    }

    $restartResult = Invoke-SSHCommand -SessionId $sshSession.SessionId -Command "sudo -n systemctl restart genxdev-aprs-ingest" -TimeOut 60
    if ($restartResult.ExitStatus -ne 0) {
        Write-Warning ("Could not restart genxdev-aprs-ingest (passwordless sudo required): " + $restartResult.Error)
    } else {
        Write-Output "Restarted genxdev-aprs-ingest"
    }

    Write-Output ("Deployment completed: {0}:{1}" -f $ComputerName, $normalizedRemoteRoot)
    Write-Output ("Install Apache/PHP: sudo bash {0}/install-apache-php.sh --app-dir {0} --port 8099" -f $normalizedRemoteRoot)

}
finally {
    if ($null -ne $sftpSession) {
        Remove-SFTPSession -SessionId $sftpSession.SessionId -ErrorAction SilentlyContinue | Out-Null
    }
    if ($null -ne $sshSession) {
        Remove-SSHSession -SessionId $sshSession.SessionId -ErrorAction SilentlyContinue | Out-Null
    }
}
