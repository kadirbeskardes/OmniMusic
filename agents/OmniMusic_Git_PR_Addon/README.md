# OmniMusic — Git ve PR Dokümantasyonu Eki

Bu paket, OmniMusic'in iki kalıcı branch'li geliştirme ve yayın politikasını tanımlar. Dosyalar ana dokümantasyon deposunda aynı yollarla birleştirilmek üzere hazırlanmıştır.

## Temel karar

- Kalıcı branch sayısı **iki**: `main` ve `release`.
- `main`, test ortamının kaynak branch'idir. `main`e merge edilen her PR sonrasında test build'i alınır.
- `release`, production ortamının kaynak branch'idir. `release`e merge edilen her PR sonrasında production build'i alınır.
- `main` ile `release` arasında otomatik merge, sync, cherry-pick, PR açma veya kod taşıma yoktur.
- Production'a hangi kodların gireceğini kullanıcı belirler ve `release` hedefli PR'ı manuel hazırlar.
- Test/debug araçları yalnızca test uygulamasına dahil edilir; production paketine alınmaz.

## Dosyalar

| Dosya | Amaç |
|---|---|
| `docs/15-git-branch-policy.md` | Branch'lerin amacı ve koruma kuralları |
| `docs/16-pr-workflow.md` | PR akışı, merge koşulları ve kontroller |
| `docs/17-manual-release-promotion.md` | Test edilmiş değişikliklerin elle seçilerek production'a taşınması |
| `docs/18-environment-isolation.md` | Test ve production yapılandırma/kod ayrımı |
| `docs/19-test-debug-tooling.md` | Test uygulamasına özel debug paneli ve araçları |
| `docs/20-ci-cd-branch-triggers.md` | GitHub Actions tetikleyicileri ve dağıtım kuralları |
| `docs/21-antigravity-git-instructions.md` | Antigravity için zorunlu Git/PR davranışı |
| `.github/PULL_REQUEST_TEMPLATE.md` | PR açıklama ve kontrol şablonu |

## Ana dokümantasyona ekleme

Bu ZIP, önceki ana dokümantasyon ZIP'inin içeriğini değiştirmez; yeni belgeler için ek pakettir. Ana proje dokümanlarına entegre ederken `docs/` içindeki dosyaları mevcut `docs/` klasörüne, `.github/PULL_REQUEST_TEMPLATE.md` dosyasını ise proje kökündeki `.github/` klasörüne kopyalayın. Ana `README.md` içindeki dokümantasyon listesine bu dosyaları ekleyin.

## Önemli uygulama notu

Bu paket politika ve uygulama şartlarını tanımlar; henüz `.github/workflows/*.yml` dosyalarını üretmez. Antigravity'den workflow'ları oluşturması istendiğinde `docs/20-ci-cd-branch-triggers.md` kurallarına birebir uyması gerekir.
