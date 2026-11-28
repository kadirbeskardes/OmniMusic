# 11 — Geliştirme Yol Haritası

Antigravity her fazı ayrı tamamlamalıdır. Bir fazın kabul kriterleri geçmeden sonraki faza geçilmemelidir.

## Faz 0 — Proje temeli
- Expo/React Native TypeScript projesi.
- Android applicationId kararı.
- Lint, formatting, TypeScript strict.
- Navigation ve tema.
- Git repo ve dokümantasyon.

**Çıktı:** Android'e kurulabilen boş uygulama.

## Faz 1 — Yerel müzik MVP
- Android medya izinleri.
- MediaStore/dosya seçici entegrasyonu.
- SQLite şeması ve migration.
- Kütüphane listesi.
- Track metadata.
- Basit playback.

**Çıktı:** Yerel dosyaları listeleyen ve oynatan uygulama.

## Faz 2 — Tam oynatıcı
- RNTP yapılandırması.
- Queue, seek, shuffle, repeat.
- Background playback.
- Bildirim ve lockscreen kontrolleri.
- Audio focus ve headset davranışı.

**Çıktı:** Ekran kapalıyken de yerel müzik çalabilen uygulama.

## Faz 3 — Kütüphane özellikleri
- Favoriler.
- Çalma listeleri.
- Geçmiş.
- Arama ve sıralama.
- Veritabanı migration testleri.

**Çıktı:** Kullanılabilir yerel müzik yöneticisi.

## Faz 4 — Güncelleme altyapısı
- GitHub Pages manifest.
- UpdateService.
- Kotlin installer module.
- İndirme progress.
- SHA-256 doğrulama.
- İmza fingerprint doğrulama.
- Sistem kurulum ekranı.
- Manuel ve otomatik kontrol.

**Çıktı:** Gerçek iki sürüm arasında uygulama içi güncelleme.

## Faz 5 — Platform adapter'ları
Her sağlayıcıyı tek tek araştır:
- Resmi API/SDK var mı?
- Oynatma izinleri ne?
- İndirme/önbellek izni var mı?
- Authentication gerekiyor mu?
- Kullanım şartları ve marka yönergeleri ne?

Yalnızca izinli ve teknik olarak sürdürülebilir adapter geliştir.

**Çıktı:** Sınırlamaları açıkça belirtilmiş sağlayıcı entegrasyonları.

## Faz 6 — Yerel dönüştürme
- Yalnızca izinli yerel medya.
- Media3 Transformer veya lisansı uygun güncel çözüm.
- İşlem progress/cancel.
- Orijinal dosyayı koruma.
- Büyük dosya ve pil testleri.

**Çıktı:** Kullanıcının izinli yerel dosyalarını dönüştürme.

## Faz 7 — Stabilizasyon
- Crash ve performans.
- Accessibility.
- Battery/network.
- Release checklist.
- Kullanıcı dokümantasyonu.

## Öncelik

Önce yerel müzik + oynatma + güncelleme sistemi tamamlanmalıdır. Tüm platformlardan medya çıkarma gibi belirsiz ve kısıtlı alanlar MVP'yi bloke etmemelidir.
