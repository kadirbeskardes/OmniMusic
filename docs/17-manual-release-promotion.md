# Manuel Production'a Aktarım (Release Promotion)

## 1. Amaç

`main` test branch'inde birden fazla özellik, hata düzeltmesi veya deneysel çalışma bulunabilir. Bunların hepsinin production'a çıkması istenmeyebilir. Bu nedenle `main` hiçbir koşulda topluca `release`e aktarılmaz.

Production kapsamını kullanıcı belirler ve `release` PR'ını kendisi hazırlar.

## 2. Güvenli temel akış

1. Production'a alınacak özellikler ve bunların test sonuçları belirlenir.
2. `release` branch'inin güncel commit'inden yeni bir geçici branch oluşturulur: `promotion/<kapsam>`.
3. Seçilmiş değişiklikler tek tek değerlendirilerek bu branch'e taşınır.
4. Taşıma yöntemi değişikliğin bağımlılıklarına göre seçilir:
   - Bağımsız commit için `cherry-pick`.
   - Commit bağımlılıkları varsa gerekli ön koşul commit'lerini de seçmek.
   - Commit geçmişi uygun değilse değişikliği `release` tabanında kontrollü biçimde manuel port etmek.
5. `release...promotion/<kapsam>` farkı gözden geçirilir.
6. Yalnızca seçilen kapsamı içeren PR `release`e açılır.
7. PR kontrolleri ve insan incelemesi tamamlanır.
8. PR merge edilince production build alınır.

## 3. Yasaklanan kısa yol

`main` kaynaklı genel bir PR'ı doğrudan `release`e açmak yasaktır. Bu yöntem arada bulunan ve production'a alınması planlanmayan commit'leri de PR kapsamına katabilir.

Aynı şekilde `main`i `release` üzerine merge etmek veya iki branch'i otomatik senkronize etmek yasaktır.

## 4. Bağımlılık kontrolü

Bir özelliği tek başına taşımak her zaman mümkün değildir. Önceki commit'lere, ortak veri modeline, navigasyona, bağımlılıklara veya konfigürasyon değişikliklerine ihtiyaç duyabilir.

Her seçilmiş özellik için şu sorular kontrol edilir:

- Bu değişiklik hangi başka commit veya dosyalara bağlı?
- Bu bağımlılıklar production'da zaten mevcut mu?
- Sadece test ortamında bulunan bir flag, mock servis veya debug modülüne bağlı mı?
- Yeni bir yerel veri şeması, migration veya dosya formatı gerektiriyor mu?
- Değişiklik production yapılandırmasında aynı şekilde çalışıyor mu?

Bağımlılığı eksik bir özelliği PR'a dahil etmek yerine eksik bağımlılıkları ayrıca seçmek veya özelliği production'a almamak tercih edilir.

## 5. PR kapsamı doğrulaması

PR açılmadan önce en azından aşağıdakiler incelenmelidir:

```bash
# Geçerli branch ve çalışma ağacı
git status --short --branch

# Promotion branch'in release'e göre commit farkı
git log --oneline release..HEAD

# Dosya bazında fark
git diff --stat release...HEAD

# Tam kod farkı
git diff release...HEAD
```

Çıktıda seçilmemiş özellik, test-only dosya, debug kodu veya alakasız biçimlendirme değişikliği görülürse PR açılmadan önce temizlenmelidir.

## 6. İzlenebilirlik

`release` PR açıklamasında kaynak commit SHA'leri, manuel port edilen değişiklikler ve test kanıtları tutulmalıdır. Böylece bir production değişikliğinin hangi test edilmiş çalışmaya karşılık geldiği izlenebilir.

## 7. Geri alma

Production build veya yayın başarısız olursa:

- GitHub Release yayımlanmış gibi işaretlenmez.
- `latest.json` mevcut production sürümünü göstermeye devam eder.
- Başarısız build'in APK'sı production indirme bağlantısına konmaz.
- Gerekirse PR/commit düzeltilir veya yeni bir geri alma PR'ı hazırlanır.

Production'a aktarım kararı ve PR sahibi insandır; otomasyon yalnızca merge edilmiş `release` kodunu derler ve doğrular.
