# Pull Request (PR) İş Akışı

## 1. Genel ilkeler

- `main` ve `release` dışında kalıcı branch yoktur.
- `main` PR'ları test geliştirme akışıdır.
- `release` PR'ları production'a manuel seçilmiş kodları taşır.
- Her iki hedef branch için de PR açılması ve merge edilmesi zorunludur.
- Merge öncesi CI doğrulamaları çalışır. APK'nın dağıtımı ise yalnızca hedef branch'e merge sonrasında yapılır.

## 2. Feature/fix → `main`

1. Geliştirici `main` tabanlı geçici bir feature/fix branch'i oluşturur.
2. Değişikliği geliştirir ve yerel kontrolleri çalıştırır.
3. `main` hedefli PR açar.
4. PR doğrulamaları çalışır: format/lint, TypeScript, unit test, gerekli Android derleme kontrolleri ve değişiklik kapsamı incelemesi.
5. İnsan incelemesi ve zorunlu kontroller tamamlanınca PR `main`e merge edilir.
6. Merge commit'ini izleyen `main` push olayı test build workflow'unu çalıştırır.
7. Test APK'sı Actions Artifact olarak yüklenir. Test build'i production Release veya production güncelleme manifestine dokunmaz.

## 3. Manuel production PR → `release`

1. Kullanıcı production'a çıkarmak istediği değişiklikleri belirler.
2. Kullanıcı `release` tabanlı geçici bir `promotion/*` branch oluşturur.
3. Seçilen değişiklikleri bu branch'e kendisi taşır. Taşıma `cherry-pick`, manuel port veya gerekli dosya/commit'lerin kontrollü uygulanmasıyla yapılabilir.
4. Kullanıcı PR açıklamasında hangi özelliklerin ve commit'lerin seçildiğini, hangi bağımlılıkların gerektiğini ve nelerin özellikle dışarıda bırakıldığını belirtir.
5. `release` hedefli PR açılır.
6. CI yalnızca seçilmiş değişiklikleri ve production yapılandırmasını doğrular.
7. İnsan incelemesi ve açık production onayı sonrası PR merge edilir.
8. `release` push olayı production build workflow'unu çalıştırır.
9. Başarılı üretim ve imza kontrollerinden sonra GitHub Release ve production `latest.json` güncellenir.

## 4. PR açılması ile build yayınlanmasının farkı

PR açıldığında veya commit push edildiğinde test/lint gibi doğrulama işleri çalışabilir. Bu, kullanıcılara dağıtılabilir APK yayınlanacağı anlamına gelmez.

| Olay | CI doğrulaması | APK dağıtımı |
|---|---|---|
| PR açıldı/güncellendi → `main` | Evet | Hayır |
| PR merge edildi → `main` | Evet | Test APK |
| PR açıldı/güncellendi → `release` | Evet | Hayır |
| PR merge edildi → `release` | Evet | Production APK |
| PR merge edilmeden kapatıldı | İsteğe bağlı kontroller | Hayır |
| Doğrudan push | Branch protection tarafından engellenmeli | Hayır |

## 5. `release` PR'ı için zorunlu içerik

- Production'a alınan özelliklerin açıklaması.
- Değişikliklerin kaynağı olan `main` commit SHA'leri veya manuel port açıklaması.
- Seçilen dosya/özellik listesi.
- Bilerek dışarıda bırakılan test/deneysel özellikler.
- Veri tabanı, yerel veri veya dosya formatı değişiklikleri.
- Geriye dönük uyumluluk ve migration değerlendirmesi.
- Test kanıtı ve bilinen riskler.
- Production sürüm notu taslağı.

## 6. Merge stratejisi

Repo için tek bir tutarlı merge stratejisi belirlenmelidir. Öneri: PR başına tek bir squash commit veya anlamlı commit geçmişini korumak için merge commit. `release`e seçilmiş commit'ler cherry-pick ile taşındığında kaynak SHA PR açıklamasına yazılır.

Squash merge seçilirse kaynak commit SHA'si ile release commit SHA'si aynı olmayabileceğinden PR kaydı ve release notları değişiklik izlenebilirliğini korumalıdır.

## 7. Hotfix

- Production'a acil düzeltme gerekiyorsa `release` tabanlı `hotfix/*` branch oluşturulur.
- Hotfix PR'ı doğrudan `release` hedeflidir.
- Merge sonrası production build alınır.
- Aynı düzeltmenin test ortamında da bulunması gerekiyorsa kullanıcı ayrıca `main` hedefli PR hazırlar. Otomatik geri birleştirme yapılmaz.
