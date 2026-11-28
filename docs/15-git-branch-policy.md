# Git Branch Politikası

## 1. Amaç

OmniMusic'te test ortamı ile production ortamı hem kod akışı hem de uygulama yapılandırması bakımından ayrıdır. Bu ayrımı Git seviyesinde korumak için yalnızca iki kalıcı branch kullanılır.

## 2. Kalıcı branch'ler

### `main` — Test

- Test uygulamasının tek kaynak branch'idir.
- Yeni özellikler, hata düzeltmeleri, deneysel çalışmalar ve test amaçlı geliştirmeler bu branch'e PR ile alınır.
- `main`e başarılı şekilde merge edilen her PR sonrasında test build'i üretilir.
- Test build'i yalnızca test dağıtımında kullanılır; production sürümünü, production imzasını veya production `latest.json` dosyasını değiştirmez.
- Teste alınmış olmak, bir değişikliğin production'a onaylandığı anlamına gelmez.

### `release` — Production

- Kullanıcıya dağıtılan production uygulamasının tek kaynak branch'idir.
- Sadece production'a çıkarılması açıkça seçilmiş değişiklikler bu branch'e PR ile alınır.
- `release`e başarılı şekilde merge edilen her PR sonrasında production build'i üretilir.
- Production APK'sı mevcut release imzasıyla imzalanır ve GitHub Releases üzerinden yayımlanır.
- Production güncelleme manifesti yalnızca başarılı production yayınından sonra değiştirilir.

## 3. Kalıcı olmayan çalışma branch'leri

Aşağıdaki branch'ler geçici çalışma branch'leridir; yeni kalıcı ortam veya uzun ömürlü entegrasyon branch'i değildir:

- `feature/<kisa-ad>` — yeni özellik.
- `fix/<kisa-ad>` — hata düzeltmesi.
- `refactor/<kisa-ad>` — davranış değiştirmeyen düzenleme.
- `promotion/<surum-veya-kapsam>` — `release` tabanlı, manuel seçilmiş production değişikliklerini hazırlama.
- `hotfix/<kisa-ad>` — production kaynaklı acil düzeltme.

İş tamamlandığında ilgili geçici branch silinebilir. `develop`, `staging`, `preprod` gibi ek kalıcı branch'ler oluşturulmaz.

## 4. Otomatik aktarım kesinlikle yok

Aşağıdaki işlemler otomatik yapılmayacaktır:

- `main` → `release` merge veya rebase.
- `main` → `release` senkronizasyonu.
- `main`de testleri geçen commit'lerin otomatik cherry-pick edilmesi.
- `main`deki her şeyi içeren otomatik production PR'ı.
- Antigravity veya GitHub Actions tarafından kullanıcı onayı olmadan production PR'ı açılması.

Testlerin tamamlanması yalnızca test aşamasının bittiğini belirtir. Production'a alma kararı ayrıca ve manuel verilir.

## 5. Branch koruması

Her iki kalıcı branch korumalı olmalıdır:

- Doğrudan push kapalı olmalıdır.
- Değişiklikler PR ile gelmelidir.
- PR için gerekli CI kontrolleri başarılı olmalıdır.
- Merge öncesinde insan incelemesi yapılmalıdır.
- Force push ve branch silme engellenmelidir.
- `release` için production'a çıkış kararı açıkça onaylanmalıdır.

GitHub repository ayarlarında mümkün olduğunda administrator bypass da kapatılmalıdır. Acil durum istisnası gerekirse ayrıca kayda geçirilmelidir.

## 6. Tetikleyici tanımı

"PR tamamlandı" ifadesi, PR'ın hedef branch'e **merge edilmesi** anlamına gelir. Sadece kapatılan veya merge edilmeden kapatılan PR build oluşturmaz.

- Merge → `main`: test build.
- Merge → `release`: production build.
- PR açılması/güncellenmesi: doğrulama kontrolleri çalışabilir; dağıtılabilir APK yayınlanmaz.
- Merge edilmeden kapatılan PR: dağıtım yok.

GitHub Actions'ta build tetikleyicisi kalıcı branch'e yapılan `push` olayı olabilir. Bunun yalnızca merge kaynaklı değişiklikleri temsil etmesi için doğrudan push branch protection ile engellenmelidir.
