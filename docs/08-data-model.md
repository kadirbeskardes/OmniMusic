# 08 — Yerel Veri Modeli

## 1. Genel

SQLite yerel kaynak olarak kullanılır. İlk sürümde kullanıcı hesabı ve bulut senkronizasyonu yoktur.

## 2. Tablolar

### tracks
- `id` TEXT PRIMARY KEY
- `provider_id` TEXT NOT NULL
- `provider_content_id` TEXT NULL
- `title` TEXT NOT NULL
- `artist` TEXT NULL
- `album` TEXT NULL
- `duration_ms` INTEGER NULL
- `artwork_uri` TEXT NULL
- `local_uri` TEXT NULL
- `playback_mode` TEXT NOT NULL
- `created_at` TEXT NOT NULL
- `updated_at` TEXT NOT NULL

### playlists
- `id` TEXT PRIMARY KEY
- `name` TEXT NOT NULL
- `description` TEXT NULL
- `created_at` TEXT NOT NULL
- `updated_at` TEXT NOT NULL

### playlist_tracks
- `playlist_id` TEXT NOT NULL
- `track_id` TEXT NOT NULL
- `position` INTEGER NOT NULL
- PRIMARY KEY (`playlist_id`, `track_id`)

### favorites
- `track_id` TEXT PRIMARY KEY
- `created_at` TEXT NOT NULL

### play_history
- `id` TEXT PRIMARY KEY
- `track_id` TEXT NOT NULL
- `played_at` TEXT NOT NULL
- `position_ms` INTEGER NULL

### app_settings
- `key` TEXT PRIMARY KEY
- `value` TEXT NOT NULL

## 3. İndirme tablosu

Sadece izinli dosya indirme özelliği gerçekten uygulanırsa ekle:
- `id`
- `track_id`
- `file_uri`
- `status`
- `bytes_downloaded`
- `total_bytes`
- `sha256`
- `created_at`

## 4. Veri kuralları

- Süreler milisaniye integer tutulur.
- Tarihler ISO-8601 UTC tutulur.
- Artwork URL'si yerel dosyaya dönüştürülmedikçe geçici olabilir.
- Geçici stream URL'si kalıcı track kaydı olarak saklanmaz.
- Provider token/cookie değerleri normal tabloda düz metin saklanmaz.
- Şema migration'ları versiyonlu olmalıdır.
- Foreign key ve gerekli index'ler açılmalıdır.

## 5. Migration

Her DB değişikliği migration ile yapılır. Uygulama açılışında DB schema version kontrol edilir. Migration başarısızsa kullanıcı verisini silmek yerine güvenli hata ve kurtarma akışı sunulur.
