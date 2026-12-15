[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$directory = Join-Path (Split-Path -Parent $PSScriptRoot) 'secrets'
if (-not (Test-Path -LiteralPath $directory)) { throw 'Secret directory does not exist.' }
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$principals = @($identity, [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))
$paths = @(Get-Item -LiteralPath $directory) + @(Get-ChildItem -LiteralPath $directory -Force -File)
foreach ($item in $paths) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing secret reparse point.' }
    $acl = Get-Acl -LiteralPath $item.FullName
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($rule in @($acl.Access)) { [void]$acl.RemoveAccessRuleSpecific($rule) }
    foreach ($principal in $principals) {
        if ($item.PSIsContainer) {
            $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($principal, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        } else {
            $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($principal, 'FullControl', 'Allow')
        }
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $item.FullName -AclObject $acl
}
Write-Output 'Secret ACLs restricted to current user, SYSTEM and Administrators.'
