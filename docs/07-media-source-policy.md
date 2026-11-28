# 07 — Medya Kaynakları ve Platform Politikası

## 1. Genel yaklaşım

Tek bir `UniversalExtractor` sınıfı yazıp bütün sitelerin URL'lerini çözmeye çalışmak doğru mimari değildir. Her sağlayıcının teknik ve hukuki koşulları farklıdır. Kaynak adapter'ı, hangi yeteneklerin gerçekten desteklendiğini bildirmelidir.

## 2. Provider interface taslağı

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

`ProviderResult` şunları içerebilir:
- `providerId`
- `providerContentId`
- `title`
- `artist`
- `thumbnailUrl`
- `durationMs`
- `playbackMode`: `local`, `officialExternal`, `authorizedStream`, `unsupported`
- `streamUrl` yalnızca izinli ve geçici akış URL'si varsa
- `expiresAt` geçici URL için
- `reason` desteklenmeme sebebi

## 3. YouTube

YouTube API/oynatıcı politikaları indirme, ses/video ayrıştırma, önbelleğe alma ve arka planda oynatma gibi davranışlara kısıtlamalar getirir. Bu nedenle:
- YouTube URL'sinden audio-only stream çıkarıp RNTP ile arka planda oynatma özelliği geliştirilmemeli.
- YouTube içeriğini MP3'e dönüştürme/indirme özelliği sunulmamalı.
- Uygun resmi YouTube Player/uygulama akışına yönlendirme değerlendirilebilir.
- Resmi API koşulları ve marka yönergeleri güncel olarak kontrol edilmelidir.

## 4. SoundCloud ve diğer sağlayıcılar

- Resmi API erişimi ve uygulama kullanım şartları kontrol edilmeden entegrasyon yapılmaz.
- API'nin izin verdiği oynatma biçimi dışında dosya indirme veya saklama yapılmaz.
- Dailymotion, İzlesene ve diğer siteler için ayrı ayrı resmi API/SDK veya izinli embed yaklaşımı araştırılır.
- Kaynak teknik olarak çözülebiliyor olması, kullanımın izinli olduğu anlamına gelmez.

## 5. Yerel medya

MVP'nin güvenilir ana kaynağı:
- Kullanıcının cihazındaki ses dosyaları.
- Kullanıcının sahip olduğu veya kullanma/dönüştürme izni bulunan dosyalar.
- Android MediaStore üzerinden erişilen dosyalar.
- Kullanıcının dosya seçiciyle açıkça seçtiği medya.

## 6. FFmpeg

FFmpeg yalnızca izinli yerel medya dönüştürme gibi kullanım senaryolarında değerlendirilmelidir. FFmpegKit eski paketinin emekliye ayrıldığı dikkate alınmalı; eski bağımlılık doğrudan eklenmemelidir. AndroidX Media3 Transformer veya güvenilir, güncel ve lisans koşulları uygun alternatifler değerlendirilmelidir.

FFmpeg kullanılacaksa:
- Lisans yükümlülükleri incelenmeli.
- Uygulamaya dahil edilen codec'ler belgelenmeli.
- Boyut ve pil kullanımı dikkate alınmalı.
- İşlem iptal edilebilir olmalı.
- Orijinal dosya üzerine yazılmamalı.

## 7. Hata mesajları

Örnek:
- “Bu bağlantı için uygulama içi oynatma desteklenmiyor.”
- “Bu içerik yalnızca sağlayıcının resmi oynatıcısında açılabilir.”
- “Kaynak bu içerik için indirmeye izin vermiyor.”
- “Bağlantının süresi dolmuş. Lütfen tekrar deneyin.”
- “Dosya biçimi desteklenmiyor.”

## 8. Kaynak entegrasyonu kabul kriterleri

Her yeni sağlayıcı için:
1. Resmi doküman ve kullanım şartları incelendi.
2. Kimlik doğrulama yöntemi tanımlandı.
3. Oynatma ve indirme izinleri birbirinden ayrıldı.
4. Geçici URL süresi ve header ihtiyacı belirlendi.
5. Kullanıcı verisi/credential güvenliği değerlendirildi.
6. Hata ve fallback davranışı test edildi.
