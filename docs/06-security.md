# 06 — Güvenlik ve Gizli Bilgiler

## 1. Android uygulama imzası

Android, kurulu uygulamanın üzerine güncelleme kurulurken package identity ve imza uyumunu denetler. Aynı uygulamayı güncellemek için aynı imzalama kimliği korunmalıdır.

### Yapılacaklar
- Release keystore oluştur.
- Keystore'u en az iki güvenli yerde yedekle.
- Parolaları password manager veya güvenli çevrimdışı yerde sakla.
- Keystore'u Git'e commit etme.
- `.gitignore` içine `*.jks`, `*.keystore`, `keystore.properties`, `*.p12` ekle.
- Debug key ile yayınlanmış ilk APK'yı gerçek kullanıcı dağıtımına çıkarma.
- Release key kaybolursa mevcut kullanıcıları güncelleme problemi yaşayacağını kabul et.

## 2. GitHub Actions secrets

Örnek secret isimleri:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Secret değerleri:
- Kaynak kodda bulunmaz.
- `echo` ile loglanmaz.
- Workflow çıktısına yazılmaz.
- Pull request kaynaklı güvenilmeyen kodun erişimine açılmaz.
- Sadece release job'ında kullanılır.

## 3. APK doğrulaması

En az iki kontrol:
1. SHA-256: manifestteki dosya hash'iyle birebir eşleşmeli.
2. Android signing certificate: ilk sürümde uygulamaya sabitlenmiş beklenen fingerprint ile eşleşmeli.

İlave kontroller:
- Package name eşleşmesi.
- Manifest versionCode ile APK versionCode eşleşmesi.
- Manifest dosya boyutu eşleşmesi.
- APK'nın beklenen ABI/split formatında olması.

## 4. Ağ güvenliği

- Yalnızca HTTPS.
- Manifest URL'si sabit ve uygulamanın kontrolünde.
- APK host allowlist'i.
- Redirect zincirinde HTTPS dışına çıkma.
- Timeout ve maksimum dosya boyutu.
- Sertifika doğrulamasını kapatma yok.
- Kullanıcıdan GitHub token veya kişisel erişim token'ı isteme yok.

## 5. Yerel veri

- Kullanıcı kütüphanesi cihazda tutulur.
- Hassas kullanıcı bilgisi toplanmaz.
- MVP'de analitik/telemetri yok.
- Loglar URL içindeki token, query parametreleri, cookie ve kişisel verileri maskelemeli.
- İçe aktarılan dosya adları güvenilmeyen input kabul edilmeli.
- Path traversal önlenmeli.

## 6. Güncelleme saldırı senaryoları

| Tehdit | Koruma |
|---|---|
| APK transferinde bozulma | SHA-256 |
| Sahte APK | İmza sertifikası fingerprint kontrolü |
| Manifest bozulması | Şema doğrulama, HTTPS, güvenli hata |
| Eski sürüme düşürme | versionCode ve minimumSupportedVersionCode |
| Yanlış package | appId/package name kontrolü |
| Aşırı büyük dosya | sizeBytes limiti ve indirme limiti |
| Secret sızıntısı | GitHub Secrets, log maskeleme |
| Keystore kaybı | Şifreli yedek ve kurtarma prosedürü |

## 7. Tehdit modelinin sınırı

GitHub hesabının ele geçirilmesi, manifest ve release varlıklarının değiştirilmesi gibi olaylar için yalnızca HTTPS ve SHA-256 yeterli değildir. Sabitlenmiş APK imza sertifikası ikinci bir savunma katmanıdır. GitHub hesabında 2FA/passkey etkinleştirilmeli, release yetkileri sınırlandırılmalıdır.
