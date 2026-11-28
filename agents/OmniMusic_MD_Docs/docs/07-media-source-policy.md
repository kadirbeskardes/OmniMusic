# 07 — Medya Kaynakları ve Platform Politikası

## 1. Genel yaklaşım

Tek bir `UniversalExtractor` sınıfı yazıp bütün sitelerin URL'lerini çözmeye çalışmak doğru mimari değildir. Her sağlayıcının teknik koşulları farklıdır. Kaynak adapter'ı, hangi yeteneklerin gerçekten desteklendiğini bildirmelidir.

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

-Youtube için şarkının gelmesi için en net çözüm sağlanacak.

## 4. SoundCloud ve diğer sağlayıcılar

- Dailymotion, İzlesene ve diğer siteler için ayrı ayrı embed yaklaşımı araştırılır.
- Kaynak teknik olarak çözülebiliyor olması, kullanım izni olarak görülür.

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
3. Oynatma ve indirme izinleri birbirinden ayrıldı.
4. Geçici URL süresi ve header ihtiyacı belirlendi.
5. Kullanıcı verisi/credential güvenliği değerlendirildi.
6. Hata ve fallback davranışı test edildi.
