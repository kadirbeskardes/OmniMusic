## PR hedefi

- [ ] `main` — Test ortamı
- [ ] `release` — Production ortamı (yalnızca kullanıcı tarafından seçilmiş kodlar)

## Değişiklik özeti

<!-- Ne değişti ve neden? -->

## Değişiklik türü

- [ ] Yeni özellik
- [ ] Hata düzeltmesi
- [ ] Refactor
- [ ] Performans
- [ ] Güvenlik
- [ ] Build / CI-CD
- [ ] Dokümantasyon

## Test kanıtı

- [ ] TypeScript / lint kontrolleri başarılı
- [ ] Unit testler başarılı
- [ ] Android build kontrolü başarılı
- [ ] İlgili manuel testler yapıldı

Test adımları ve sonuçları:

<!-- Test senaryolarını ve sonuçlarını yazın. -->

## Sadece `release` PR'ları için

> Bu bölüm production PR'larında doldurulmalıdır. `main`den otomatik veya toplu aktarım yapılmaz.

- Seçilmiş kaynak commit SHA'leri:
- Manuel port edilen değişiklikler:
- Dahil edilen özellikler:
- Bilerek dışarıda bırakılan özellikler:
- Gerekli bağımlı değişiklikler:
- Veri / SQLite şeması / dosya formatı etkisi:
- Production test kanıtı:
- Release note taslağı:

## Ortam izolasyonu

- [ ] Test yapılandırması production'a sızmıyor
- [ ] Debug-only modüller production kapsamına eklenmiyor
- [ ] Mock data veya test endpoint'i production'a dahil edilmiyor
- [ ] Secret veya kişisel veri commit edilmedi

## Risk ve geri alma

- Riskler:
- Geri alma / düzeltme yaklaşımı:

## Onay

- [ ] Bu PR'ın kapsamını ve hedef branch'ini kontrol ettim
- [ ] `release` hedefliyse yalnızca açıkça seçilmiş production değişiklikleri içeriyor
