function Get-RandomString {
    param (
        [int]$Length = 10
    )
    if (-not $global:rand) {
        $global:rand = [System.Random]::new()
    }
    $chars = "abcdefghijklmnopqrstuvwxyz0123456789"
    $sb = [System.Text.StringBuilder]::new($Length)
    for ($i = 0; $i -lt $Length; $i++) {
        [void]$sb.Append($chars[$global:rand.Next(0, $chars.Length)])
    }
    return $sb.ToString()
}

function ConvertTo-ObfuscatedArray {
    param (
        [AllowEmptyString()]
        [string]$Text
    )
    if ([string]::IsNullOrEmpty($Text)) {
        return "[]"
    }
    if (-not $global:rand) {
        $global:rand = [System.Random]::new()
    }

    $padChars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    $charArray = $Text.ToCharArray()
    [Array]::Reverse($charArray)

    $items = New-Object System.Collections.Generic.List[string]
    foreach ($ch in $charArray) {
        $escapedFirst = switch ($ch) {
            '\' { '\\' }
            '"' { '\"' }
            "`n" { '\n' }
            "`r" { '\r' }
            "`t" { '\t' }
            default { "$ch" }
        }

        $padLen = $global:rand.Next(5, 10)
        $sb = [System.Text.StringBuilder]::new($padLen + 2)
        [void]$sb.Append($escapedFirst)
        for ($p = 0; $p -lt $padLen; $p++) {
            [void]$sb.Append($padChars[$global:rand.Next(0, $padChars.Length)])
        }
        $items.Add('"' + $sb.ToString() + '"')
    }

    return "[" + ($items -join ",") + "]"
}

function Get-Pbkdf2Sha256Fallback {
    param (
        [byte[]]$PasswordBytes,
        [byte[]]$Salt,
        [int]$Iterations = 100000,
        [int]$DerivedKeyLength = 64
    )
    $hmac = [System.Security.Cryptography.HMACSHA256]::new($PasswordBytes)
    $blockCount = [Math]::Ceiling($DerivedKeyLength / 32)
    $output = New-Object byte[] ($blockCount * 32)

    for ($i = 1; $i -le $blockCount; $i++) {
        $blockIndex = [byte[]]@(
            [byte](($i -shr 24) -band 0xFF),
            [byte](($i -shr 16) -band 0xFF),
            [byte](($i -shr 8) -band 0xFF),
            [byte]($i -band 0xFF)
        )
        $saltAndIndex = New-Object byte[] ($Salt.Length + 4)
        [Buffer]::BlockCopy($Salt, 0, $saltAndIndex, 0, $Salt.Length)
        [Buffer]::BlockCopy($blockIndex, 0, $saltAndIndex, $Salt.Length, 4)

        $u = $hmac.ComputeHash($saltAndIndex)
        $t = [byte[]]$u.Clone()

        for ($j = 2; $j -le $Iterations; $j++) {
            $u = $hmac.ComputeHash($u)
            for ($k = 0; $k -lt 32; $k++) {
                $t[$k] = $t[$k] -bxor $u[$k]
            }
        }
        [Buffer]::BlockCopy($t, 0, $output, ($i - 1) * 32, 32)
    }

    $hmac.Dispose()
    $finalKey = New-Object byte[] $DerivedKeyLength
    [Buffer]::BlockCopy($output, 0, $finalKey, 0, $DerivedKeyLength)
    return $finalKey
}

function Protect-PortfolioVault {
    param (
        [string]$PlainText,
        [string]$Password,
        [int]$Iterations = 100000
    )

    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $salt = New-Object byte[] 16
    $iv   = New-Object byte[] 16
    $rng.GetBytes($salt)
    $rng.GetBytes($iv)
    $rng.Dispose()

    $passBytes = [System.Text.Encoding]::UTF8.GetBytes($Password)

    try {
        $pbkdf2 = [System.Security.Cryptography.Rfc2898DeriveBytes]::new(
            $passBytes, $salt, $Iterations, [System.Security.Cryptography.HashAlgorithmName]::SHA256
        )
        $derivedKey = $pbkdf2.GetBytes(64)
        $pbkdf2.Dispose()
    } catch {
        $derivedKey = Get-Pbkdf2Sha256Fallback -PasswordBytes $passBytes -Salt $salt -Iterations $Iterations -DerivedKeyLength 64
    }

    $encKey = New-Object byte[] 32
    $macKey = New-Object byte[] 32
    [Buffer]::BlockCopy($derivedKey, 0, $encKey, 0, 32)
    [Buffer]::BlockCopy($derivedKey, 32, $macKey, 0, 32)

    $plainBytes = [System.Text.Encoding]::UTF8.GetBytes($PlainText)
    $aes = [System.Security.Cryptography.Aes]::Create()
    $aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
    $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
    $aes.KeySize = 256
    $aes.Key = $encKey
    $aes.IV = $iv

    $encryptor = $aes.CreateEncryptor()
    $cipherBytes = $encryptor.TransformFinalBlock($plainBytes, 0, $plainBytes.Length)
    $encryptor.Dispose()
    $aes.Dispose()

    $hmac = [System.Security.Cryptography.HMACSHA256]::new($macKey)
    $macInput = New-Object byte[] ($salt.Length + $iv.Length + $cipherBytes.Length)
    [Buffer]::BlockCopy($salt, 0, $macInput, 0, $salt.Length)
    [Buffer]::BlockCopy($iv, 0, $macInput, $salt.Length, $iv.Length)
    [Buffer]::BlockCopy($cipherBytes, 0, $macInput, $salt.Length + $iv.Length, $cipherBytes.Length)
    $macBytes = $hmac.ComputeHash($macInput)
    $hmac.Dispose()

    $saltB64 = [Convert]::ToBase64String($salt)
    $ivB64   = [Convert]::ToBase64String($iv)
    $macB64  = [Convert]::ToBase64String($macBytes)
    $ctB64   = [Convert]::ToBase64String($cipherBytes)

    return @"
const _encryptedVault = {
  v: 1,
  iter: $Iterations,
  salt: "$saltB64",
  iv: "$ivB64",
  mac: "$macB64",
  ct: "$ctB64"
};
"@
}