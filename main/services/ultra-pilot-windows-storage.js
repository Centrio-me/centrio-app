const { execFile } = require('node:child_process')
const path = require('node:path')

// Use the system Windows PowerShell for the private Windows pilot. Neither
// PATH nor any user-provided executable or argument is consulted.
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const MAX_CIPHERTEXT_BYTES = 16 * 1024
const MAX_PLAINTEXT_BYTES = 8 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const unprotect = Buffer.from(`
  $ErrorActionPreference = 'Stop'
  try {
    Add-Type -AssemblyName System.Security
    $cipher = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
    $clear = [System.Security.Cryptography.ProtectedData]::Unprotect($cipher, $null, $scope)
    if ($clear.Length -lt 1 -or $clear.Length -gt ${MAX_PLAINTEXT_BYTES}) { exit 1 }
    [Console]::Out.Write([Convert]::ToBase64String($clear))
  } catch { exit 1 }
`, 'utf16le').toString('base64')

function createUltraPilotWindowsStorage({ runFile = execFile, platform = process.platform } = {}) {
    const isEncryptionAvailable = () => platform === 'win32'

    async function decryptString(encrypted) {
        try {
            if (!isEncryptionAvailable() || !Buffer.isBuffer(encrypted) ||
                encrypted.length === 0 || encrypted.length > MAX_CIPHERTEXT_BYTES) throw new Error()

            const output = await new Promise((resolve, reject) => {
                const child = runFile(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', unprotect], {
                    cwd: path.win32.dirname(POWERSHELL), encoding: 'utf8', windowsHide: true, shell: false,
                    timeout: 5000, maxBuffer: MAX_CIPHERTEXT_BYTES
                }, (error, stdout) => error ? reject(error) : resolve(stdout))
                child.stdin.once('error', reject)
                child.stdin.end(encrypted.toString('base64'))
            })
            if (typeof output !== 'string' || !output || output.length > Math.ceil(MAX_PLAINTEXT_BYTES / 3) * 4) throw new Error()
            const clear = Buffer.from(output, 'base64')
            if (!clear.length || clear.length > MAX_PLAINTEXT_BYTES || clear.toString('base64') !== output) throw new Error()
            return decoder.decode(clear)
        } catch { throw new Error('Pilot decryption unavailable') }
    }

    return { isEncryptionAvailable, decryptString }
}

module.exports = { createUltraPilotWindowsStorage }
