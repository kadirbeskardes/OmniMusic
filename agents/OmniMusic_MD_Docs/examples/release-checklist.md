# OmniMusic Release Checklist

## Kod ve sürüm
- [ ] `versionName` artırıldı.
- [ ] `versionCode` önceki sürümden büyük.
- [ ] Değişiklik notları hazır.
- [ ] Lint ve TypeScript kontrolü geçti.
- [ ] Unit/integration testleri geçti.
- [ ] Release build başarılı.

## İmzalama
- [ ] Doğru release keystore kullanıldı.
- [ ] Keystore repoda değil.
- [ ] APK imza doğrulaması başarılı.
- [ ] Signing certificate fingerprint beklenen değerle aynı.

## Manifest
- [ ] `appId` doğru.
- [ ] `versionName` doğru.
- [ ] `versionCode` doğru.
- [ ] APK URL doğru.
- [ ] APK dosya boyutu doğru.
- [ ] SHA-256 doğru.
- [ ] Sertifika fingerprint doğru.
- [ ] JSON şema doğrulamasından geçti.

## Yayın
- [ ] GitHub Release oluşturuldu.
- [ ] APK asset yüklendi.
- [ ] `latest.json` yayınlandı.
- [ ] Pages URL'si dışarıdan açılıyor.
- [ ] Temiz cihazda güncelleme testi yapıldı.
- [ ] Güncelleme sonrası yerel kullanıcı verisi korundu.
- [ ] Önceki APK asset'i saklandı.
