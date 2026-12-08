-- Nama area disesuaikan dengan sebutan tempat di Taman Krida Budaya Jawa Timur, dan setiap area bisa
-- diberi foto asli unggahan admin (kolom `image`: nama berkas di uploads/ atau URL Vercel Blob).
--   Pendopo Agung TKBJ        -> Pendopo Taman Krida Budaya
--   Panggung Terbuka          -> Teater Terbuka
--   Gedung Kesenian & Galeri  -> Ruang Pameran
--   Area Parkir/Loket ...     -> Area Parkir
-- Nama area dipakai sebagai teks lokasi di acara, sewa, dan tagihan sewa, jadi ikut diganti di sana.

-- AlterTable
ALTER TABLE `facilities` ADD COLUMN `image` VARCHAR(500) NULL;

-- Foto bawaan lama area berupa foto acara (wayang/topeng/ketoprak), bukan foto tempatnya.
UPDATE `facilities` SET `photo` = NULL WHERE `photo` IN ('wayang', 'topeng', 'ketoprak');

-- Ganti nama area (dilewati bila nama baru sudah dipakai area lain; kolom `name` unik).
UPDATE `facilities` SET `name` = 'Pendopo Taman Krida Budaya'
WHERE `id` = 'pendopo' AND NOT EXISTS (SELECT 1 FROM (SELECT `name` FROM `facilities`) AS f WHERE f.`name` = 'Pendopo Taman Krida Budaya');
UPDATE `facilities` SET `name` = 'Teater Terbuka'
WHERE `id` = 'panggung' AND NOT EXISTS (SELECT 1 FROM (SELECT `name` FROM `facilities`) AS f WHERE f.`name` = 'Teater Terbuka');
UPDATE `facilities` SET `name` = 'Ruang Pameran', `purpose` = REPLACE(`purpose`, 'Gedung pameran', 'Ruang pameran')
WHERE `id` = 'galeri' AND NOT EXISTS (SELECT 1 FROM (SELECT `name` FROM `facilities`) AS f WHERE f.`name` = 'Ruang Pameran');
UPDATE `facilities` SET `name` = 'Area Parkir'
WHERE `id` = 'loket' AND NOT EXISTS (SELECT 1 FROM (SELECT `name` FROM `facilities`) AS f WHERE f.`name` = 'Area Parkir');

-- Lokasi acara, sewa, dan layanan tagihan sewa.
UPDATE `events` SET `venue` = CASE `venue`
    WHEN 'Pendopo Agung TKBJ' THEN 'Pendopo Taman Krida Budaya'
    WHEN 'Panggung Terbuka' THEN 'Teater Terbuka'
    WHEN 'Gedung Kesenian & Galeri' THEN 'Ruang Pameran'
  END
WHERE `venue` IN ('Pendopo Agung TKBJ', 'Panggung Terbuka', 'Gedung Kesenian & Galeri');

UPDATE `rentals` SET `venue` = CASE `venue`
    WHEN 'Pendopo Agung TKBJ' THEN 'Pendopo Taman Krida Budaya'
    WHEN 'Panggung Terbuka' THEN 'Teater Terbuka'
    WHEN 'Gedung Kesenian & Galeri' THEN 'Ruang Pameran'
  END
WHERE `venue` IN ('Pendopo Agung TKBJ', 'Panggung Terbuka', 'Gedung Kesenian & Galeri');

UPDATE `orders` SET `service` = CASE `service`
    WHEN 'Pendopo Agung TKBJ' THEN 'Pendopo Taman Krida Budaya'
    WHEN 'Panggung Terbuka' THEN 'Teater Terbuka'
    WHEN 'Gedung Kesenian & Galeri' THEN 'Ruang Pameran'
  END
WHERE `rental_id` IS NOT NULL AND `service` IN ('Pendopo Agung TKBJ', 'Panggung Terbuka', 'Gedung Kesenian & Galeri');

-- Teks materi Edukasi Budaya yang menyebut nama area lama.
UPDATE `culture_topics` SET
  `summary` = REPLACE(REPLACE(`summary`, 'Pendopo Agung TKBJ', 'Pendopo Taman Krida Budaya'), 'Panggung Terbuka', 'Teater Terbuka'),
  `headline` = REPLACE(REPLACE(`headline`, 'Pendopo Agung TKBJ', 'Pendopo Taman Krida Budaya'), 'Panggung Terbuka', 'Teater Terbuka'),
  `history` = REPLACE(REPLACE(`history`, 'Pendopo Agung TKBJ', 'Pendopo Taman Krida Budaya'), 'Panggung Terbuka', 'Teater Terbuka'),
  `timeline` = REPLACE(REPLACE(`timeline`, 'Pendopo Agung TKBJ', 'Pendopo Taman Krida Budaya'), 'Panggung Terbuka', 'Teater Terbuka'),
  `philosophy` = REPLACE(REPLACE(`philosophy`, 'Pendopo Agung TKBJ', 'Pendopo Taman Krida Budaya'), 'Panggung Terbuka', 'Teater Terbuka');
