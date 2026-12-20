# SSH_ASKPASS helper: answers OpenSSH password/passphrase prompts from a
# DPAPI-encrypted deployment secret.
# Environment: REPEATERS_SSH_ASKPASS_SECRET_FILE = path to the .dpapi secret file.
param(
    [Parameter(Position = 0)]
    [AllowEmptyString()]
    [string]$Prompt = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'

function Write-Failure {
    param([Parameter(Mandatory)][string]$Message)

    [Console]::Error.WriteLine($Message)
    exit 1
}

try {
    if ([string]::IsNullOrWhiteSpace($Prompt)) {
        Write-Failure 'SSH askpass: missing prompt.'
    }

    $normalizedPrompt = $Prompt.Trim()
    if ($normalizedPrompt -match '(?i)(yes/no|continue connecting|fingerprint|type .yes.)') {
        Write-Failure 'SSH askpass: host-key confirmation prompts are not answered automatically.'
    }
    if ($normalizedPrompt -notmatch '(?i)(password|passphrase)') {
        Write-Failure ("SSH askpass: unsupported prompt: {0}" -f $normalizedPrompt)
    }

    $secretFile = [string]$env:REPEATERS_SSH_ASKPASS_SECRET_FILE
    if ([string]::IsNullOrWhiteSpace($secretFile)) {
        Write-Failure 'SSH askpass: REPEATERS_SSH_ASKPASS_SECRET_FILE is not set.'
    }
    if (-not (Test-Path -LiteralPath $secretFile -PathType Leaf)) {
        Write-Failure 'SSH askpass: secret file not found.'
    }

    $raw = [System.IO.File]::ReadAllText($secretFile).Trim()
    if ([string]::IsNullOrWhiteSpace($raw)) {
        Write-Failure 'SSH askpass: secret file is empty.'
    }

    $secure = ConvertTo-SecureString -String $raw -ErrorAction Stop
    $credential = [System.Management.Automation.PSCredential]::new('secret', $secure)
    $plain = $credential.GetNetworkCredential().Password
    if ([string]::IsNullOrEmpty($plain)) {
        Write-Failure 'SSH askpass: secret is empty.'
    }

    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    [Console]::Out.WriteLine($plain)
    exit 0
}
catch {
    [Console]::Error.WriteLine(('SSH askpass: {0}' -f $_.Exception.Message))
    exit 1
}
