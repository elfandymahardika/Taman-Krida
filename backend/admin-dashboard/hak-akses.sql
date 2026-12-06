-- Hak akses database TKBJ (UAS B.8: pengaturan hak akses database sesuai kebutuhan sistem).
-- Prinsip least privilege: setiap komponen memakai user MySQL sendiri dengan hak seminimal mungkin.
--
--   tkbj_migrate    → pemilik skema. HANYA untuk `npm run migrate` / seeder (DDL: CREATE/ALTER/DROP).
--   tkbj_admin_api  → API dashboard (backend/admin-dashboard). Hanya DML, tanpa DDL.
--                     audit_logs hanya SELECT + INSERT (log tidak bisa diubah/dihapus dari aplikasi),
--                     ai_chat_logs hanya SELECT (ditulis API mobile).
--   tkbj_mobile_api → API aplikasi mobile (backend/mobile-app). TIDAK bisa membaca akun/sesi/catatan/dokumen
--                     staf maupun keuangan; hanya membaca data publik + menulis data pengunjung.
--
-- Cara pakai (XAMPP, setelah `npm run migrate` sekali dengan root):
--   1. Ganti ketiga password di bawah.
--   2. C:\xampp\mysql\bin\mysql.exe -u root < backend/admin-dashboard/hak-akses.sql
--   3. backend/admin-dashboard/.env → DB_USER=tkbj_admin_api, DB_PASSWORD=...
--      backend/mobile-app/.env      → DB_USER=tkbj_mobile_api, DB_PASSWORD=...
--   4. Migration berikutnya: DB_USER=tkbj_migrate DB_PASSWORD=... npm run migrate
--      (variabel dari terminal tidak ditimpa .env).
-- Nama database diasumsikan tkbj_admin; ganti semua `tkbj_admin`.` bila berbeda.
-- Skrip aman dijalankan ulang: hak lama dicabut dulu lalu diberikan ulang.

CREATE USER IF NOT EXISTS 'tkbj_migrate'@'localhost' IDENTIFIED BY 'ganti-password-migrate';
CREATE USER IF NOT EXISTS 'tkbj_admin_api'@'localhost' IDENTIFIED BY 'ganti-password-admin-api';
CREATE USER IF NOT EXISTS 'tkbj_mobile_api'@'localhost' IDENTIFIED BY 'ganti-password-mobile-api';

REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'tkbj_migrate'@'localhost';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'tkbj_admin_api'@'localhost';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'tkbj_mobile_api'@'localhost';

-- ------------------------------------------------------------------
-- 1. Migration & seeder: semua hak, tetapi hanya di database TKBJ.
-- ------------------------------------------------------------------
GRANT ALL PRIVILEGES ON `tkbj_admin`.* TO 'tkbj_migrate'@'localhost';

-- ------------------------------------------------------------------
-- 2. API dashboard: DML per tabel, tanpa CREATE/ALTER/DROP.
-- ------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`users`                 TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`sessions`              TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`kv`                    TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`facilities`            TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`media`                 TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`contents`              TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`culture_topics`        TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`events`                TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`rentals`               TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`orders`                TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`communities`           TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`finance_monthly`       TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`activity`              TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`notifications`         TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`notes`                 TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`documents`             TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitors`              TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_sessions`      TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_orders`        TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_rentals`       TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_files`         TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_communities`   TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_notifications` TO 'tkbj_admin_api'@'localhost';
GRANT SELECT                         ON `tkbj_admin`.`ai_chat_logs`          TO 'tkbj_admin_api'@'localhost';
GRANT SELECT, INSERT                 ON `tkbj_admin`.`audit_logs`            TO 'tkbj_admin_api'@'localhost';

-- ------------------------------------------------------------------
-- 3. API mobile: baca data publik, tulis data pengunjung. Tanpa akses ke users, sessions, notes,
--    documents, finance_monthly. REPLACE INTO butuh INSERT + DELETE.
-- ------------------------------------------------------------------
GRANT SELECT                         ON `tkbj_admin`.`kv`                    TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT                         ON `tkbj_admin`.`facilities`            TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT                         ON `tkbj_admin`.`media`                 TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT                         ON `tkbj_admin`.`contents`              TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT                         ON `tkbj_admin`.`culture_topics`        TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, UPDATE                 ON `tkbj_admin`.`events`                TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE         ON `tkbj_admin`.`orders`                TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT                 ON `tkbj_admin`.`rentals`               TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT                 ON `tkbj_admin`.`communities`           TO 'tkbj_mobile_api'@'localhost';
GRANT INSERT                         ON `tkbj_admin`.`activity`              TO 'tkbj_mobile_api'@'localhost';
GRANT INSERT                         ON `tkbj_admin`.`notifications`         TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE         ON `tkbj_admin`.`visitors`              TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_sessions`      TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_orders`        TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_rentals`       TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_files`         TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_communities`   TO 'tkbj_mobile_api'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `tkbj_admin`.`visitor_notifications` TO 'tkbj_mobile_api'@'localhost';
GRANT INSERT                         ON `tkbj_admin`.`ai_chat_logs`          TO 'tkbj_mobile_api'@'localhost';
GRANT INSERT                         ON `tkbj_admin`.`audit_logs`            TO 'tkbj_mobile_api'@'localhost';

FLUSH PRIVILEGES;
