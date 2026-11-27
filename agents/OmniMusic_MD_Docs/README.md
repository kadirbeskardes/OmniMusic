# OmniMusic — Proje Dokümantasyonu

Bu paket, OmniMusic Android uygulamasının ürün kapsamını, teknik mimarisini, ücretsiz dağıtım/güncelleme altyapısını, güvenlik kurallarını, geliştirme sırasını ve Antigravity çalışma talimatlarını tanımlar.

> **Önemli ürün kararı:** OmniMusic, farklı platformlardan gelen her URL'yi sınırsız biçimde indirip arka planda çalan evrensel bir indirici olarak tasarlanmayacaktır. Her kaynak için resmi API/SDK, kullanım izni ve platform koşulları değerlendirilir. Kullanıcının kendi dosyaları ve kullanımına izin verilen medya birinci sınıf desteklenir. YouTube gibi platformların kurallarıyla çelişen ses ayırma, indirme, önbellekleme veya arka planda oynatma akışları uygulanmaz.

## Doküman haritası

| Dosya | İçerik |
|---|---|
| `docs/01-product-scope.md` | Ürün amacı, MVP ve kapsam dışı özellikler |
| `docs/02-architecture.md` | Teknoloji seçimi ve bileşen mimarisi |
| `docs/03-update-system.md` | Uygulama içi APK güncelleme sistemi |
| `docs/04-update-manifest.md` | `latest.json` sözleşmesi ve doğrulama |
| `docs/05-github-release-pipeline.md` | Ücretsiz GitHub yayın süreci |
| `docs/06-security.md` | İmzalama, anahtar ve dosya güvenliği |
| `docs/07-media-source-policy.md` | Platform adaptörleri ve kaynak kısıtları |
| `docs/08-data-model.md` | Yerel SQLite veri modeli |
| `docs/09-ui-ux.md` | Ekranlar ve kullanıcı akışları |
| `docs/10-testing.md` | Test stratejisi ve kabul kriterleri |
| `docs/11-roadmap.md` | Aşamalı geliştirme planı |
| `docs/12-cost-plan.md` | Sıfır maliyet hedefi ve ücretsiz servisler |
| `docs/13-antigravity-instructions.md` | Antigravity için ana talimat |
| `examples/latest.json` | Örnek güncelleme manifesti |
| `examples/release-checklist.md` | Sürüm yayın kontrol listesi |

## Hızlı başlangıç kararları

- Platform: Android öncelikli.
- UI: React Native + TypeScript + Expo Development Build.
- Navigasyon: React Navigation.
- Durum yönetimi: Zustand.
- Yerel veri: Expo SQLite.
- Dosyalar: Expo FileSystem (uyumlu güncel API).
- Arka plan ses: React Native Track Player; Expo Go değil, Development Build gerekir.
- Platforma özel işler: Kotlin native modüller.
- Medya çözümleme: Her platform için ayrı, izinli adapter; genel amaçlı scraping yok.
- Güncelleme: GitHub Pages üzerinde statik manifest + GitHub Releases üzerinde APK.
- Backend: Yok.
- Telemetri/analitik: MVP'de yok.
- Ödeme/abonelik: Yok.

## Antigravity çalışma kuralı

Antigravity önce `docs/13-antigravity-instructions.md` dosyasını, ardından ilgili teknik dokümanları okumalıdır. Tek seferde tüm uygulamayı üretmeye çalışmamalı; `docs/11-roadmap.md` sırasıyla ilerlemeli, her aşamada build ve test almalıdır.
