package com.omnimusic.updater

import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale
import java.util.zip.ZipException
import java.util.zip.ZipFile

internal class UpdaterSecurityException(val code: String, message: String) : Exception(message)

internal data class ArchiveValidationFailure(
  val code: String,
  val message: String
)

internal object UpdaterSecurityValidator {
  private val SAFE_APK_NAME_REGEX = Regex("^[a-zA-Z0-9][a-zA-Z0-9._-]*\\.apk$", RegexOption.IGNORE_CASE)
  private val HEX64_REGEX = Regex("^[0-9a-f]{64}$")
  private val DNS_HOST_REGEX = Regex("^[a-z0-9.-]+$")
  private val DNS_LABEL_REGEX = Regex("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
  private val ALPHA_TLD_REGEX = Regex("^[a-z]{2,24}$")
  private val NUMERIC_OR_HEX_LABEL_REGEX = Regex("^(?:0x[0-9a-f]+|0[0-7]+|\\d+)$", RegexOption.IGNORE_CASE)
  private val BLOCKED_SUFFIXES = listOf(
    ".localhost",
    ".local",
    ".localdomain",
    ".internal",
    ".home.arpa",
    ".lan",
    ".corp",
    ".intranet"
  )
  private const val MAX_APK_FILENAME_LENGTH = 128
  private const val MAX_APK_ZIP_ENTRIES = 20_000

  fun sanitizeApkFileName(raw: String): String? {
    val trimmed = raw.trim()
    if (
      trimmed.isEmpty() ||
      trimmed.length > MAX_APK_FILENAME_LENGTH ||
      trimmed.startsWith('.') ||
      trimmed.contains('/') ||
      trimmed.contains('\\') ||
      trimmed.contains("..") ||
      trimmed.contains('\u0000')
    ) {
      return null
    }
    return if (SAFE_APK_NAME_REGEX.matches(trimmed)) trimmed else null
  }

  fun normalizeHexSha256(raw: String): String? {
    val cleaned = raw.trim().replace(":", "").lowercase(Locale.ROOT)
    return if (HEX64_REGEX.matches(cleaned)) cleaned else null
  }

  fun constantTimeEquals(left: String, right: String): Boolean {
    return MessageDigest.isEqual(
      left.toByteArray(StandardCharsets.UTF_8),
      right.toByteArray(StandardCharsets.UTF_8)
    )
  }

  fun isBlockedHost(rawHost: String): Boolean {
    val trimmed = rawHost.trim().lowercase(Locale.ROOT)
    if (
      trimmed.isEmpty() ||
      trimmed.length > 253 ||
      trimmed.startsWith('.') ||
      trimmed.endsWith('.') ||
      trimmed.contains("..") ||
      trimmed.contains(':') ||
      trimmed.startsWith('[') ||
      trimmed.endsWith(']') ||
      !DNS_HOST_REGEX.matches(trimmed)
    ) {
      return true
    }

    if (trimmed == "localhost" || BLOCKED_SUFFIXES.any { trimmed.endsWith(it) }) {
      return true
    }

    val labels = trimmed.split('.')
    if (labels.size < 2) {
      return true
    }
    if (labels.any { it.startsWith("xn--") || !DNS_LABEL_REGEX.matches(it) }) {
      return true
    }
    if (labels.all { NUMERIC_OR_HEX_LABEL_REGEX.matches(it) }) {
      return true
    }
    if (!ALPHA_TLD_REGEX.matches(labels.last())) {
      return true
    }
    return false
  }

  fun isPrivateOrReservedIp(addressBytes: ByteArray): Boolean {
    if (addressBytes.size == 4) {
      val b0 = addressBytes[0].toInt() and 0xFF
      val b1 = addressBytes[1].toInt() and 0xFF
      val b2 = addressBytes[2].toInt() and 0xFF
      return when {
        b0 == 0 -> true // 0.0.0.0/8
        b0 == 10 -> true // 10.0.0.0/8 RFC1918
        b0 == 100 && (b1 and 0xC0) == 64 -> true // 100.64.0.0/10 CGNAT
        b0 == 127 -> true // 127.0.0.0/8 loopback
        b0 == 169 && b1 == 254 -> true // 169.254.0.0/16 link-local & cloud metadata
        b0 == 172 && (b1 and 0xF0) == 16 -> true // 172.16.0.0/12 RFC1918
        b0 == 192 && b1 == 0 && b2 == 0 -> true // 192.0.0.0/24
        b0 == 192 && b1 == 0 && b2 == 2 -> true // 192.0.2.0/24 TEST-NET-1
        b0 == 192 && b1 == 168 -> true // 192.168.0.0/16 RFC1918
        b0 == 198 && (b1 == 18 || b1 == 19) -> true // 198.18.0.0/15 benchmarking
        b0 == 198 && b1 == 51 && b2 == 100 -> true // 198.51.100.0/24 TEST-NET-2
        b0 == 203 && b1 == 0 && b2 == 113 -> true // 203.0.113.0/24 TEST-NET-3
        b0 >= 224 -> true // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
        else -> false
      }
    }

    if (addressBytes.size == 16) {
      val allZero = addressBytes.all { it == 0.toByte() }
      if (allZero) {
        return true // ::
      }
      val isLoopback = addressBytes.sliceArray(0 until 15).all { it == 0.toByte() } &&
        addressBytes[15] == 1.toByte()
      if (isLoopback) {
        return true // ::1
      }
      val isIpv4Mapped = addressBytes.sliceArray(0 until 10).all { it == 0.toByte() } &&
        addressBytes[10] == 0xFF.toByte() &&
        addressBytes[11] == 0xFF.toByte()
      if (isIpv4Mapped) {
        return isPrivateOrReservedIp(addressBytes.sliceArray(12 until 16))
      }
      val isIpv4Compat = addressBytes.sliceArray(0 until 12).all { it == 0.toByte() }
      if (isIpv4Compat) {
        return isPrivateOrReservedIp(addressBytes.sliceArray(12 until 16))
      }

      val b0 = addressBytes[0].toInt() and 0xFF
      val b1 = addressBytes[1].toInt() and 0xFF
      val b2 = addressBytes[2].toInt() and 0xFF
      val b3 = addressBytes[3].toInt() and 0xFF
      if ((b0 and 0xFE) == 0xFC) {
        return true // fc00::/7 unique local
      }
      if (b0 == 0xFE && (b1 and 0xC0) == 0x80) {
        return true // fe80::/10 link-local
      }
      if (b0 == 0xFE && (b1 and 0xC0) == 0xC0) {
        return true // fec0::/10 deprecated site-local
      }
      if (b0 == 0xFF) {
        return true // ff00::/8 multicast
      }
      if (b0 == 0x20 && b1 == 0x01 && b2 == 0x0D && b3 == 0xB8) {
        return true // 2001:db8::/32 documentation
      }
      return false
    }

    return true
  }

  fun validateResolvedAddresses(addresses: Array<InetAddress>) {
    if (addresses.isEmpty()) {
      throw UpdaterSecurityException("DISALLOWED_HOST", "APK host failed DNS resolution.")
    }
    for (address in addresses) {
      if (
        address.isAnyLocalAddress ||
        address.isLoopbackAddress ||
        address.isLinkLocalAddress ||
        address.isSiteLocalAddress ||
        address.isMulticastAddress ||
        isPrivateOrReservedIp(address.address)
      ) {
        throw UpdaterSecurityException(
          "DISALLOWED_HOST",
          "APK host resolved to private or reserved IP address."
        )
      }
    }
  }

  fun validateHttpsTarget(url: URL, allowedHosts: List<String>) {
    val rawString = url.toString()
    if (rawString.length > 2048 || rawString.any { it.code < 0x20 || it.code == 0x7F }) {
      throw UpdaterSecurityException("INSECURE_URL", "URL contains control characters or exceeds length limit.")
    }
    if (!url.protocol.equals("https", ignoreCase = true)) {
      throw UpdaterSecurityException("INSECURE_URL", "Non-HTTPS APK URLs or redirects are rejected.")
    }
    if (!url.userInfo.isNullOrEmpty()) {
      throw UpdaterSecurityException("INSECURE_URL", "Credentials in APK URL are rejected.")
    }
    if (url.port != -1 && url.port != 443) {
      throw UpdaterSecurityException("INSECURE_URL", "Non-standard HTTPS ports are rejected.")
    }
    val host = url.host.lowercase(Locale.ROOT)
    if (isBlockedHost(host)) {
      throw UpdaterSecurityException("DISALLOWED_HOST", "Blocked local, invalid, or IP literal APK host.")
    }
    val normalizedAllowlist = allowedHosts
      .map { it.trim().lowercase(Locale.ROOT) }
      .filter { it.isNotEmpty() && !isBlockedHost(it) }
    if (normalizedAllowlist.isEmpty()) {
      throw UpdaterSecurityException("DISALLOWED_HOST", "APK host allowlist must not be empty.")
    }
    val allowed = normalizedAllowlist.any { candidate ->
      host == candidate || host.endsWith(".$candidate")
    }
    if (!allowed) {
      throw UpdaterSecurityException("DISALLOWED_HOST", "APK host is not on allowlist.")
    }
  }

  fun validateApkZipEntries(apkFile: File): ArchiveValidationFailure? {
    try {
      ZipFile(apkFile).use { zip ->
        val seenEntries = HashSet<String>()
        var hasAndroidManifest = false
        var entryCount = 0
        val entries = zip.entries()

        while (entries.hasMoreElements()) {
          val entry = entries.nextElement()
          entryCount += 1
          if (entryCount > MAX_APK_ZIP_ENTRIES) {
            return ArchiveValidationFailure("INVALID_APK_ARCHIVE", "APK archive contains excessive ZIP entries.")
          }

          val name = entry.name
          if (
            name.isEmpty() ||
            name.startsWith('/') ||
            name.contains('\\') ||
            name.contains('\u0000') ||
            name.any { it.code < 0x20 || it.code == 0x7F } ||
            name.split('/').any { it == ".." }
          ) {
            return ArchiveValidationFailure("INVALID_APK_ARCHIVE", "APK contains unsafe Zip Slip entry path.")
          }

          if (!seenEntries.add(name)) {
            return ArchiveValidationFailure("INVALID_APK_ARCHIVE", "APK contains duplicate ZIP entry.")
          }

          if (name == "AndroidManifest.xml") {
            hasAndroidManifest = true
          }
        }

        if (entryCount == 0 || !hasAndroidManifest) {
          return ArchiveValidationFailure("INVALID_APK_ARCHIVE", "APK is missing AndroidManifest.xml.")
        }
      }
      return null
    } catch (_: ZipException) {
      return ArchiveValidationFailure("INVALID_APK_ARCHIVE", "Downloaded file is not a valid ZIP/APK archive.")
    } catch (_: IOException) {
      return ArchiveValidationFailure("INVALID_APK_ARCHIVE", "Failed to read downloaded APK archive.")
    }
  }

  fun validateArchiveMetadata(
    archivePackageName: String?,
    expectedPackageName: String,
    installedPackageName: String,
    archiveVersionCode: Long,
    expectedVersionCode: Long,
    expectedMinVersionCode: Long,
    installedVersionCode: Long,
    archiveCerts: List<String>,
    expectedCertSha256: String,
    installedCerts: List<String>
  ): ArchiveValidationFailure? {
    if (archivePackageName.isNullOrBlank() || archivePackageName != expectedPackageName || archivePackageName != installedPackageName) {
      return ArchiveValidationFailure("PACKAGE_MISMATCH", "APK package name mismatch.")
    }
    if (expectedVersionCode <= 0L || expectedMinVersionCode <= 0L || expectedMinVersionCode > expectedVersionCode) {
      return ArchiveValidationFailure("INVALID_MANIFEST", "Invalid expected versionCode constraints.")
    }
    if (archiveVersionCode != expectedVersionCode) {
      return ArchiveValidationFailure("INVALID_APK_ARCHIVE", "APK versionCode does not match manifest versionCode.")
    }
    if (archiveVersionCode < expectedMinVersionCode || archiveVersionCode <= installedVersionCode) {
      return ArchiveValidationFailure("DOWNGRADE_REJECTED", "APK versionCode is not newer than installed build.")
    }
    if (archiveCerts.isEmpty() || !archiveCerts.all { constantTimeEquals(it, expectedCertSha256) }) {
      return ArchiveValidationFailure("CERTIFICATE_MISMATCH", "APK signing certificate does not match expected fingerprint.")
    }
    if (installedCerts.isNotEmpty() && !archiveCerts.all { cert -> installedCerts.any { constantTimeEquals(it, cert) } }) {
      return ArchiveValidationFailure("CERTIFICATE_MISMATCH", "APK signing certificate does not match installed app signer.")
    }
    return null
  }
}
