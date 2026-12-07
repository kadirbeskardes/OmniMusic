package com.omnimusic.extractor

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.time.format.DateTimeFormatter
import java.util.Locale

class ExtractorSecurityException(
  val code: String,
  override val message: String
) : Exception(message)

object ExtractorSecurityValidator {
  private const val MAX_URL_LENGTH = 4096
  private val DNS_HOST_REGEX = Regex("^[a-z0-9.-]+$")
  private val DNS_LABEL_REGEX = Regex("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
  private val ALPHA_TLD_REGEX = Regex("^[a-z]{2,24}$")
  private val NUMERIC_OR_HEX_REGEX = Regex("^(?:0x[0-9a-f]+|0[0-7]+|\\d+)$", RegexOption.IGNORE_CASE)
  private val CONTROL_CHARS_REGEX = Regex("[\\u0000-\\u001f\\u007f]")
  private val UNIX_SECONDS_REGEX = Regex("^\\d{10,13}$")
  private val DAILYMOTION_AUTH_EPOCH_REGEX = Regex("^(\\d{10})-")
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

  fun validateHttpsUrl(rawUrl: String, allowedHosts: Collection<String>? = null): URI {
    val trimmed = rawUrl.trim()
    if (trimmed.isEmpty()) {
      throw ExtractorSecurityException("EMPTY_URL", "URL cannot be empty.")
    }
    if (trimmed.length > MAX_URL_LENGTH || CONTROL_CHARS_REGEX.containsMatchIn(trimmed) || trimmed.contains('\\')) {
      throw ExtractorSecurityException("INVALID_URL", "URL contains invalid characters or exceeds limit.")
    }

    val uri = try {
      URI(trimmed)
    } catch (_: Exception) {
      throw ExtractorSecurityException("INVALID_URL", "Malformed URL.")
    }

    if (!"https".equals(uri.scheme, ignoreCase = true)) {
      throw ExtractorSecurityException("INSECURE_URL", "Only HTTPS URLs are permitted.")
    }
    if (!uri.rawUserInfo.isNullOrEmpty()) {
      throw ExtractorSecurityException("INSECURE_URL", "Embedded credentials in URLs are rejected.")
    }
    if (uri.port != -1 && uri.port != 443) {
      throw ExtractorSecurityException("INSECURE_URL", "Only standard HTTPS port 443 is permitted.")
    }

    val host = uri.host?.trim()?.lowercase(Locale.ROOT)
      ?: throw ExtractorSecurityException("INVALID_URL", "Missing host in URL.")

    if (isBlockedHostname(host)) {
      throw ExtractorSecurityException("BLOCKED_HOST", "Blocked local, private, or IP host: $host")
    }

    if (!allowedHosts.isNullOrEmpty() && !isHostAllowed(host, allowedHosts)) {
      throw ExtractorSecurityException("BLOCKED_HOST", "Host is outside expected allowlist: $host")
    }

    return uri
  }

  fun isBlockedHostname(rawHost: String): Boolean {
    val host = rawHost.trim().lowercase(Locale.ROOT)
    if (
      host.isEmpty() ||
      host.length > 253 ||
      host.startsWith('.') ||
      host.endsWith('.') ||
      host.contains("..") ||
      host.contains(':') ||
      host.startsWith('[') ||
      host.endsWith(']') ||
      !DNS_HOST_REGEX.matches(host)
    ) {
      return true
    }
    if (host == "localhost" || BLOCKED_SUFFIXES.any { host.endsWith(it) }) {
      return true
    }
    val labels = host.split('.')
    if (labels.size < 2) {
      return true
    }
    if (labels.any { it.startsWith("xn--") || !DNS_LABEL_REGEX.matches(it) }) {
      return true
    }
    if (labels.all { NUMERIC_OR_HEX_REGEX.matches(it) }) {
      return true
    }
    val tld = labels.last()
    return !ALPHA_TLD_REGEX.matches(tld)
  }

  fun isHostAllowed(hostname: String, allowedHosts: Collection<String>): Boolean {
    val normalized = hostname.trim().lowercase(Locale.ROOT)
    return allowedHosts.any { candidate ->
      val target = candidate.trim().lowercase(Locale.ROOT)
      target.isNotEmpty() && (normalized == target || normalized.endsWith(".$target"))
    }
  }

  fun validateResolvedAddresses(addresses: List<InetAddress>): List<InetAddress> {
    if (addresses.isEmpty()) {
      throw ExtractorSecurityException("BLOCKED_HOST", "DNS resolution returned no addresses.")
    }
    for (addr in addresses) {
      if (isRestrictedIpAddress(addr)) {
        throw ExtractorSecurityException("BLOCKED_HOST", "Blocked non-public resolved IP address.")
      }
    }
    return addresses
  }

  fun isRestrictedIpAddress(address: InetAddress): Boolean {
    if (
      address.isAnyLocalAddress ||
      address.isLoopbackAddress ||
      address.isLinkLocalAddress ||
      address.isSiteLocalAddress ||
      address.isMulticastAddress
    ) {
      return true
    }

    val bytes = address.address
    if (address is Inet4Address && bytes.size == 4) {
      return isRestrictedIpv4Bytes(bytes)
    }

    if (address is Inet6Address && bytes.size == 16) {
      val firstByte = bytes[0].toInt() and 0xFF
      // Unique local fc00::/7
      if ((firstByte and 0xFE) == 0xFC) {
        return true
      }
      // IPv4-mapped IPv6 ::ffff:a.b.c.d
      val isIpv4Mapped = (0 until 10).all { bytes[it].toInt() == 0 } &&
        (bytes[10].toInt() and 0xFF) == 0xFF &&
        (bytes[11].toInt() and 0xFF) == 0xFF
      if (isIpv4Mapped) {
        val v4 = byteArrayOf(bytes[12], bytes[13], bytes[14], bytes[15])
        return isRestrictedIpv4Bytes(v4)
      }
    }

    return false
  }

  private fun isRestrictedIpv4Bytes(bytes: ByteArray): Boolean {
    val b0 = bytes[0].toInt() and 0xFF
    val b1 = bytes[1].toInt() and 0xFF
    val b2 = bytes[2].toInt() and 0xFF
    return when {
      b0 == 0 -> true // 0.0.0.0/8
      b0 == 10 -> true // 10.0.0.0/8
      b0 == 100 && b1 in 64..127 -> true // 100.64.0.0/10 CGNAT
      b0 == 127 -> true // 127.0.0.0/8
      b0 == 169 && b1 == 254 -> true // 169.254.0.0/16 link-local / cloud metadata
      b0 == 172 && b1 in 16..31 -> true // 172.16.0.0/12
      b0 == 192 && b1 == 0 && b2 == 0 -> true // 192.0.0.0/24
      b0 == 192 && b1 == 168 -> true // 192.168.0.0/16
      b0 == 198 && b1 in 18..19 -> true // 198.18.0.0/15 benchmark
      b0 >= 224 -> true // multicast & reserved
      else -> false
    }
  }

  fun sanitizeMetadataText(raw: String?, maxLength: Int = 200): String? {
    if (raw.isNullOrBlank()) {
      return null
    }
    val cleaned = raw
      .replace(CONTROL_CHARS_REGEX, " ")
      .replace(Regex("\\s+"), " ")
      .trim()
      .take(maxLength)
    return cleaned.ifEmpty { null }
  }

  fun extractExpiryIsoFromUrl(rawUrl: String): String? {
    val uri = try {
      URI(rawUrl)
    } catch (_: Exception) {
      return null
    }
    val rawQuery = uri.rawQuery ?: return null
    val params = parseQueryParams(rawQuery)

    val directKeys = listOf("expire", "expires", "exp", "e")
    for (key in directKeys) {
      val value = params[key] ?: continue
      val epochMs = parseEpochMillis(value)
      if (epochMs != null) {
        return DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(epochMs))
      }
    }

    // Dailymotion CDN manifests encode expiry as auth=<unix_seconds>-...
    val authParam = params["auth"]
    if (authParam != null) {
      val match = DAILYMOTION_AUTH_EPOCH_REGEX.find(authParam)
      val seconds = match?.groupValues?.getOrNull(1)?.toLongOrNull()
      if (seconds != null && seconds > 1_500_000_000L) {
        return DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochSecond(seconds))
      }
    }

    return null
  }

  private fun parseQueryParams(rawQuery: String): Map<String, String> {
    val map = mutableMapOf<String, String>()
    for (pair in rawQuery.split('&')) {
      if (pair.isEmpty()) continue
      val idx = pair.indexOf('=')
      if (idx <= 0) continue
      val key = URLDecoder.decode(pair.substring(0, idx), StandardCharsets.UTF_8.name())
        .trim()
        .lowercase(Locale.ROOT)
      val value = URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.UTF_8.name()).trim()
      if (key.isNotEmpty() && !map.containsKey(key)) {
        map[key] = value
      }
    }
    return map
  }

  private fun parseEpochMillis(raw: String): Long? {
    if (!UNIX_SECONDS_REGEX.matches(raw)) {
      return null
    }
    val parsed = raw.toLongOrNull() ?: return null
    val millis = if (raw.length >= 13) parsed else parsed * 1000L
    // Sanity bounds: between 2020-01-01 and 2100-01-01
    return if (millis in 1_577_836_800_000L..4_102_444_800_000L) millis else null
  }
}
