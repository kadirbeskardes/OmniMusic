# Test ve Production Ortam İzolasyonu

## 1. Amaç

Test ve production yalnızca farklı etiketlere sahip aynı APK olmamalıdır. Uygulama kimliği, yapılandırma, imzalama, veri alanı, güncelleme kanalı ve derleme davranışı ayrılmalıdır.

Ortam seçimi çalışma zamanında kullanıcı tarafından değiştirilen bir ayar değil, build-time kararı olmalıdır.

## 2. Uygulama kimlikleri

Önerilen kimlikler:

| Ayar | Test | Production |
|---|---|---|
| Application ID | `com.omnimusic.app.dev` | `com.omnimusic.app` |
| Uygulama etiketi | `OmniMusic Test` | `OmniMusic` |
| Build variant | `testRelease` | `productionRelease` |
| İmzalama | Expo test debug keystore (`debug.keystore`) | Kalıcı production key'i |
| Güncelleme kanalı | Test (`updates/test/update-manifest.json` + `test-latest` pre-release) | Production `latest.json` |
| Debug araçları | Dahil | Bundle dışında |

Android'de farklı `applicationId` kullanılması iki uygulamanın aynı cihazda yan yana kurulmasını ve verilerinin birbirinden ayrılmasını sağlar.

## 3. Ortam yapılandırması

Ortam yapılandırmaları ayrı dosyalarda tanımlanmalıdır. Örnek kavramsal yapı:

```text
src/
  environments/
    test/
      app-config.ts
      logging.ts
      update-channel.ts
    production/
      app-config.ts
      logging.ts
      update-channel.ts
```

Ortam yapılandırmasında en az şu alanlar bulunur:

- Environment adı ve uygulama etiketi.
- Application ID / bundle kimliği.
- Log seviyesi.
- Debug araçlarının etkin olup olmadığı.
- Güncelleme manifesti adresi.
- Kullanılan servis/provider ayarları.
- Test/mock servislerinin izinli olup olmadığı.

OmniMusic'in ilk sürümü backend'siz tasarlandığı için sırf ortam ayrımı adına hayali bir backend veya API endpoint'i oluşturulmamalıdır. Yalnızca gerçekten kullanılan servis/provider ayarları tanımlanır.

## 4. Kod ayrımı

Ortak ürün kodu tekrar kullanılmalıdır. Test ve production için iki ayrı ve kopyalanmış uygulama kod tabanı oluşturulmamalıdır.

Buna karşılık test-only araçlar production bağımlılık grafiğine girmemelidir:

```text
src/
  core/                 # Ortak ürün altyapısı
  features/             # Ortak ve onaylı ürün özellikleri
  environments/
    test/               # Test build yapılandırması
    production/         # Production build yapılandırması
  debug/                # Yalnızca test entrypoint'inin import ettiği modüller
```

Sadece ekranda saklamak veya menü öğesini gizlemek yeterli değildir. Production entrypoint'i `debug/`, mock data, hata simülasyonu veya inspector modüllerini import etmemelidir. Build çıktısında bu modüllerin bulunmadığı doğrulanmalıdır.

## 5. Veri ve depolama izolasyonu

Farklı application ID'ler Android'in uygulama sandbox'larını ayırır. Yine de test ve production için ayrı veritabanı adı, dosya yolu, cache/indirilenler politikası ve test fixture'ları açıkça tanımlanmalıdır.

- Test verileri production veritabanına kopyalanmamalıdır.
- Test reset/seed araçları yalnızca test uygulamasının depolamasında çalışmalıdır.
- Test build'i production APK'sının yerel dosyalarına erişmeyi denememelidir.
- Gerçek kullanıcı kütüphanesi, çalma listeleri veya indirilmiş medya test fixture'ı olarak kullanılmamalıdır.

## 6. Güncelleme izolasyonu

- Production uygulaması yalnızca production manifestini kontrol eder.
- Test uygulaması production `latest.json` dosyasını veya production `v*` / `releases/latest` sürümlerini değiştiremez.
- Test build'leri GitHub Actions Artifacts yanında yalnızca ayrı `test-latest` GitHub Pre-release (`--prerelease`) ve `updates/test/update-manifest.json` kanalı üzerinden dağıtılır.
- Production manifesti ancak APK başarıyla derlenip imza/hash doğrulaması tamamlandıktan sonra güncellenir.

## 7. Secret ve imza güvenliği

- Production keystore ve parolaları Git deposuna veya APK'ya koyulmaz.
- GitHub Actions production secrets yalnızca production workflow tarafından kullanılır.
- Test imzası production imzasından farklıdır.
- Expo `EXPO_PUBLIC_*` veya benzeri client-side değişkenler gizli anahtar saklama yeri değildir; derlemeye gömülebilirler.
- Hiçbir kullanıcıya ait token, şifre veya hassas veri loglara yazılmaz.

## 8. Üretim öncesi kontroller

Production paketi için:

- `applicationId` production kimliği olmalı.
- Production imzası doğrulanmalı.
- Test manifest URL'si veya test servis yapılandırması kalmamalı.
- Debug paneli, inspector, mock data ve test yardımcı kodları pakette bulunmamalı.
- Production güncelleme kanalı seçilmiş olmalı.
- Test ve production veritabanları/yerel dosyaları ayrılmış olmalı.
