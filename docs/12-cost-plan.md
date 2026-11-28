# 12 — Maliyet Planı (Ücretsiz Öncelikli)

## 1. Hedef

OmniMusic'in geliştirme ve küçük ölçekli dağıtım maliyetini mümkün olduğunca sıfırda tutmak. Ücretli altyapı varsayılan çözüm değildir.

## 2. Servis maliyet tablosu

| İhtiyaç | Seçim | Hedef maliyet |
|---|---|---:|
| Kaynak kodu | GitHub Free | 0 |
| Statik manifest | GitHub Pages (public repo) | 0 |
| APK dağıtımı | GitHub Releases | 0 başlangıç |
| CI | GitHub Actions public repo | 0 (mevcut kurallara tabi) |
| Backend | Kullanılmayacak | 0 |
| Veritabanı sunucusu | Kullanılmayacak | 0 |
| Bulut depolama | Kullanılmayacak | 0 |
| Domain | `github.io` kullanılacak | 0 |
| Crash analytics | MVP'de yok | 0 |
| Kullanıcı hesabı | MVP'de yok | 0 |
| Harici CDN | Kullanılmayacak | 0 |
| Google Play dağıtımı | İlk aşamada yok | Play Console kayıt ücreti yok |

## 3. Bilinmesi gereken sınırlar

- GitHub Pages yalnızca public repo ile GitHub Free'de kullanılabilir.
- Pages'in yayın boyutu ve aylık trafik için limitleri vardır; yoğun ticari dağıtım için garanti edilmiş CDN değildir.
- GitHub Actions public repo standard runner kullanımı ücretsizdir; private repo ve farklı runner/özelliklerde kota/ücret koşulları olabilir.
- GitHub Releases çok sayıda kullanıcıya büyük APK dağıtımı için sonsuz bant genişliği garantisi vermez.
- Ücretsiz servislerin kullanım şartları ve limitleri değişebilir.
- GitHub reposunun public olması kodun herkese açık olması demektir. Kaynak kod gizli kalacaksa private repo + public update repo kombinasyonu kullanılabilir; APK yine public dağıtım noktasından indirilir.

## 4. Önerilen minimum maliyetli düzen

### Seçenek A — En basit (tamamen public)
- Public app repo.
- Aynı repoda GitHub Releases.
- Public Pages için ayrı update repo veya app repo Pages.
- Ücretsiz Actions.

### Seçenek B — Kaynak kod gizli
- Private app repo.
- Public `omnimusic-updates` repo.
- Release APK public erişilebilir bir kaynaktan dağıtılır.
- Build local yapılabilir veya private Actions kotası içinde tutulur.
- Harici ücretli CI zorunlu değildir.

## 5. Nelerden kaçınalım?

- VPS kiralama.
- Firebase/Supabase sadece updater için.
- Sırf JSON sunmak için özel backend.
- Google Drive API/OAuth entegrasyonu.
- Kullanıcı başına hesap sistemi.
- Gereksiz analitik.
- Ücretli CDN (trafik ihtiyacı oluşmadan).
- Ücretli domain (başlangıçta).

## 6. Gizli maliyetler

- Google Play'e yayınlamak istenirse Play Console kayıt bedeli ve güncel yayın gereksinimleri araştırılmalıdır.
- Bazı medya API'leri kota, onay veya ticari lisans gerektirebilir.
- Müzik telif/lisans yükümlülükleri hosting maliyetinden bağımsızdır.
- Uygulama mağazası dışından APK kurulumunda kullanıcıya güvenlik uyarıları çıkabilir.
- Kullanıcının internet paketi ve cihaz depolaması kendisine aittir.

## 7. Ölçek büyürse

İlk olarak dağıtım trafiği, Pages 100 GB soft bandwidth limiti ve GitHub kullanım şartları izlenir. Sınırlar düzenli aşılırsa ancak o zaman alternatif ücretsiz/uygun maliyetli CDN veya object storage araştırılır. Baştan ücretli servis eklenmez.
