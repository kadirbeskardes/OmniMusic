# 07 — Medya Kaynakları ve Uygulama İçi Ses Extractor Politikası

## 1. Genel yaklaşım

OmniMusic, farklı platformlar için cihaz üzerinde çalışan ses çıkarıcı (**extractor**) ve açık müzik API adaptörleri kullanır. Tüm desteklenen platformlardan elde edilen ses akışları **resmî dış oynatıcıya yönlendirilmeden doğrudan OmniMusic’in kendi yerel oynatıcısında (`expo-audio` / AndroidX Media3 ExoPlayer)** arka plan ve kilit ekranı kontrolleriyle oynatılır. Her adaptör desteklediği yetenekleri (`ProviderCapabilities`) açıkça bildirir ve kullanıcı tüm kaynaklardaki parçalarını tek bir yerel SQLite kütüphanesinde, favorilerde ve çalma listelerinde düzenleyebilir.

## 2. Provider interface sözleşmesi

```ts
export type ProviderCapabilities = {
  canResolveMetadata: boolean;
  canUseOfficialPlayback: boolean;
  canPlayDirectStream: boolean;
  canDownloadAuthorizedMedia: boolean;
  requiresUserAuthentication: boolean;
};

export interface MediaProvider {
  id: string;
  canHandle(url: string): boolean;
  getCapabilities(): ProviderCapabilities;
  resolve(url: string): Promise<ProviderResult>;
}
```

`ProviderResult` alanları:
- `providerId`
- `providerContentId` (kalıcı katalog kimliği; geçici/imzalı stream URL’si değil)
- `title`, `artist`, `thumbnailUrl`, `durationMs`
- `playbackMode`: `local_file`, `authorized_stream`, `extracted_stream`, `unsupported`
- `streamUrl` (anlık çıkarılan veya açık API üzerinden çözülen HTTPS ses akışı; SQLite’a kaydedilmez)
- `expiresAt` (imzalı/geçici akış URL’si varsa ISO-8601 UTC son geçerlilik zamanı)
- `items` (RSS/Podcast veya çoklu parça içeren Internet Archive kayıtları için alt parça listesi)
- `reason` (durum veya desteklenmeme açıklaması)

## 3. Ses çıkarma ve oynatma katmanları

1. **Cihaz Üzeri Native Ses Extractor Katmanı (`modules/omnimusic-extractor` — Kotlin + NewPipeExtractor + Dailymotion):**
   - **YouTube (`youtube_official`):** Video/şarkı bağlantılarından (watch, youtu.be, shorts, music.youtube, live) en uygun yüksek kaliteli ses akışını (M4A/AAC, WebM/Opus veya HLS) cihaz üzerinde çıkarır; canlı YouTube araması destekler; doğrudan OmniMusic oynatıcısında arka planda çalar (`extracted_stream`).
   - **Dailymotion (`dailymotion_official`):** Dailymotion oynatıcı meta verisinden HLS (`.m3u8`) master listesini ve mümkünse yalnızca ses (`#EXT-X-MEDIA:TYPE=AUDIO`) akışını veya progressive ses akışını çıkarır; canlı Dailymotion araması destekler; doğrudan OmniMusic oynatıcısında çalar (`extracted_stream`).
   - **SoundCloud (`soundcloud_official`):** Parça bağlantılarından ses akışını çıkarır ve canlı SoundCloud aramasıyla doğrudan uygulama içi oynatıcıda çalar (`extracted_stream`).
   - **Evrensel Ses Extractor (`oembed_catalog`):** Bandcamp, PeerTube, MediaCCC ve gömülü HTTPS ses etiketi (`og:audio`, `<audio>`, `<source type="audio/...">`) barındıran sayfaların ses akışını çıkararak OmniMusic oynatıcısında çalar.
   - **Anlık Yenileme ve Bellek İçi Önbellek:** Kütüphaneye kaydedilen YouTube/Dailymotion/SoundCloud parçalarının geçici akış URL’leri SQLite’a yazılmaz; yalnızca kalıcı içerik kimliği saklanır. Parça oynatıldığında veya geçici bağlantı süresi dolduğunda taze ses akışı anlık olarak yeniden çıkarılır.
2. **Açık Müzik API’leri ve Doğrudan HTTPS Ses Akışları (`audius_official`, `internet_archive`, `rss_audio_feed`, `direct_audio_url`):**
   - **Audius Açık REST API (`api.audius.co/v1`):** Canlı arama, URL çözümleme, kütüphane kaydı ve native arka plan oynatma (`authorized_stream`).
   - **Internet Archive JSON API (`archive.org`):** Açık lisanslı/kamu malı ses kayıtlarında canlı arama, parça listeleme, kütüphaneye kayıt ve native oynatma (`authorized_stream`).
   - **RSS / Podcast Ses Beslemeleri (`rss_audio_feed`):** Standart herkese açık XML `<enclosure type="audio/...">` akışlarını çözümleme ve oynatma.
   - **Doğrudan HTTPS Ses URL (`direct_audio_url`):** Geçici oturumda oynatma; `Expires` / AWS SigV4 `X-Amz-Expires` süre dolumu kontrolü (`URL_EXPIRED`); geçici URL veritabanına yazılmaz.

