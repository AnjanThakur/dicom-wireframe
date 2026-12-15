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
    # Construct a DACL-only descriptor: round-tripping Get-Acl can ask
    # Set-Acl to rewrite audit metadata and require SeSecurityPrivilege.
    if ($item.PSIsContainer) {
        $acl = [System.Security.AccessControl.DirectorySecurity]::new()
    } else {
        $acl = [System.Security.AccessControl.FileSecurity]::new()
    }
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($principal in $principals) {
        if ($item.PSIsContainer) {
            $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($principal, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        } else {
            $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($principal, 'FullControl', 'Allow')
        }
        $acl.AddAccessRule($rule)
    }
    [System.IO.FileSystemAclExtensions]::SetAccessControl($item, $acl)
}
Write-Output 'Secret ACLs restricted to current user, SYSTEM and Administrators.'
