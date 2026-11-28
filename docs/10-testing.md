# 10 — Test Stratejisi ve Kabul Kriterleri

## 1. Test katmanları

- Unit: version compare, manifest validation, URL validation, repository logic.
- Integration: SQLite repositories, updater service/native bridge.
- Android instrumentation: PackageInstaller handoff, permission states.
- Manual: farklı Android sürümleri, cihaz depolama ve ağ durumları.
- Regression: güncelleme sonrası yerel kütüphane korunması.

## 2. Updater test senaryoları

| Senaryo | Beklenen |
|---|---|
| Manifest sürümü daha yüksek | Update available |
| Sürüm aynı | Up to date |
| Remote versionCode düşük | Downgrade reddedilir |
| Yanlış appId | Manifest reddedilir |
| Bozuk JSON | Kurulum yok, uygulama çalışır |
| HTTPS olmayan URL | Reddedilir |
| Yanlış SHA-256 | APK silinir, kurulum yok |
| Yanlış sertifika | APK silinir, kurulum yok |
| APK boyutu manifestten farklı | Reddedilir |
| İnternet yok | Ana uygulama açılır |
| Kullanıcı kurulumdan vazgeçer | Uygulama çalışmaya devam eder |
| Bilinmeyen kaynak izni kapalı | Açıklama ve sistem ayarı yönlendirmesi |
| Disk alanı yok | Anlaşılır hata |
| İndirme yarıda kesilir | Güvenli iptal/yeniden deneme |
| Zorunlu güncelleme | Politika uyarınca kısıtlama |
| Güncelleme sonrası DB migration | Kullanıcı verisi korunur |

## 3. İki gerçek APK ile test

1. `1.0.0` / `versionCode 1` build et ve cihaza kur.
2. `1.0.1` / `versionCode 2` build et; aynı release keystore ile imzala.
3. Release asset ve manifest yayınla.
4. `1.0.0` uygulamasını aç.
5. Güncelleme bulmasını doğrula.
6. İndir ve Android kurulum ekranından onayla.
7. Uygulamanın `1.0.1` olduğunu doğrula.
8. Yerel playlist/favori verisinin korunduğunu doğrula.

## 4. Test cihazları

- En az bir Android 10 veya projenin minSdk düzeyine yakın cihaz.
- Android 13+ medya izinleri.
- Android 14/15/16 gibi güncel cihazlardan en az biri.
- Fiziksel cihazda bildirim, arka plan playback ve installer akışı.
- Emülatör updater kurulumunu tek başına kanıtlamaz.

## 5. Release gate

Aşağıdakiler tamamlanmadan release yapılmaz:
- Release build başarılı.
- APK imzası doğrulandı.
- Manifest şema doğrulaması başarılı.
- Hash ve boyut doğru.
- Updater testleri geçti.
- Uygulama verisi korunuyor.
- Crash/critical bug yok.
