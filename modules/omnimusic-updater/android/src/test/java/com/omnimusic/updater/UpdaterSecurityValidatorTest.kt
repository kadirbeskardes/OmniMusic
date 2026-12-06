package com.omnimusic.updater

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.InetAddress
import java.net.URL
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class UpdaterSecurityValidatorTest {
  @get:Rule
  val tempFolder = TemporaryFolder()

  private val validCert = "a".repeat(64)
  private val otherCert = "b".repeat(64)
  private val allowlist = listOf("github.com", "objects.githubusercontent.com")

  @Test
  fun acceptsSafeApkFileNamesAndRejectsTraversal() {
    assertEquals("OmniMusic-1.0.1.apk", UpdaterSecurityValidator.sanitizeApkFileName("OmniMusic-1.0.1.apk"))
    assertNull(UpdaterSecurityValidator.sanitizeApkFileName(".hidden.apk"))
    assertNull(UpdaterSecurityValidator.sanitizeApkFileName("../OmniMusic.apk"))
    assertNull(UpdaterSecurityValidator.sanitizeApkFileName("subdir/OmniMusic.apk"))
    assertNull(UpdaterSecurityValidator.sanitizeApkFileName("subdir\\OmniMusic.apk"))
    assertNull(UpdaterSecurityValidator.sanitizeApkFileName("OmniMusic.zip"))
    assertNull(UpdaterSecurityValidator.sanitizeApkFileName("bad\u0000.apk"))
    assertNull(UpdaterSecurityValidator.sanitizeApkFileName("${"a".repeat(130)}.apk"))
  }

  @Test
  fun normalizesSha256HexAndPerformsConstantTimeComparison() {
    val colonHex = ("AA:").repeat(31) + "AA"
    assertEquals(validCert, UpdaterSecurityValidator.normalizeHexSha256(colonHex))
    assertNull(UpdaterSecurityValidator.normalizeHexSha256("not-hex"))
    assertNull(UpdaterSecurityValidator.normalizeHexSha256("a".repeat(63)))
    assertTrue(UpdaterSecurityValidator.constantTimeEquals(validCert, validCert))
    assertFalse(UpdaterSecurityValidator.constantTimeEquals(validCert, otherCert))
  }

  @Test
  fun enforcesStrictHttpsAllowlistAndBlocksSsrfAndParserDifferentials() {
    UpdaterSecurityValidator.validateHttpsTarget(
      URL("https://github.com/kadirbeskardes/OmniMusic/releases/download/v1.0.1/OmniMusic.apk"),
      allowlist
    )
    UpdaterSecurityValidator.validateHttpsTarget(
      URL("https://release-assets.objects.githubusercontent.com:443/asset.apk"),
      allowlist
    )

    val rejectedCases = listOf(
      Pair("http://github.com/app.apk", "INSECURE_URL"),
      Pair("https://user:pass@github.com/app.apk", "INSECURE_URL"),
      Pair("https://github.com:8443/app.apk", "INSECURE_URL"),
      Pair("https://localhost/app.apk", "DISALLOWED_HOST"),
      Pair("https://sub.localhost/app.apk", "DISALLOWED_HOST"),
      Pair("https://printer.local/app.apk", "DISALLOWED_HOST"),
      Pair("https://service.localdomain/app.apk", "DISALLOWED_HOST"),
      Pair("https://router.lan/app.apk", "DISALLOWED_HOST"),
      Pair("https://internal.corp/app.apk", "DISALLOWED_HOST"),
      Pair("https://127.0.0.1/app.apk", "DISALLOWED_HOST"),
      Pair("https://127.1/app.apk", "DISALLOWED_HOST"),
      Pair("https://0177.0.0.1/app.apk", "DISALLOWED_HOST"),
      Pair("https://0x7f.0.0.1/app.apk", "DISALLOWED_HOST"),
      Pair("https://0x7f000001/app.apk", "DISALLOWED_HOST"),
      Pair("https://2130706433/app.apk", "DISALLOWED_HOST"),
      Pair("https://169.254.169.254/latest/meta-data", "DISALLOWED_HOST"),
      Pair("https://[::1]/app.apk", "DISALLOWED_HOST"),
      Pair("https://github.com./app.apk", "DISALLOWED_HOST"),
      Pair("https://github..com/app.apk", "DISALLOWED_HOST"),
      Pair("https://evilgithub.com/app.apk", "DISALLOWED_HOST"),
      Pair("https://evil.example.com/app.apk", "DISALLOWED_HOST")
    )

    for ((rawUrl, expectedCode) in rejectedCases) {
      var thrown: UpdaterSecurityException? = null
      try {
        UpdaterSecurityValidator.validateHttpsTarget(URL(rawUrl), allowlist)
      } catch (e: UpdaterSecurityException) {
        thrown = e
      }
      assertNotNull("Expected rejection for $rawUrl", thrown)
      assertEquals("Unexpected error code for $rawUrl", expectedCode, thrown?.code)
    }

    assertTrue(UpdaterSecurityValidator.isBlockedHost("g\u0456thub.com"))

    // Fail closed when allowlist is empty
    var emptyAllowlistError: UpdaterSecurityException? = null
    try {
      UpdaterSecurityValidator.validateHttpsTarget(URL("https://github.com/app.apk"), emptyList())
    } catch (e: UpdaterSecurityException) {
      emptyAllowlistError = e
    }
    assertEquals("DISALLOWED_HOST", emptyAllowlistError?.code)
  }

  @Test
  fun blocksPrivateLoopbackCgnatMetadataAndIpv6DnsRebindingTargets() {
    val blockedIps = listOf(
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "100.127.255.254",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.5",
      "172.31.255.254",
      "192.0.2.1",
      "192.168.1.10",
      "198.18.0.1",
      "224.0.0.1",
      "240.0.0.1",
      "::",
      "::1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "2001:db8::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.1"
    )

    for (ip in blockedIps) {
      val addr = InetAddress.getByName(ip)
      var thrown: UpdaterSecurityException? = null
      try {
        UpdaterSecurityValidator.validateResolvedAddresses(arrayOf(addr))
      } catch (e: UpdaterSecurityException) {
        thrown = e
      }
      assertNotNull("Expected DNS rebinding block for $ip", thrown)
      assertEquals("DISALLOWED_HOST", thrown?.code)
    }

    val publicIps = arrayOf(
      InetAddress.getByName("140.82.121.4"),
      InetAddress.getByName("185.199.108.153"),
      InetAddress.getByName("2606:4700:4700::1111")
    )
    UpdaterSecurityValidator.validateResolvedAddresses(publicIps)
  }

  @Test
  fun rejectsZipSlipDuplicateEntriesAndMissingManifestInApkArchives() {
    val validApk = writeZip(
      "valid.apk",
      listOf("AndroidManifest.xml" to byteArrayOf(1, 2, 3), "classes.dex" to byteArrayOf(4, 5, 6))
    )
    assertNull(UpdaterSecurityValidator.validateApkZipEntries(validApk))

    val zipSlipApk = writeZip(
      "zipslip.apk",
      listOf("AndroidManifest.xml" to byteArrayOf(1), "../../data/local/tmp/evil.so" to byteArrayOf(2))
    )
    assertEquals("INVALID_APK_ARCHIVE", UpdaterSecurityValidator.validateApkZipEntries(zipSlipApk)?.code)

    val backslashApk = writeZip(
      "backslash.apk",
      listOf("AndroidManifest.xml" to byteArrayOf(1), "lib\\..\\evil.so" to byteArrayOf(2))
    )
    assertEquals("INVALID_APK_ARCHIVE", UpdaterSecurityValidator.validateApkZipEntries(backslashApk)?.code)

    val missingManifestApk = writeZip(
      "no-manifest.apk",
      listOf("classes.dex" to byteArrayOf(1, 2, 3))
    )
    assertEquals("INVALID_APK_ARCHIVE", UpdaterSecurityValidator.validateApkZipEntries(missingManifestApk)?.code)

    val duplicateEntryApk = writeZipWithDuplicateEntry("duplicate.apk", "classes.dex")
    assertEquals("INVALID_APK_ARCHIVE", UpdaterSecurityValidator.validateApkZipEntries(duplicateEntryApk)?.code)

    val corruptFile = tempFolder.newFile("corrupt.apk")
    corruptFile.writeBytes("not-a-zip".toByteArray())
    assertEquals("INVALID_APK_ARCHIVE", UpdaterSecurityValidator.validateApkZipEntries(corruptFile)?.code)
  }

  @Test
  fun validatesArchivePackageExactVersionCodeAndStrictPinnedSigners() {
    val ok = UpdaterSecurityValidator.validateArchiveMetadata(
      archivePackageName = "com.omnimusic.app.dev",
      expectedPackageName = "com.omnimusic.app.dev",
      installedPackageName = "com.omnimusic.app.dev",
      archiveVersionCode = 5L,
      expectedVersionCode = 5L,
      expectedMinVersionCode = 2L,
      installedVersionCode = 4L,
      archiveCerts = listOf(validCert),
      expectedCertSha256 = validCert,
      installedCerts = listOf(validCert)
    )
    assertNull(ok)

    // Exact versionCode mismatch (e.g. replay of older signed APK v3 when manifest expects v5)
    val versionMismatch = UpdaterSecurityValidator.validateArchiveMetadata(
      archivePackageName = "com.omnimusic.app.dev",
      expectedPackageName = "com.omnimusic.app.dev",
      installedPackageName = "com.omnimusic.app.dev",
      archiveVersionCode = 3L,
      expectedVersionCode = 5L,
      expectedMinVersionCode = 1L,
      installedVersionCode = 2L,
      archiveCerts = listOf(validCert),
      expectedCertSha256 = validCert,
      installedCerts = listOf(validCert)
    )
    assertEquals("INVALID_APK_ARCHIVE", versionMismatch?.code)

    // Downgrade rejected
    val downgrade = UpdaterSecurityValidator.validateArchiveMetadata(
      archivePackageName = "com.omnimusic.app.dev",
      expectedPackageName = "com.omnimusic.app.dev",
      installedPackageName = "com.omnimusic.app.dev",
      archiveVersionCode = 4L,
      expectedVersionCode = 4L,
      expectedMinVersionCode = 1L,
      installedVersionCode = 4L,
      archiveCerts = listOf(validCert),
      expectedCertSha256 = validCert,
      installedCerts = listOf(validCert)
    )
    assertEquals("DOWNGRADE_REJECTED", downgrade?.code)

    // Package mismatch rejected
    val wrongPackage = UpdaterSecurityValidator.validateArchiveMetadata(
      archivePackageName = "com.evil.clone",
      expectedPackageName = "com.omnimusic.app.dev",
      installedPackageName = "com.omnimusic.app.dev",
      archiveVersionCode = 5L,
      expectedVersionCode = 5L,
      expectedMinVersionCode = 1L,
      installedVersionCode = 4L,
      archiveCerts = listOf(validCert),
      expectedCertSha256 = validCert,
      installedCerts = listOf(validCert)
    )
    assertEquals("PACKAGE_MISMATCH", wrongPackage?.code)

    // Certificate mismatch rejected
    val wrongCert = UpdaterSecurityValidator.validateArchiveMetadata(
      archivePackageName = "com.omnimusic.app.dev",
      expectedPackageName = "com.omnimusic.app.dev",
      installedPackageName = "com.omnimusic.app.dev",
      archiveVersionCode = 5L,
      expectedVersionCode = 5L,
      expectedMinVersionCode = 1L,
      installedVersionCode = 4L,
      archiveCerts = listOf(otherCert),
      expectedCertSha256 = validCert,
      installedCerts = listOf(validCert)
    )
    assertEquals("CERTIFICATE_MISMATCH", wrongCert?.code)

    // Co-signer injection rejected (validCert + unexpected attacker cert)
    val coSignerInjection = UpdaterSecurityValidator.validateArchiveMetadata(
      archivePackageName = "com.omnimusic.app.dev",
      expectedPackageName = "com.omnimusic.app.dev",
      installedPackageName = "com.omnimusic.app.dev",
      archiveVersionCode = 5L,
      expectedVersionCode = 5L,
      expectedMinVersionCode = 1L,
      installedVersionCode = 4L,
      archiveCerts = listOf(validCert, otherCert),
      expectedCertSha256 = validCert,
      installedCerts = listOf(validCert)
    )
    assertEquals("CERTIFICATE_MISMATCH", coSignerInjection?.code)
  }

  private fun writeZip(fileName: String, entries: List<Pair<String, ByteArray>>): File {
    val file = tempFolder.newFile(fileName)
    ZipOutputStream(FileOutputStream(file)).use { zos ->
      for ((name, bytes) in entries) {
        zos.putNextEntry(ZipEntry(name))
        zos.write(bytes)
        zos.closeEntry()
      }
    }
    return file
  }

  /**
   * Builds a raw ZIP containing duplicate entry names to verify MasterKey-style rejection.
   */
  private fun writeZipWithDuplicateEntry(fileName: String, dupName: String): File {
    val entries = listOf(
      "AndroidManifest.xml" to byteArrayOf(1, 2, 3),
      dupName to "first".toByteArray(),
      dupName to "second".toByteArray()
    )
    val localData = ByteArrayOutputStream()
    val centralDir = ByteArrayOutputStream()

    for ((name, payload) in entries) {
      val nameBytes = name.toByteArray()
      val crc = CRC32().apply { update(payload) }.value
      val offset = localData.size()

      // Local file header
      writeIntLE(localData, 0x04034b50)
      writeShortLE(localData, 20)
      writeShortLE(localData, 0)
      writeShortLE(localData, 0) // store
      writeShortLE(localData, 0)
      writeShortLE(localData, 0)
      writeIntLE(localData, crc.toInt())
      writeIntLE(localData, payload.size)
      writeIntLE(localData, payload.size)
      writeShortLE(localData, nameBytes.size)
      writeShortLE(localData, 0)
      localData.write(nameBytes)
      localData.write(payload)

      // Central directory header
      writeIntLE(centralDir, 0x02014b50)
      writeShortLE(centralDir, 20)
      writeShortLE(centralDir, 20)
      writeShortLE(centralDir, 0)
      writeShortLE(centralDir, 0)
      writeShortLE(centralDir, 0)
      writeShortLE(centralDir, 0)
      writeIntLE(centralDir, crc.toInt())
      writeIntLE(centralDir, payload.size)
      writeIntLE(centralDir, payload.size)
      writeShortLE(centralDir, nameBytes.size)
      writeShortLE(centralDir, 0)
      writeShortLE(centralDir, 0)
      writeShortLE(centralDir, 0)
      writeShortLE(centralDir, 0)
      writeIntLE(centralDir, 0)
      writeIntLE(centralDir, offset)
      centralDir.write(nameBytes)
    }

    val cdOffset = localData.size()
    val cdBytes = centralDir.toByteArray()
    val out = ByteArrayOutputStream()
    out.write(localData.toByteArray())
    out.write(cdBytes)

    // End of central directory
    writeIntLE(out, 0x06054b50)
    writeShortLE(out, 0)
    writeShortLE(out, 0)
    writeShortLE(out, entries.size)
    writeShortLE(out, entries.size)
    writeIntLE(out, cdBytes.size)
    writeIntLE(out, cdOffset)
    writeShortLE(out, 0)

    val file = tempFolder.newFile(fileName)
    file.writeBytes(out.toByteArray())
    return file
  }

  private fun writeShortLE(out: ByteArrayOutputStream, value: Int) {
    out.write(value and 0xFF)
    out.write((value ushr 8) and 0xFF)
  }

  private fun writeIntLE(out: ByteArrayOutputStream, value: Int) {
    out.write(value and 0xFF)
    out.write((value ushr 8) and 0xFF)
    out.write((value ushr 16) and 0xFF)
    out.write((value ushr 24) and 0xFF)
  }
}
