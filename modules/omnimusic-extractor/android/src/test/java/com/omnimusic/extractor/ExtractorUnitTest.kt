package com.omnimusic.extractor

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.net.InetAddress

class ExtractorUnitTest {

  @Test
  fun validateHttpsUrl_acceptsPublicHttpsAndRejectsSsrfAndInsecureUrls() {
    val valid = ExtractorSecurityValidator.validateHttpsUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    assertEquals("www.youtube.com", valid.host)

    val rejected = listOf(
      "",
      "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ",
      "https://127.0.0.1/stream.mp3",
      "https://169.254.169.254/latest/meta-data/",
      "https://localhost/stream.mp3",
      "https://server.local/stream.mp3",
      "https://xn--pypal-4ve.com/stream.mp3",
      "https://cdn.example.org/bad\r\nHeader: 1"
    )
    for (url in rejected) {
      try {
        ExtractorSecurityValidator.validateHttpsUrl(url)
        fail("Expected rejection for URL: $url")
      } catch (_: ExtractorSecurityException) {
        // expected
      }
    }
  }

  @Test
  fun validateResolvedAddresses_blocksPrivateLoopbackMetadataAndIpv4MappedIpv6() {
    val restricted = listOf(
      InetAddress.getByName("127.0.0.1"),
      InetAddress.getByName("10.0.0.5"),
      InetAddress.getByName("172.16.10.2"),
      InetAddress.getByName("192.168.1.1"),
      InetAddress.getByName("169.254.169.254"),
      InetAddress.getByName("100.64.0.1"),
      InetAddress.getByName("::1"),
      InetAddress.getByName("fc00::1")
    )
    for (ip in restricted) {
      assertTrue("Expected restricted IP: $ip", ExtractorSecurityValidator.isRestrictedIpAddress(ip))
    }

    val publicIp = InetAddress.getByName("93.184.216.34")
    assertFalse(ExtractorSecurityValidator.isRestrictedIpAddress(publicIp))
    val validated = ExtractorSecurityValidator.validateResolvedAddresses(listOf(publicIp))
    assertEquals(1, validated.size)
  }

  @Test
  fun extractExpiryIsoFromUrl_parsesYoutubeAndDailymotionExpirations() {
    val ytExpiry = ExtractorSecurityValidator.extractExpiryIsoFromUrl(
      "https://rr1.example-cdn.net/videoplayback?expire=1796550000&itag=140"
    )
    assertEquals("2026-12-06T09:40:00Z", ytExpiry)

    val dmExpiry = ExtractorSecurityValidator.extractExpiryIsoFromUrl(
      "https://www.dailymotion.com/cdn/manifest/video/x8abc12.m3u8?auth=1796553600-2688-abc-def"
    )
    assertEquals("2026-12-06T10:40:00Z", dmExpiry)

    assertNull(ExtractorSecurityValidator.extractExpiryIsoFromUrl("https://cdn.example.org/open.mp3"))
  }

  @Test
  fun audioStreamSelector_prefersHighestQualityProgressiveAudioAndFiltersUnsafeUrls() {
    val selected = AudioStreamSelector.selectBestStream(
      listOf(
        AudioStreamCandidate(
          url = "https://127.0.0.1/evil.m4a",
          mimeType = "audio/mp4",
          formatSuffix = "m4a",
          bitrateKbps = 320,
          deliveryMethod = "PROGRESSIVE_HTTP",
          isAudioOnly = true
        ),
        AudioStreamCandidate(
          url = "https://cdn.example.org/audio-low.webm",
          mimeType = "audio/webm",
          formatSuffix = "webm",
          bitrateKbps = 64,
          deliveryMethod = "PROGRESSIVE_HTTP",
          isAudioOnly = true
        ),
        AudioStreamCandidate(
          url = "https://cdn.example.org/audio-hq.m4a",
          mimeType = "audio/mp4",
          formatSuffix = "m4a",
          bitrateKbps = 160,
          deliveryMethod = "PROGRESSIVE_HTTP",
          isAudioOnly = true
        ),
        AudioStreamCandidate(
          url = "https://cdn.example.org/audio-hls.m3u8",
          mimeType = "application/vnd.apple.mpegurl",
          formatSuffix = "m3u8",
          bitrateKbps = 256,
          deliveryMethod = "HLS",
          isAudioOnly = true
        ),
        AudioStreamCandidate(
          url = "https://cdn.example.org/muxed.mp4",
          mimeType = "video/mp4",
          formatSuffix = "mp4",
          bitrateKbps = 256,
          deliveryMethod = "PROGRESSIVE_HTTP",
          isAudioOnly = false
        )
      )
    )
    assertNotNull(selected)
    assertEquals("https://cdn.example.org/audio-hq.m4a", selected?.url)
    assertEquals(160, selected?.bitrateKbps)
  }

