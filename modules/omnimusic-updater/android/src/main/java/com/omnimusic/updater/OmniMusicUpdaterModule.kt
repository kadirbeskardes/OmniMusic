package com.omnimusic.updater

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.os.StatFs
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

private const val MAX_REDIRECTS = 5
private const val CONNECT_TIMEOUT_MS = 15_000
private const val READ_TIMEOUT_MS = 30_000
private const val MAX_ALLOWED_APK_BYTES = 250L * 1024L * 1024L
private const val MIN_FREE_DISK_BUFFER_BYTES = 16L * 1024L * 1024L
private const val PROGRESS_EMIT_INTERVAL_MS = 100L
private const val BUFFER_SIZE = 16_384
private val HEX_CHARS = "0123456789abcdef".toCharArray()
private val SAFE_APK_NAME_REGEX = Regex("^[a-zA-Z0-9._-]+\\.apk$", RegexOption.IGNORE_CASE)
private val HEX64_REGEX = Regex("^[0-9a-f]{64}$")

class DownloadApkOptions : Record {
  @Field
  var url: String = ""

  @Field
  var fileName: String = ""

  @Field
  var expectedSizeBytes: Long = 0L

  @Field
  var expectedSha256: String = ""

  @Field
  var expectedPackageName: String = ""

  @Field
  var expectedMinVersionCode: Long = 1L

  @Field
  var expectedSigningCertSha256: String = ""

  @Field
  var allowedHosts: List<String> = emptyList()
}

class InstallApkOptions : Record {
  @Field
  var filePath: String = ""

  @Field
  var expectedSizeBytes: Long = 0L

  @Field
  var expectedSha256: String = ""

  @Field
  var expectedPackageName: String = ""

  @Field
  var expectedMinVersionCode: Long = 1L

  @Field
  var expectedSigningCertSha256: String = ""
}

class OmniMusicUpdaterModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val downloadInFlight = AtomicBoolean(false)
  private val cancelRequested = AtomicBoolean(false)
  private var activeInstallReceiver: BroadcastReceiver? = null
  private var activeInstallPromise: Promise? = null
  private var activeSessionId: Int = -1

  override fun definition() = ModuleDefinition {
    Name("OmniMusicUpdater")

    Events("downloadProgress")

    Function("getInstalledAppInfo") {
      val pkgInfo = getInstalledPackageInfo()
      val versionCode = extractVersionCode(pkgInfo)
      val certs = extractSigningCertSha256s(pkgInfo)
      mapOf(
        "packageName" to context.packageName,
        "versionName" to (pkgInfo.versionName ?: "0.1.0"),
        "versionCode" to versionCode,
        "androidSdkInt" to Build.VERSION.SDK_INT,
        "signingCertSha256List" to certs
      )
    }

    Function("canRequestPackageInstalls") {
      canRequestUnknownAppInstalls()
    }

    Function("openUnknownSourcesSettings") {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${context.packageName}")
        )
      } else {
        Intent(Settings.ACTION_SECURITY_SETTINGS)
      }
      val fallbackIntent = Intent(Settings.ACTION_SECURITY_SETTINGS)
      val activity = appContext.currentActivity
      try {
        if (activity != null) {
          activity.startActivity(intent)
        } else {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
        }
      } catch (_: ActivityNotFoundException) {
        if (activity != null) {
          activity.startActivity(fallbackIntent)
        } else {
          fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(fallbackIntent)
        }
      }
      true
    }

    Function("cancelDownload") {
      cancelRequested.set(true)
      true
    }

    AsyncFunction("cleanupStagedUpdates").Coroutine<Boolean> {
      withContext(Dispatchers.IO) {
        cleanupUpdatesDirectory(keepFile = null)
        true
      }
    }

    AsyncFunction("downloadAndVerifyApk") Coroutine { options: DownloadApkOptions ->
      withContext(Dispatchers.IO) {
        performDownloadAndVerify(options)
      }
    }

    AsyncFunction("installVerifiedApk") { options: InstallApkOptions, promise: Promise ->
      launchVerifiedPackageInstaller(options, promise)
    }

    OnDestroy {
      cancelRequested.set(true)
      unregisterActiveInstallReceiver()
      activeInstallPromise = null
    }
  }

  private fun canRequestUnknownAppInstalls(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.packageManager.canRequestPackageInstalls()
    } else {
      true
    }
  }

  private fun updatesDirectory(): File {
    val dir = File(context.filesDir, "updates")
    if (!dir.exists()) {
      dir.mkdirs()
    }
    return dir
  }

  private fun cleanupUpdatesDirectory(keepFile: File?) {
    val dir = updatesDirectory()
    val keepCanonical = keepFile?.canonicalPath
    dir.listFiles()?.forEach { child ->
      if (keepCanonical == null || child.canonicalPath != keepCanonical) {
        child.delete()
      }
    }
  }

  private fun performDownloadAndVerify(options: DownloadApkOptions): Map<String, Any?> {
    if (!downloadInFlight.compareAndSet(false, true)) {
      return failureResult("DOWNLOAD_FAILED", "Another update download is already in progress.")
    }

    cancelRequested.set(false)
    val updatesDir = updatesDirectory()
    var partFile: File? = null

    try {
      val safeName = sanitizeApkFileName(options.fileName)
        ?: return failureResult("INVALID_FILENAME", "Unsafe APK filename.")

      val normalizedExpectedSha256 = normalizeHexSha256(options.expectedSha256)
        ?: return failureResult("INVALID_MANIFEST", "Invalid expected SHA-256 format.")

      val normalizedExpectedCert = normalizeHexSha256(options.expectedSigningCertSha256)
        ?: return failureResult("INVALID_MANIFEST", "Invalid expected certificate fingerprint.")

      if (options.expectedSizeBytes <= 0 || options.expectedSizeBytes > MAX_ALLOWED_APK_BYTES) {
        return failureResult("SIZE_OUT_OF_RANGE", "Expected APK size exceeds safety limits.")
      }

      if (options.expectedPackageName != context.packageName) {
        return failureResult("PACKAGE_MISMATCH", "Manifest package does not match installed app.")
      }

      val availableBytes = StatFs(updatesDir.absolutePath).availableBytes
      if (availableBytes < options.expectedSizeBytes + MIN_FREE_DISK_BUFFER_BYTES) {
        return failureResult("INSUFFICIENT_STORAGE", "Not enough free device storage for APK.")
      }

      val partTarget = File(updatesDir, "$safeName.part")
      partFile = partTarget
      if (partTarget.exists()) {
        partTarget.delete()
      }

      val connection = openValidatedHttpsConnection(options.url, options.allowedHosts)
      try {
        val contentLength = connection.contentLengthLong
        if (contentLength > 0 && contentLength != options.expectedSizeBytes) {
          return failureResult("SIZE_MISMATCH", "Remote Content-Length does not match manifest.")
        }

        val digest = MessageDigest.getInstance("SHA-256")
        var bytesWritten = 0L
        var lastEmitAt = 0L
        val buffer = ByteArray(BUFFER_SIZE)

        connection.inputStream.use { input ->
          FileOutputStream(partTarget).use { output ->
            while (true) {
              if (cancelRequested.get()) {
                partTarget.delete()
                return mapOf("status" to "cancelled")
              }
              val read = input.read(buffer)
              if (read == -1) {
                break
              }
              bytesWritten += read
              if (bytesWritten > options.expectedSizeBytes) {
                partTarget.delete()
                return failureResult("SIZE_MISMATCH", "Downloaded stream exceeded expected size.")
              }
              output.write(buffer, 0, read)
              digest.update(buffer, 0, read)

              val now = System.currentTimeMillis()
              if (now - lastEmitAt >= PROGRESS_EMIT_INTERVAL_MS || bytesWritten == options.expectedSizeBytes) {
                lastEmitAt = now
                sendEvent(
                  "downloadProgress",
                  mapOf(
                    "bytesWritten" to bytesWritten,
                    "totalBytes" to options.expectedSizeBytes
                  )
                )
              }
            }
            output.fd.sync()
          }
        }

        if (bytesWritten != options.expectedSizeBytes || partTarget.length() != options.expectedSizeBytes) {
          partTarget.delete()
          return failureResult("SIZE_MISMATCH", "Downloaded file size does not match manifest.")
        }

        val actualSha256 = toHexString(digest.digest())
        if (actualSha256 != normalizedExpectedSha256) {
          partTarget.delete()
          return failureResult("SHA256_MISMATCH", "APK SHA-256 verification failed.")
        }

        val archiveOutcome = verifyApkArchive(
          apkFile = partTarget,
          expectedPackageName = options.expectedPackageName,
          expectedMinVersionCode = options.expectedMinVersionCode,
          expectedCertSha256 = normalizedExpectedCert
        )
        if (archiveOutcome.errorCode != null) {
          partTarget.delete()
          return failureResult(archiveOutcome.errorCode, archiveOutcome.errorMessage ?: "Verification failed.")
        }

        val finalApkFile = File(updatesDir, safeName)
        if (finalApkFile.exists()) {
          finalApkFile.delete()
        }
        cleanupUpdatesDirectory(keepFile = partTarget)
        if (!partTarget.renameTo(finalApkFile)) {
          partTarget.delete()
          return failureResult("DOWNLOAD_FAILED", "Failed to finalize verified APK file.")
        }

        return mapOf(
          "status" to "verified",
          "filePath" to finalApkFile.absolutePath,
          "sha256" to actualSha256,
          "sizeBytes" to bytesWritten,
          "versionCode" to archiveOutcome.versionCode
        )
      } finally {
        connection.disconnect()
      }
    } catch (e: SecurityValidationException) {
      partFile?.delete()
      return failureResult(e.code, e.message ?: "Security validation failed.")
    } catch (_: IOException) {
      partFile?.delete()
      return failureResult("OFFLINE_OR_TIMEOUT", "Network error while downloading update.")
    } catch (_: Exception) {
      partFile?.delete()
      return failureResult("DOWNLOAD_FAILED", "Unexpected error while downloading update.")
    } finally {
      downloadInFlight.set(false)
    }
  }

  private fun launchVerifiedPackageInstaller(options: InstallApkOptions, promise: Promise) {
    val updatesDir = updatesDirectory()
    val apkFile = File(options.filePath)
    val updatesRoot = updatesDir.canonicalPath + File.separator

    if (!apkFile.exists() || !apkFile.canonicalPath.startsWith(updatesRoot)) {
      promise.resolve(failureResult("INVALID_APK_ARCHIVE", "Verified APK file was not found."))
      return
    }

    val expectedSha256 = normalizeHexSha256(options.expectedSha256)
    val expectedCert = normalizeHexSha256(options.expectedSigningCertSha256)
    if (expectedSha256 == null || expectedCert == null) {
      apkFile.delete()
      promise.resolve(failureResult("INVALID_MANIFEST", "Invalid verification metadata."))
      return
    }

    if (apkFile.length() != options.expectedSizeBytes) {
      apkFile.delete()
      promise.resolve(failureResult("SIZE_MISMATCH", "Staged APK size changed before install."))
      return
    }

    val actualSha256 = computeSha256(apkFile)
    if (actualSha256 != expectedSha256) {
      apkFile.delete()
      promise.resolve(failureResult("SHA256_MISMATCH", "Staged APK SHA-256 verification failed."))
      return
    }

    val archiveOutcome = verifyApkArchive(
      apkFile = apkFile,
      expectedPackageName = options.expectedPackageName,
      expectedMinVersionCode = options.expectedMinVersionCode,
      expectedCertSha256 = expectedCert
    )
    if (archiveOutcome.errorCode != null) {
      apkFile.delete()
      promise.resolve(failureResult(archiveOutcome.errorCode, archiveOutcome.errorMessage ?: "APK verification failed."))
      return
    }

    if (!canRequestUnknownAppInstalls()) {
      promise.resolve(mapOf("status" to "permissionRequired"))
      return
    }

    if (activeInstallPromise != null) {
      promise.resolve(failureResult("INSTALLER_LAUNCH_FAILED", "An installer prompt is already active."))
      return
    }

    val packageInstaller = context.packageManager.packageInstaller
    var session: PackageInstaller.Session? = null
    try {
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
      params.setAppPackageName(options.expectedPackageName)
      params.setSize(apkFile.length())

      val sessionId = packageInstaller.createSession(params)
      activeSessionId = sessionId
      activeInstallPromise = promise

      session = packageInstaller.openSession(sessionId)
      FileInputStream(apkFile).use { input ->
        session.openWrite("base.apk", 0, apkFile.length()).use { output ->
          val buffer = ByteArray(BUFFER_SIZE)
          while (true) {
            val read = input.read(buffer)
            if (read == -1) {
              break
            }
            output.write(buffer, 0, read)
          }
          session.fsync(output)
        }
      }

      val action = "${context.packageName}.omnimusic.updater.INSTALL_STATUS.$sessionId"
      val receiver = createInstallStatusReceiver(sessionId)
      unregisterActiveInstallReceiver()
      activeInstallReceiver = receiver
      ContextCompat.registerReceiver(
        context,
        receiver,
        IntentFilter(action),
        ContextCompat.RECEIVER_NOT_EXPORTED
      )

      val statusIntent = Intent(action).setPackage(context.packageName)
      val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
      val callbackIntent = PendingIntent.getBroadcast(context, sessionId, statusIntent, pendingFlags)

      session.commit(callbackIntent.intentSender)
      session.close()
      session = null
    } catch (_: SecurityException) {
      abandonSessionSilently(packageInstaller, activeSessionId)
      session?.close()
      unregisterActiveInstallReceiver()
      activeInstallPromise = null
      promise.resolve(mapOf("status" to "permissionRequired"))
    } catch (_: Exception) {
      abandonSessionSilently(packageInstaller, activeSessionId)
      session?.close()
      unregisterActiveInstallReceiver()
      activeInstallPromise = null
      promise.resolve(failureResult("INSTALLER_LAUNCH_FAILED", "Failed to start Android package installer."))
    }
  }

  private fun createInstallStatusReceiver(expectedSessionId: Int): BroadcastReceiver {
    return object : BroadcastReceiver() {
      override fun onReceive(receiverContext: Context, intent: Intent) {
        val sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        if (sessionId != expectedSessionId) {
          return
        }

        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
          val confirmIntent = getParcelableIntentExtra(intent, Intent.EXTRA_INTENT)
          if (confirmIntent == null) {
            completeInstallPromise(failureResult("INSTALLER_LAUNCH_FAILED", "Missing system installer confirmation intent."))
            return
          }
          try {
            val activity = appContext.currentActivity
            if (activity != null) {
              activity.startActivity(confirmIntent)
            } else {
              confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
              context.startActivity(confirmIntent)
            }
          } catch (_: Exception) {
            completeInstallPromise(failureResult("INSTALLER_LAUNCH_FAILED", "Unable to open Android system installer."))
          }
          return
        }

        when (status) {
          PackageInstaller.STATUS_SUCCESS -> {
            completeInstallPromise(mapOf("status" to "installed"))
          }
          PackageInstaller.STATUS_FAILURE_ABORTED -> {
            completeInstallPromise(mapOf("status" to "cancelled"))
          }
          else -> {
            val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
              ?: "Android package installer failed."
            completeInstallPromise(failureResult("INSTALLER_LAUNCH_FAILED", message))
          }
        }
      }
    }
  }

  private fun completeInstallPromise(result: Map<String, Any?>) {
    unregisterActiveInstallReceiver()
    val promise = activeInstallPromise
    activeInstallPromise = null
    activeSessionId = -1
    promise?.resolve(result)
  }

  private fun unregisterActiveInstallReceiver() {
    val receiver = activeInstallReceiver ?: return
    activeInstallReceiver = null
    try {
      context.unregisterReceiver(receiver)
    } catch (_: IllegalArgumentException) {
      // Receiver was already unregistered.
    }
  }

  private fun abandonSessionSilently(installer: PackageInstaller, sessionId: Int) {
    if (sessionId >= 0) {
      try {
        installer.abandonSession(sessionId)
      } catch (_: Exception) {
        // Ignore cleanup errors on already-closed sessions.
      }
    }
  }

  private fun openValidatedHttpsConnection(initialUrl: String, allowedHosts: List<String>): HttpURLConnection {
    var currentUrl = URL(initialUrl)
    for (hop in 0..MAX_REDIRECTS) {
      validateHttpsTarget(currentUrl, allowedHosts)
      val connection = (currentUrl.openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = CONNECT_TIMEOUT_MS
        readTimeout = READ_TIMEOUT_MS
        requestMethod = "GET"
        setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream")
      }
      connection.connect()

      val code = connection.responseCode
      if (code in 300..399) {
        val location = connection.getHeaderField("Location")
        connection.disconnect()
        if (location.isNullOrBlank()) {
          throw SecurityValidationException("DOWNLOAD_FAILED", "Redirect missing Location header.")
        }
        currentUrl = URL(currentUrl, location)
        continue
      }

      if (code !in 200..299) {
        connection.disconnect()
        throw SecurityValidationException("DOWNLOAD_FAILED", "HTTP status $code while downloading APK.")
      }
      return connection
    }
    throw SecurityValidationException("DOWNLOAD_FAILED", "Too many redirects while downloading APK.")
  }

  private fun validateHttpsTarget(url: URL, allowedHosts: List<String>) {
    if (!url.protocol.equals("https", ignoreCase = true)) {
      throw SecurityValidationException("INSECURE_URL", "Non-HTTPS APK URLs or redirects are rejected.")
    }
    if (!url.userInfo.isNullOrEmpty()) {
      throw SecurityValidationException("INSECURE_URL", "Credentials in APK URL are rejected.")
    }
    if (allowedHosts.isNotEmpty()) {
      val host = url.host.lowercase(Locale.ROOT)
      val allowed = allowedHosts.any { candidate ->
        val norm = candidate.trim().lowercase(Locale.ROOT)
        host == norm || host.endsWith(".$norm")
      }
      if (!allowed) {
        throw SecurityValidationException("DISALLOWED_HOST", "APK host is not on allowlist.")
      }
    }
  }

  private fun verifyApkArchive(
    apkFile: File,
    expectedPackageName: String,
    expectedMinVersionCode: Long,
    expectedCertSha256: String
  ): ArchiveVerificationOutcome {
    val archiveInfo = getArchivePackageInfo(apkFile.absolutePath)
      ?: return ArchiveVerificationOutcome("INVALID_APK_ARCHIVE", "Downloaded file is not a valid APK archive.", 0L)

    if (archiveInfo.packageName != expectedPackageName || archiveInfo.packageName != context.packageName) {
      return ArchiveVerificationOutcome("PACKAGE_MISMATCH", "APK package name mismatch.", 0L)
    }

    val installedInfo = getInstalledPackageInfo()
    val installedVersionCode = extractVersionCode(installedInfo)
    val archiveVersionCode = extractVersionCode(archiveInfo)

    if (archiveVersionCode < expectedMinVersionCode || archiveVersionCode <= installedVersionCode) {
      return ArchiveVerificationOutcome("DOWNGRADE_REJECTED", "APK versionCode is not newer than installed build.", archiveVersionCode)
    }

    val archiveCerts = extractSigningCertSha256s(archiveInfo)
    if (archiveCerts.isEmpty() || !archiveCerts.contains(expectedCertSha256)) {
      return ArchiveVerificationOutcome("CERTIFICATE_MISMATCH", "APK signing certificate does not match expected fingerprint.", archiveVersionCode)
    }

    val installedCerts = extractSigningCertSha256s(installedInfo)
    if (installedCerts.isNotEmpty() && archiveCerts.none { installedCerts.contains(it) }) {
      return ArchiveVerificationOutcome("CERTIFICATE_MISMATCH", "APK signing certificate does not match installed app signer.", archiveVersionCode)
    }

    return ArchiveVerificationOutcome(null, null, archiveVersionCode)
  }

  private fun getInstalledPackageInfo(): PackageInfo {
    val pm = context.packageManager
    val flags = signingFlags()
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageInfo(context.packageName, flags)
    }
  }

  private fun getArchivePackageInfo(archivePath: String): PackageInfo? {
    val pm = context.packageManager
    val flags = signingFlags()
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageArchiveInfo(archivePath, PackageManager.PackageInfoFlags.of(flags.toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageArchiveInfo(archivePath, flags)
    }
  }

  private fun signingFlags(): Int {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      @Suppress("DEPRECATION")
      PackageManager.GET_SIGNATURES
    }
  }

  private fun extractVersionCode(info: PackageInfo): Long {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      info.versionCode.toLong()
    }
  }

  private fun extractSigningCertSha256s(info: PackageInfo): List<String> {
    val signatures: Array<Signature> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signingInfo = info.signingInfo
      if (signingInfo == null) {
        emptyArray()
      } else if (signingInfo.hasMultipleSigners()) {
        signingInfo.apkContentsSigners ?: emptyArray()
      } else {
        signingInfo.signingCertificateHistory ?: emptyArray()
      }
    } else {
      @Suppress("DEPRECATION")
      info.signatures ?: emptyArray()
    }

    val md = MessageDigest.getInstance("SHA-256")
    return signatures.map { sig ->
      toHexString(md.digest(sig.toByteArray()))
    }
  }

  @SuppressLint("NewApi")
  private fun getParcelableIntentExtra(intent: Intent, key: String): Intent? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(key, Intent::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra(key)
    }
  }

  private fun sanitizeApkFileName(raw: String): String? {
    if (raw.contains('/') || raw.contains('\\') || raw.contains("..")) {
      return null
    }
    return if (SAFE_APK_NAME_REGEX.matches(raw)) raw else null
  }

  private fun normalizeHexSha256(raw: String): String? {
    val cleaned = raw.trim().replace(":", "").lowercase(Locale.ROOT)
    return if (HEX64_REGEX.matches(cleaned)) cleaned else null
  }

  private fun computeSha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(BUFFER_SIZE)
    FileInputStream(file).use { input ->
      while (true) {
        val read = input.read(buffer)
        if (read == -1) {
          break
        }
        digest.update(buffer, 0, read)
      }
    }
    return toHexString(digest.digest())
  }

  private fun toHexString(bytes: ByteArray): String {
    val chars = CharArray(bytes.size * 2)
    for (i in bytes.indices) {
      val v = bytes[i].toInt() and 0xFF
      chars[i * 2] = HEX_CHARS[v ushr 4]
      chars[i * 2 + 1] = HEX_CHARS[v and 0x0F]
    }
    return String(chars)
  }

  private fun failureResult(code: String, message: String): Map<String, Any?> {
    return mapOf(
      "status" to "failed",
      "code" to code,
      "message" to message
    )
  }
}

private data class ArchiveVerificationOutcome(
  val errorCode: String?,
  val errorMessage: String?,
  val versionCode: Long
)

private class SecurityValidationException(val code: String, message: String) : Exception(message)
