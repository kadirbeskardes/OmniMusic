# OmniMusic

OmniMusic, kullanıcının yerel ses dosyalarını ve kullanım koşullarına uygun müzik kaynaklarını tek bir Android arayüzünde düzenlemesini hedefleyen, yerel öncelikli ve sunucusuz (backend'siz) bir müzik uygulamasıdır.

> **Önemli ürün kararı:** OmniMusic, farklı platformlardan gelen her URL'yi sınırsız biçimde indirip arka planda çalan evrensel bir indirici değildir. Her kaynak için resmi API/SDK, kullanım izni ve platform koşulları ayrı adapter'lar üzerinden değerlendirilir.

## Mimari ve Teknoloji Özeti

- **Hedef Platform:** Android-first (Expo Go hedeflenmez; **Expo Development Build** kullanılır)
- **Çatı:** Expo SDK 58 + React Native (`0.88.1`) + TypeScript (`strict`)
- **Navigasyon:** React Navigation (`@react-navigation/native`, `@react-navigation/native-stack`, `@react-navigation/bottom-tabs`)
- **Durum Yönetimi:** Zustand
- **Yerel Veri / Medya (sonraki fazlar):** Expo SQLite, Expo FileSystem, React Native Track Player, Kotlin native modül (updater / Android entegrasyonu)
- **Dağıtım / Güncelleme:** GitHub Pages statik manifest + GitHub Releases APK (backend/hesap/telemetri yok)

## Ortam ve Uygulama Kimlikleri

Ortam seçimi çalışma zamanında değil **build-time** (`APP_VARIANT`) ile belirlenir:

| Ayar             | Test (`main`)           | Production (`release`)                    |
| ---------------- | ----------------------- | ----------------------------------------- |
| `applicationId`  | `com.omnimusic.app.dev` | `com.omnimusic.app`                       |
| Uygulama Etiketi | `OmniMusic Test`        | `OmniMusic`                               |
| Veritabanı Adı   | `omnimusic-test.db`     | `omnimusic.db`                            |
| Debug Araçları   | Dahil (`src/debug/`)    | Metro çözümleme aşamasında bundle dışında |

## Geliştirme Komutları

```bash
# Bağımlılıkları kur
npm install

# TypeScript strict kontrolü
npm run typecheck

# ESLint ve Prettier doğrulaması
npm run lint
npm run format:check

# Unit testler
npm test

# Test ortamı Android prebuild ve Development Build derleme
npm run prebuild:test
npm run android:test

# Production bundle izolasyon doğrulaması (src/debug içermez)
npm run export:prod:android
npm run prebuild:prod
```

## Dokümantasyon Haritası

| Dosya                                     | İçerik                                                   |
| ----------------------------------------- | -------------------------------------------------------- |
| `docs/01-product-scope.md`                | Ürün amacı, MVP ve kapsam dışı özellikler                |
| `docs/02-architecture.md`                 | Teknoloji seçimi ve bileşen mimarisi                     |
| `docs/03-update-system.md`                | Uygulama içi APK güncelleme sistemi                      |
| `docs/04-update-manifest.md`              | `latest.json` sözleşmesi ve doğrulama                    |
| `docs/05-github-release-pipeline.md`      | Ücretsiz GitHub yayın süreci                             |
| `docs/06-security.md`                     | İmzalama, anahtar ve dosya güvenliği                     |
| `docs/07-media-source-policy.md`          | Platform adaptörleri ve kaynak kısıtları                 |
| `docs/08-data-model.md`                   | Yerel SQLite veri modeli                                 |
| `docs/09-ui-ux.md`                        | Ekranlar ve kullanıcı akışları                           |
| `docs/10-testing.md`                      | Test stratejisi ve kabul kriterleri                      |
| `docs/11-roadmap.md`                      | Aşamalı geliştirme planı                                 |
| `docs/12-cost-plan.md`                    | Sıfır maliyet hedefi ve ücretsiz servisler               |
| `docs/13-antigravity-instructions.md`     | Antigravity için ana proje talimatı                      |
| `docs/14-official-references.md`          | Resmî dokümantasyon bağlantıları                         |
| `docs/15-git-branch-policy.md`            | İki kalıcı branch (`main` ve `release`) politikası       |
| `docs/16-pr-workflow.md`                  | PR akışı, merge koşulları ve kontroller                  |
| `docs/17-manual-release-promotion.md`     | Test edilmiş değişikliklerin elle production'a taşınması |
| `docs/18-environment-isolation.md`        | Test ve production yapılandırma/kod ayrımı               |
| `docs/19-test-debug-tooling.md`           | Test uygulamasına özel debug paneli ve araçları          |
| `docs/20-ci-cd-branch-triggers.md`        | GitHub Actions tetikleyicileri ve dağıtım kuralları      |
| `docs/21-antigravity-git-instructions.md` | Antigravity için zorunlu Git/PR davranışı                |
| `examples/latest.json`                    | Örnek güncelleme manifesti                               |
| `examples/release-checklist.md`           | Sürüm yayın kontrol listesi                              |
| `.github/PULL_REQUEST_TEMPLATE.md`        | PR açıklama ve kontrol şablonu                           |
