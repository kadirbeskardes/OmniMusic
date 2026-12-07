package com.omnimusic.extractor

import okhttp3.Dns
import okhttp3.Headers
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import java.io.IOException
import java.net.InetAddress
import java.util.concurrent.TimeUnit

private const val CONNECT_TIMEOUT_SEC = 15L
private const val READ_TIMEOUT_SEC = 20L
private const val WRITE_TIMEOUT_SEC = 15L
private const val MAX_RESPONSE_BODY_BYTES = 4 * 1024 * 1024
private const val DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; rv:128.0) Gecko/20100101 Firefox/128.0"

/**
 * DNS resolver that blocks private, loopback, link-local, and cloud-metadata IPs
 * to prevent SSRF and DNS rebinding inside native extraction calls.
 */
object SsrfSafeDns : Dns {
  override fun lookup(hostname: String): List<InetAddress> {
    if (ExtractorSecurityValidator.isBlockedHostname(hostname)) {
      throw IOException("Blocked hostname: $hostname")
    }
    val resolved = Dns.SYSTEM.lookup(hostname)
    return try {
      ExtractorSecurityValidator.validateResolvedAddresses(resolved)
    } catch (ex: ExtractorSecurityException) {
      throw IOException(ex.message, ex)
    }
  }
}

fun createSafeExtractorHttpClient(): OkHttpClient {
  return OkHttpClient.Builder()
    .dns(SsrfSafeDns)
    .connectTimeout(CONNECT_TIMEOUT_SEC, TimeUnit.SECONDS)
    .readTimeout(READ_TIMEOUT_SEC, TimeUnit.SECONDS)
    .writeTimeout(WRITE_TIMEOUT_SEC, TimeUnit.SECONDS)
    .followRedirects(true)
    .followSslRedirects(false)
    .addNetworkInterceptor { chain ->
      val reqUrl = chain.request().url.toString()
      try {
        ExtractorSecurityValidator.validateHttpsUrl(reqUrl)
      } catch (ex: ExtractorSecurityException) {
        throw IOException(ex.message, ex)
      }
      chain.proceed(chain.request())
    }
    .build()
}

/**
 * OkHttp-backed NewPipeExtractor Downloader enforcing HTTPS-only, SSRF DNS checks,
 * response size caps, and failing cleanly on CAPTCHA/bot gates without solving them.
 */
class SafeOkHttpDownloader(
  private val client: OkHttpClient = createSafeExtractorHttpClient()
) : Downloader() {

  @Throws(IOException::class, ReCaptchaException::class)
  override fun execute(request: Request): Response {
    val url = request.url()
    try {
      ExtractorSecurityValidator.validateHttpsUrl(url)
    } catch (ex: ExtractorSecurityException) {
      throw IOException(ex.message, ex)
    }

    val httpMethod = request.httpMethod()
    val dataToSend = request.dataToSend()
    val okBody: RequestBody? = when {
      dataToSend != null -> dataToSend.toRequestBody(null)
      httpMethod.equals("POST", ignoreCase = true) || httpMethod.equals("PUT", ignoreCase = true) ->
        ByteArray(0).toRequestBody(null)
      else -> null
    }

    val headersBuilder = Headers.Builder()
    var hasUserAgent = false
    for ((headerName, headerValues) in request.headers()) {
      if (headerName.equals("User-Agent", ignoreCase = true)) {
        hasUserAgent = true
      }
      for (value in headerValues) {
        headersBuilder.add(headerName, value)
      }
    }
    if (!hasUserAgent) {
      headersBuilder.set("User-Agent", DEFAULT_USER_AGENT)
    }

    val okRequest = okhttp3.Request.Builder()
      .url(url)
      .headers(headersBuilder.build())
      .method(httpMethod, okBody)
      .build()

    client.newCall(okRequest).execute().use { okResponse ->
      val code = okResponse.code
      if (code == 429) {
        throw ReCaptchaException("Rate limited or reCaptcha challenge required", url)
      }

      val bodyText = readBoundedResponseBody(okResponse)
      val latestUrl = okResponse.request.url.toString()
      return Response(
        code,
        okResponse.message,
        okResponse.headers.toMultimap(),
        bodyText,
        latestUrl
      )
    }
  }

  private fun readBoundedResponseBody(response: okhttp3.Response): String {
    val body = response.body ?: return ""
    val source = body.source()
    source.request(MAX_RESPONSE_BODY_BYTES.toLong() + 1L)
    val buffer = source.buffer
    val bytesToRead = minOf(buffer.size, MAX_RESPONSE_BODY_BYTES.toLong())
    return buffer.clone().readUtf8(bytesToRead)
  }
}