## 4. Yerel medya

Uygulamanın çevrimdışı çalışan temel kaynağı:
- Kullanıcının cihazındaki ses dosyaları (Android MediaStore).
- Kullanıcının dosya seçiciyle açıkça içe aktardığı ses dosyaları.

## 5. FFmpeg ve yerel dönüştürme ilkesi

Eski `FFmpegKit` paketi eklenmez; AndroidX Media3 Transformer veya güncel çözümler tercih edilir.

## 6. Hata mesajları

- “Bu bağlantı için uygulama içi ses akışı çıkarılamadı.”
- “Ses akış bağlantısının süresi dolmuş. Lütfen tekrar deneyin.”
- “Yerel ağ veya IP adreslerine yönlenen bağlantılar güvenlik nedeniyle reddedildi.”
- “Yerel ses çıkarıcı modülü bu derlemede kullanılamıyor (Android APK / Development Build gerekir).”
- “Dosya biçimi desteklenmiyor.”

## 7. Kaynak entegrasyonu ve güvenlik kabul kriterleri

Her sağlayıcı adaptörü ve native extractor için:
1. Yalnızca standart portlu (443) herkese açık HTTPS bağlantıları kabul edilir; HTTP, kimlik bilgili URL, IP/localhost, homograph (`xn--`), özel/LAN DNS çözümlemeleri ve SSRF yönlendirmeleri hem Kotlin hem TypeScript katmanında reddedilir.
2. DRM şifreleme kırma, ücretli abonelik/kimlik doğrulama aşma veya CAPTCHA çözme yapılmaz; bot doğrulaması gerektiğinde temiz hata döndürülür.
3. Geçici/imzalı stream URL’leri ve gizli token’lar SQLite veritabanına yazılmaz ve tanılama loglarında otomatik maskelenir.
4. Parçalar hiçbir zaman harici/resmî uygulamaya yönlendirilmez; tüm oynatma OmniMusic’in kendi oynatıcısı üzerinden yapılır.
5. Çevrimdışı ve zaman aşımı durumları uygulamayı çökertmeden güvenli hata bildirimleriyle yönetilir.

## 8. Uygulanan adaptörler ve yetenek matrisi

| Adaptör (`id`) | Ses Çıkarma / Akış | Canlı Arama | Uygulama İçi Arka Plan Oynatma | Kütüphane / Liste Kaydı | Güvenlik Sınırı |
|---|---|---|---|---|---|
| `youtube_official` | Native `NewPipeExtractor` (M4A/Opus/HLS) | Evet | Evet (`extracted_stream`) | Evet (yalnızca video ID) | SSRF/DNS engelleme; geçici akış URL’si SQLite’a yazılmaz; anlık yenilenir. |
| `dailymotion_official` | Player Metadata + HLS Audio-Only (`.m3u8`) | Evet | Evet (`extracted_stream`) | Evet (yalnızca video ID) | Host sabitli metadata/API; SSRF korumalı HLS çözümleme. |
| `soundcloud_official` | Native `NewPipeExtractor` (MP3/Opus/HLS) | Evet | Evet (`extracted_stream`) | Evet (kanonik slug) | Rezerve yollar engellenir; SSRF/DNS korumalı akış çıkarımı. |
| `oembed_catalog` | Native (Bandcamp/PeerTube/MediaCCC) + HTML `<audio>`/`og:audio` | Hayır | Evet (`extracted_stream`) | Evet (kanonik HTTPS URL) | Ses akışı olmayan sayfalar harici uygulamaya açılmaz; temiz hata döner. |
| `audius_official` | Açık REST API (`api.audius.co/v1`) | Evet | Evet (`authorized_stream`) | Evet (yalnızca track ID) | Stream URL anlık üretilir; host sabitlidir. |
| `internet_archive` | JSON API (`archive.org/metadata`) | Evet | Evet (`authorized_stream`) | Evet (`identifier/fileName`) | Path traversal ve host doğrulamalı. |
| `rss_audio_feed` | Standart RSS/XML `<enclosure>` | Hayır | Evet (`authorized_stream`) | Evet (imzasız/açık URL) | En fazla 25 bölüm; HTTP/SSRF enclosure’lar atlanır; token/süreli URL kaydedilmez. |
| `direct_audio_url` | Doğrudan HTTPS Ses URL | Hayır | Evet (`authorized_stream`) | Hayır (geçici oturum) | `Expires` & AWS SigV4 süre dolumu (`URL_EXPIRED`) zorunlu; SQLite’a kaydedilmez. |
