# 04 — Update Manifest Sözleşmesi

## 1. Dosya

Dosya adı: `latest.json`

Önerilen barındırma: GitHub Pages public repository.

## 2. Örnek

```json
{
  "schemaVersion": 1,
  "appId": "com.yourname.omnimusic",
  "versionName": "1.0.1",
  "versionCode": 2,
  "minimumSupportedVersionCode": 1,
  "mandatory": false,
  "publishedAt": "2026-11-27T12:00:00Z",
  "apk": {
    "url": "https://github.com/OWNER/OmniMusic/releases/download/v1.0.1/OmniMusic-1.0.1.apk",
    "fileName": "OmniMusic-1.0.1.apk",
    "sizeBytes": 12345678,
    "sha256": "REPLACE_WITH_64_CHARACTER_LOWERCASE_SHA256",
    "signingCertificateSha256": "REPLACE_WITH_CERTIFICATE_FINGERPRINT"
  },
  "releaseNotes": [
    "Oynatıcı kararlılığı iyileştirildi.",
    "Güncelleme sistemi eklendi."
  ],
  "minimumAndroidSdk": 24
}
```

Bu örnek değerleriyle canlı yayına alınmamalıdır. `OWNER`, package name, hash, boyut ve sertifika fingerprint gerçek değerlerle değiştirilmelidir.

## 3. Alan kuralları

| Alan | Tip | Zorunlu | Kural |
|---|---|---:|---|
| schemaVersion | integer | Evet | Desteklenmeyen şemada güvenli biçimde reddet |
| appId | string | Evet | Android applicationId ile birebir aynı |
| versionName | string | Evet | Kullanıcıya gösterim |
| versionCode | integer | Evet | Pozitif ve monoton artan |
| minimumSupportedVersionCode | integer | Evet | Desteklenen en düşük sürüm |
| mandatory | boolean | Evet | Varsayılan false |
| publishedAt | ISO-8601 | Evet | UTC önerilir |
| apk.url | HTTPS URL | Evet | İzin verilen GitHub Release hostu |
| apk.fileName | string | Evet | Beklenen APK adı |
| apk.sizeBytes | integer | Evet | Pozitif; indirme sonrası eşleşmeli |
| apk.sha256 | hex string | Evet | 64 karakter |
| apk.signingCertificateSha256 | hex string | Evet | Sertifika fingerprint |
| releaseNotes | string[] | Evet | Boş olabilir |
| minimumAndroidSdk | integer | Evet | Cihaz uyumluluğu |

## 4. İstemci doğrulamaları

- `schemaVersion` desteklenen değer olmalı.
- `appId` uygulamanın package name'iyle aynı olmalı.
- `versionCode` pozitif integer olmalı.
- `apk.url` HTTPS olmalı ve allowlist hostlardan gelmeli.
- `fileName` path traversal karakterleri içermemeli.
- `sizeBytes` makul uygulama sınırını aşmamalı.
- SHA-256 biçimi doğrulanmalı.
- `releaseNotes` uzunluğu UI sınırlandırmasına tabi olmalı.
- Bilinmeyen zorunlu alan/şema versiyonu varsa kurulum yapılmamalı.

## 5. Manifest güncelleme ilkesi

Release yayınlanmadan önce APK oluşturulmalı ve imzalanmalıdır. Sonra gerçek APK hash, boyut, versionName, versionCode ve imza fingerprint bilgileri çıkarılmalı; manifest güncellenmeli ve en son GitHub Pages'e yayınlanmalıdır.

Manifest, henüz hazır olmayan veya yanlış hash'e sahip bir APK'yı işaret etmemelidir.

## 6. Güven ve imza

Manifest HTTPS üzerinden gelir. Manifestin kendisi imza kontrolünün yerine geçmez. APK'nın Android imzası ve sabitlenmiş sertifika fingerprint'i doğrulanmalıdır. İleri aşamada manifestin ayrıca Ed25519 gibi bir anahtarla imzalanması düşünülebilir; private signing key uygulamaya veya public repo'ya konulamaz.
