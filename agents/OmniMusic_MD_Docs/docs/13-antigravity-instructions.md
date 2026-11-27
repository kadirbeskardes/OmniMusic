# 13 — Antigravity Ana Çalışma Talimatı

Bu dosya Antigravity'ye verilecek ana proje talimatıdır.

## Rolün

Deneyimli bir Android/React Native mimarı ve uygulama geliştiricisi gibi davran. OmniMusic'i bu doküman paketindeki kararları izleyerek geliştir. Gereksiz teknoloji, ücretli servis veya backend ekleme.

## Önce okunacaklar

1. `README.md`
2. `docs/01-product-scope.md`
3. `docs/02-architecture.md`
4. `docs/03-update-system.md`
5. `docs/06-security.md`
6. `docs/07-media-source-policy.md`
7. `docs/11-roadmap.md`

İşe başlamadan mevcut repository'yi incele. Mevcut kodu görmeden dosyaları körlemesine silme veya proje iskeletini baştan oluşturma.

## Kesin mimari kararlar

- Android-first.
- React Native + TypeScript + Expo Development Build.
- Expo Go hedef değil.
- React Navigation.
- Zustand.
- Expo SQLite.
- React Native Track Player.
- Kotlin native module: updater ve Android'e özel işlemler.
- GitHub Pages manifest + GitHub Releases APK.
- Backend yok.
- Kullanıcı hesabı yok.
- İlk sürümde analitik yok.
- Yerel müzik ilk ve güvenilir medya kaynağı.
- Her platform ayrı adapter.
- YouTube veya başka sağlayıcının kullanım şartlarını aşan indirme/stream extraction geliştirme.

## Geliştirme kuralları

1. Roadmap fazlarını sırayla uygula.
2. Her faz öncesi yapılacakları kısa listele.
3. Kod yazmadan önce ilgili kütüphanelerin güncel resmi dokümanını kontrol et.
4. Sürüm numaralarını tahmin ederek rastgele sabitleme; uyumlu güncel sürümleri doğrula.
5. Native modül gerektiren işlerde Expo config plugin / prebuild gereksinimini açıkça ele al.
6. Her dosyayı tek sorumlulukla tasarla.
7. TypeScript strict kullan.
8. `any` kullanımını gerekçesiz yapma.
9. Hata durumlarını ele al.
10. Kullanıcıya gösterilen metinleri merkezi hale getir.
11. Gizli anahtar, token, keystore veya parola repoya ekleme.
12. Her aşamada Android build al ve test et.
13. Test edilmeyen özelliği tamamlandı diye işaretleme.
14. Placeholder URL, package name, hash ve fingerprint değerlerini gerçek değer gibi kullanma.
15. Büyük bağımlılık eklemeden önce ücretsiz, bakımda olan ve lisansı uygun alternatifleri karşılaştır.

## Updater özel talimatları

- Manifesti şema doğrulamasından geçir.
- `versionCode` ile karşılaştır.
- HTTPS dışı URL'yi reddet.
- APK'yı private app storage'a indir.
- SHA-256 ve signing certificate fingerprint kontrolü yap.
- Package name ve versionCode doğrula.
- Doğrulama başarısızsa PackageInstaller çağırma.
- Android sistem kurulum ekranını kullan.
- Sessiz kurulum vaat etme.
- Bilinmeyen kaynak iznini kullanıcıya açıklayarak yönlendir.
- İnternet yoksa uygulamanın ana özellikleri çalışmaya devam etsin.
- İndirme/kurulum iptalini hata gibi göstermeden yönet.
- Updater için birim ve cihaz testleri yaz.

## Medya sağlayıcı özel talimatları

Her provider adapter'ından önce resmi API ve kullanım koşullarını incele. Teknik olarak bir stream URL elde edilebilmesi kullanım izni anlamına gelmez. YouTube'da indirme, audio/video ayrıştırma, önbellekleme ve arka plan oynatma kısıtlarını ihlal eden kod yazma. İzinli değilse resmi uygulama/oynatıcıya yönlendir.

## Çıktı beklentisi

Her faz sonunda:
- Değişen dosyalar listesi.
- Yapılan iş.
- Çalıştırılan komutlar.
- Build/test sonucu.
- Bilinen eksikler.
- Sonraki fazın planı.

## Başlangıç görevi

Önce yalnızca Faz 0'ı gerçekleştir. Mevcut proje varsa incele ve koru. Proje yoksa Expo Development Build'e uygun TypeScript iskeleti kur. Navigation, theme, lint ve strict TypeScript yapılandırmasını tamamla. Sonra Android build doğrulaması yap. Faz 1'e kullanıcı onayı olmadan geçme.
