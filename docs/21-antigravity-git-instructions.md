# Antigravity İçin Git ve PR Talimatları

Bu belge OmniMusic üzerinde çalışan Antigravity ajanı için bağlayıcı geliştirme kurallarını tanımlar.

## 1. Branch kuralı

- Yalnızca `main` ve `release` kalıcı branch'tir.
- Feature/fix/promotion/hotfix branch'leri geçicidir.
- Yeni kalıcı branch oluşturma.
- `main` test ortamı, `release` production ortamıdır.

## 2. `main` geliştirme davranışı

- Yeni özellikler ve düzeltmeler için `main` tabanlı geçici branch kullan.
- Değişiklikleri `main` hedefli PR olarak hazırla.
- PR doğrulamalarını çalıştır; merge kararını kullanıcıya bırak.
- `main`e merge edildiğinde test build workflow'u otomatik çalışır.
- Test build'inde debug araçlarının aktif olmasını sağla.

## 3. Production aktarımında kullanıcı kontrolü

- `main`deki kodları `release`e otomatik aktarma.
- `main` ve `release` arasında otomatik merge, rebase veya sync yapma.
- Kullanıcı açıkça seçmeden hiçbir commit'i production promotion kapsamına alma.
- Kullanıcı istemeden `release` hedefli PR oluşturma.
- Kullanıcı tarafından seçilmiş kodlar için gerekirse `release` tabanlı geçici promotion branch üzerinde teknik hazırlık yapabilirsin; ancak hangi değişikliklerin alınacağına kullanıcı karar verir ve production PR'ını kullanıcı hazırlar.
- PR açılmadan önce `release` ile farkı göster; seçilmemiş kodların dahil olmadığını doğrula.

## 4. Ortam ayrımı

- Test ve production application ID, app label, build flavor, imza, config, local storage ve update channel ayrıdır.
- Test uygulaması debug paneli, inspector, mock data ve hata simülasyonu içerir.
- Production uygulamasına debug-only kod, mock servis, test veri seti ve test endpoint'i dahil etme.
- Debug menüsünü yalnızca gizlemek yeterli değildir; production dependency graph / APK içeriğinden çıkar.
- Production imza anahtarını kaynak koda yazma veya test anahtarıyla paylaşma.

## 5. CI/CD sınırları

- `main` merge sonrası yalnızca test build oluştur.
- `release` merge sonrası yalnızca production build oluştur.
- PR açılması veya güncellenmesi dağıtım anlamına gelmez.
- Merge edilmeden kapatılan PR build yayınlamaz.
- Production workflow yalnızca `release` commit'ini derler; `main`i checkout edip kod taşımaz.
- Production Release/`latest.json` yalnızca build, imza ve SHA-256 kontrolleri başarılı olduktan sonra güncellenir.

## 6. Çalışma bitişi raporu

Her görev sonunda şunları bildir:

- Çalışılan branch.
- Değiştirilen dosyalar.
- Yapılan testler ve sonuçları.
- PR hedef branch'i.
- Production'a kod aktarımı yapılıp yapılmadığı (varsayılan: hayır).
- Bilinen riskler veya tamamlanmayan işler.

## 7. Belirsizlikte davranış

Production'a hangi özelliklerin alınacağı açık değilse tahmin yürütme ve kapsamı genişletme. `release`i değiştirmeden dur; mevcut değişiklikleri, bağımlılıkları ve olası seçenekleri raporla. Production kapsamını kullanıcı belirler.
