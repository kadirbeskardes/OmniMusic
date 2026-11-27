# 05 — Ücretsiz GitHub Release ve CI/CD

## 1. Repo düzeni

En sade seçenek iki public repository kullanmaktır:

1. `OmniMusic`: Uygulama kaynak kodu ve GitHub Releases APK dosyaları.
2. `omnimusic-updates`: `latest.json` ve gerekiyorsa basit sürüm geçmişi; GitHub Pages ile yayınlanır.

Kaynak kodun public olmasını istemiyorsan:
- Uygulama deposunu private tutabilirsin.
- Ayrı küçük güncelleme deposu public olur.
- APK Release asset'i public indirme kaynağında olmalıdır.
- Public APK dağıtımı, uygulama paketinin ve binary'nin herkesçe indirilebileceği anlamına gelir.

## 2. Ücretsiz servisler

- GitHub Free kişisel hesap: public/private repo.
- GitHub Pages: public repo üzerinden ücretsiz statik hosting.
- GitHub Actions: public repo standard runner kullanımı ücretsiz.
- GitHub Releases: sürüm dosyaları için kullanılabilir; büyük trafik/çok büyük dosya dağıtımı için limitsiz CDN garantisi değildir.

GitHub'ın limit ve şartları değişebilir. Yayın öncesi resmi pricing ve Pages limits sayfaları kontrol edilmelidir.

## 3. İlk kurulum

1. GitHub hesabında uygulama reposu aç.
2. `omnimusic-updates` isimli public repo aç.
3. `latest.json` dosyasını ekle.
4. `index.html` gibi bir giriş dosyası ekle (Pages yayınlaması için).
5. Repo Settings → Pages → Deploy from a branch → `main` ve `/root` seç.
6. Yayın URL'sini açıp JSON'un erişilebilir olduğunu doğrula.
7. Uygulamada manifest URL'sini sabit konfigürasyona ekle.
8. APK Release URL'sini manifestte kullan.

## 4. Release akışı

1. Kodda `versionName` ve `versionCode` artır.
2. Testleri çalıştır.
3. Release build al.
4. APK'yı release signing key ile imzala.
5. APK imzasını doğrula.
6. SHA-256 ve dosya boyutunu hesapla.
7. GitHub Release oluştur: örneğin `v1.0.1`.
8. APK'yı Release Asset olarak yükle.
9. `latest.json` değerlerini gerçek build bilgileriyle güncelle.
10. Pages yayınını doğrula.
11. Temiz bir cihazda uygulamadan update akışını test et.

## 5. Otomasyon

İlk etapta manuel Release önerilir. İmza anahtarını güvenli yönetme süreci oturduktan sonra GitHub Actions ile otomatikleştir.

Otomatik pipeline gereksinimleri:
- Trigger: `v*` tag.
- Build: Android release APK.
- Secrets: base64 keystore, keystore password, key alias, key password.
- Secrets hiçbir loga yazılmamalı.
- Workflow izinleri minimum olmalı.
- Build çıktısı imza doğrulamasından geçmeli.
- Release asset yüklenmeli.
- Manifest sadece başarılı build ve asset upload sonrasında güncellenmeli.
- Workflow concurrency ile aynı anda iki release yayınlanması engellenmeli.

Public repo Actions kullanımının ücretsiz olması GitHub'ın mevcut politikasına bağlıdır. Private repo için aylık ücretsiz kullanım kotası vardır; aşımda ücret doğabilir. Yanlışlıkla ücret oluşmaması için billing limit/spending controls ayarlanmalıdır.

## 6. Neden APK'yı GitHub Pages'e koymuyoruz?

Pages statik web içeriği içindir. APK binary dosyalarını Release asset olarak tutmak daha uygundur. Pages yalnızca küçük JSON manifesti ve isteğe bağlı sürüm sayfası barındırır.

## 7. Rollback

- Önceki APK Release asset'i silinmemeli.
- Ancak eski versionCode yeni sürümden küçük olduğu için uygulama içi normal updater downgrade yapmamalı.
- Hatalı release durumunda yeni, daha yüksek versionCode ile düzeltme yayınlanmalı.
- Eski sürüme dönüş yalnızca geliştirici/test prosedürüyle yapılmalı.
