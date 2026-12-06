# 07 — Medya Kaynakları ve Ortak Veri Çekme Politikası

## 1. Genel yaklaşım

OmniMusic, farklı platformlar için erişim kontrollerini veya DRM/imza korumalarını aşan bir extractor yerine, **tüm desteklenen dağıtımcılar için ortak bir `MediaProvider` arayüzü ve standart meta veri / resmî açık API katmanı** kullanır. Her adaptör desteklediği yetenekleri (`ProviderCapabilities`) açıkça bildirir ve kullanıcı tüm kaynaklardaki parçalarını tek bir yerel SQLite kütüphanesinde, favorilerde ve çalma listelerinde düzenleyebilir.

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
- `providerContentId` (kalıcı katalog kimliği; geçici/imzalı stream URL'si değil)
- `title`, `artist`, `thumbnailUrl`, `durationMs`
- `playbackMode`: `local_file`, `official_external`, `authorized_stream`, `unsupported`
- `officialExternalUrl` (resmî uygulama/oynatıcı bağlantısı)
- `streamUrl` (yalnızca izinli açık API veya doğrudan HTTPS ses akışı varsa; SQLite'a kaydedilmez)
- `expiresAt` (imzalı/geçici URL varsa ISO-8601 UTC son geçerlilik zamanı)
- `items` (RSS/Podcast veya çoklu parça içeren Internet Archive kayıtları için alt parça listesi)
- `reason` (kısıt veya desteklenmeme açıklaması)

## 3. Ortak veri çekme ve oynatma katmanları

1. **Ortak oEmbed / OpenGraph Meta Veri Çekimi ve Kütüphane Kaydı (`youtube_official`, `soundcloud_official`, `dailymotion_official`, `oembed_catalog`):**
   - YouTube, SoundCloud, Dailymotion ve standart `oEmbed` / `OpenGraph` destekleyen diğer tüm HTTPS medya bağlantılarından başlık, sanatçı, kapak görseli ve kanonik bağlantı tek ortak akışla çekilir.
   - Çekilen kayıtlar yerel SQLite kütüphanesine, favorilere ve çalma listelerine `official_external` olarak kaydedilebilir.
   - Ses ayrıştırma, izinsiz indirme, imza kırma veya arka plan oynatma kısıtını aşma yapılmaz; parça açıldığında sağlayıcının resmî uygulaması/oynatıcısı doğrulanan HTTPS bağlantıyla başlatılır.
2. **Resmî Açık Müzik API'leri ve Native Arka Plan Oynatma (`audius_official`, `internet_archive`, `rss_audio_feed`, `direct_audio_url`):**
   - **Audius Resmî REST API (`api.audius.co/v1`):** Hesap veya backend gerektirmeden canlı parça araması, URL çözümleme, kütüphaneye kayıt ve native arka plan/kilit ekranı oynatma (`authorized_stream`).
   - **Internet Archive Resmî JSON API (`archive.org`):** Açık lisanslı/kamu malı ses kayıtlarında canlı arama, parça listeleme, kütüphaneye kayıt ve native oynatma (`authorized_stream`).
   - **RSS / Podcast Ses Beslemeleri (`rss_audio_feed`):** Standart herkese açık XML `<enclosure type="audio/...">` akışlarını çözümleme, bölümleri oynatma ve hassas/süreli query parametresi içermeyen bölümleri kütüphaneye kaydetme.
   - **İzinli Doğrudan HTTPS Ses URL (`direct_audio_url`):** Geçici oturumda oynatma; `Expires` / AWS SigV4 `X-Amz-Expires` süre dolumu kontrolü (`URL_EXPIRED`); geçici URL veritabanına yazılmaz.

## 4. Yerel medya

Uygulamanın birincil ve tamamen çevrimdışı çalışan kaynağı:
- Kullanıcının cihazındaki ses dosyaları (Android MediaStore).
- Kullanıcının dosya seçiciyle açıkça içe aktardığı ses dosyaları.

## 5. FFmpeg ve yerel dönüştürme ilkesi

FFmpeg yalnızca izinli yerel medya dönüştürme senaryolarında (Faz 6) değerlendirilir. Eski `FFmpegKit` paketi eklenmez; AndroidX Media3 Transformer veya lisansı uygun güncel çözümler tercih edilir. İşlem iptal edilebilir olmalı ve orijinal dosyanın üzerine yazılmamalıdır.

## 6. Hata mesajları

- “Bu bağlantı için uygulama içi oynatma desteklenmiyor; yalnızca izinli adaptörler kullanılabilir.”
- “Bu içerik yalnızca sağlayıcının resmî oynatıcısında veya uygulamasında açılabilir.”
- “Bağlantının süresi dolmuş. Lütfen tekrar deneyin.”
- “Yerel ağ veya IP adreslerine yönlenen bağlantılar güvenlik nedeniyle reddedildi.”
- “Dosya biçimi desteklenmiyor.”

## 7. Kaynak entegrasyonu ve güvenlik kabul kriterleri

Her sağlayıcı adaptörü için:
1. Yalnızca standart portlu (443) herkese açık HTTPS bağlantıları kabul edilir; HTTP, kimlik bilgili URL, IP/localhost, homograph (`xn--`) ve SSRF yönlendirmeleri reddedilir.
2. oEmbed / API yönlendirmeleri ilgili sağlayıcı alan adına sabitlenir; `text/html` (JSON beklenen yerde) ve prototype pollution anahtarları reddedilir.
3. Oynatma ve indirme izinleri birbirinden ayrılır; `canDownloadAuthorizedMedia` izinsiz kaynaklarda daima `false` olur.
4. Geçici/imzalı stream URL'leri ve gizli token'lar SQLite veritabanına yazılmaz ve tanılama loglarında otomatik maskelenir.
5. Çevrimdışı ve zaman aşımı durumları uygulamayı çökertmeden güvenli fallback ile yönetilir.

## 8. Uygulanan adaptörler ve yetenek matrisi

| Adaptör (`id`) | Meta Veri | Canlı Arama | Native Arka Plan Oynatma | Kütüphane / Liste Kaydı | İndirme | Politika ve Güvenlik Sınırı |
|---|---|---|---|---|---|---|
| `youtube_official` | Resmî oEmbed (`/oembed`) | Hayır | Hayır (`official_external`) | Evet (video ID referansı) | Hayır | 11 karakterlik video ID & oEmbed host sabitleme; ses ayrıştırma/indirme yok. |
| `soundcloud_official` | Resmî oEmbed (`/oembed`) | Hayır | Hayır (`official_external`) | Evet (kanonik slug) | Hayır | Rezerve sayfalar reddedilir, oEmbed host sabitlenir; resmî oynatıcıya yönlendirir. |
| `dailymotion_official` | Resmî oEmbed (`/services/oembed`) | Hayır | Hayır (`official_external`) | Evet (video ID referansı) | Hayır | 5-12 karakterlik video ID & oEmbed host sabitleme; resmî oynatıcıya yönlendirir. |
| `oembed_catalog` | Standart oEmbed keşfi + OpenGraph `<meta>` | Hayır | Hayır (`official_external`) | Evet (kanonik HTTPS URL) | Hayır | Diğer tüm desteklenen HTTPS siteler için ortak meta veri çekici; stream kazıma yok. |
| `audius_official` | Resmî REST API (`api.audius.co/v1`) | Evet | Evet (`authorized_stream`) | Evet (yalnızca track ID) | Hayır | Stream URL anlık üretilir, SQLite'a geçici URL yazılmaz; host sabitlidir. |
| `internet_archive` | Resmî JSON API (`archive.org/metadata`) | Evet | Evet (`authorized_stream`) | Evet (`identifier/fileName`) | Hayır | Açık lisanslı/kamu malı ses dosyaları; path traversal ve host doğrulamalı. |
| `rss_audio_feed` | Standart RSS/XML `<enclosure>` | Hayır | Evet (`authorized_stream`) | Evet (imzasız/açık URL) | Hayır | En fazla 25 bölüm; HTTP/SSRF enclosure'lar atlanır; token/süreli URL SQLite'a yazılmaz. |
| `direct_audio_url` | Dosya adından (`parseFilenameMetadata`) | Hayır | Evet (`authorized_stream`) | Hayır (geçici oturum) | Hayır | `Expires` & AWS SigV4 süre dolumu (`URL_EXPIRED`) zorunlu; SQLite'a kaydedilmez. |