  @Test
  fun audioStreamSelector_fallsBackToHlsWhenNoProgressiveAudioExists() {
    val selected = AudioStreamSelector.selectBestStream(
      listOf(
        AudioStreamCandidate(
          url = "https://cdn.example.org/live.m3u8",
          mimeType = "application/vnd.apple.mpegurl",
          formatSuffix = "m3u8",
          bitrateKbps = 128,
          deliveryMethod = "HLS",
          isAudioOnly = false
        )
      )
    )
    assertNotNull(selected)
    assertEquals("https://cdn.example.org/live.m3u8", selected?.url)
  }

  @Test
  fun dailymotionExtractor_parsesIdsMetadataHlsAudioVariantAndSearch() {
    assertEquals("x8abc12", DailymotionNativeExtractor.extractVideoId("https://dai.ly/x8abc12"))
    assertEquals(
      "x8abc12",
      DailymotionNativeExtractor.extractVideoId("https://www.dailymotion.com/video/x8abc12?playlist=1")
    )
    assertEquals(
      "x8abc12",
      DailymotionNativeExtractor.extractVideoId("https://www.dailymotion.com/embed/video/x8abc12")
    )
    assertNull(DailymotionNativeExtractor.extractVideoId("https://www.dailymotion.com/about"))

    val metadataJson = """
      {
        "id": "x8abc12",
        "title": "Acoustic Live Session",
        "duration": 215,
        "owner": { "screenname": "Studio Channel" },
        "posters": { "720": "https://s1.dmcdn.net/v/demo/x720" },
        "qualities": {
          "auto": [
            {
              "type": "application/vnd.apple.mpegurl",
              "url": "https://www.dailymotion.com/cdn/manifest/video/x8abc12.m3u8?auth=1796553600-abc"
            }
          ],
          "380": [
            {
              "type": "video/mp4",
              "url": "https://www.dailymotion.com/cdn/H264/x8abc12.mp4"
            }
          ]
        }
      }
    """.trimIndent()

    val parsed = DailymotionNativeExtractor.parsePlayerMetadataJson("x8abc12", metadataJson)
    assertEquals("Acoustic Live Session", parsed.title)
    assertEquals("Studio Channel", parsed.artist)
    assertEquals(215_000L, parsed.durationMs)
    assertEquals("https://s1.dmcdn.net/v/demo/x720", parsed.thumbnailUrl)
    assertEquals("HLS", parsed.deliveryMethod)
    assertEquals(
      "https://www.dailymotion.com/cdn/manifest/video/x8abc12.m3u8?auth=1796553600-abc",
      parsed.streamUrl
    )

    val masterM3u8 = """
      #EXTM3U
      #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="Main",DEFAULT=YES,URI="audio/track_128k.m3u8?auth=1796553600-abc"
      #EXT-X-STREAM-INF:BANDWIDTH=800000,AUDIO="aac"
      video/480p.m3u8
    """.trimIndent()
    val audioVariant = DailymotionNativeExtractor.extractAudioVariantFromHlsMaster(
      masterM3u8,
      "https://vod.dmcdn.net/manifest/master.m3u8"
    )
    assertEquals(
      "https://vod.dmcdn.net/manifest/audio/track_128k.m3u8?auth=1796553600-abc",
      audioVariant
    )

    val searchJson = """
      {
        "list": [
          {
            "id": "x8abc12",
            "title": "Anatolian Rock Live",
            "owner.screenname": "Music Archive",
            "duration": 180,
            "thumbnail_480_url": "https://s1.dmcdn.net/v/demo/x480"
          }
        ]
      }
    """.trimIndent()
    val searchItems = DailymotionNativeExtractor.parseSearchResponseJson(searchJson)
    assertEquals(1, searchItems.size)
    assertEquals("x8abc12", searchItems[0].videoId)
    assertEquals(180_000L, searchItems[0].durationMs)
  }
}
