-- UAS: dua kategori data struktural yang wajib ada selain pengguna, master, dan transaksi.
--   ai_chat_logs = data hasil analisis AI (Tanya Krida): pertanyaan yang sudah disamarkan, jawaban, topik hasil
--                  klasifikasi, alat yang dipakai, status, token, dan waktu proses. Tanpa visitor_id (anonim).
--   audit_logs   = log audit/observability: siapa mengubah apa, kapan, dari IP mana, hasilnya (status HTTP),
--                  dan request ID yang sama dengan log server (pino). Body permintaan tidak disimpan.

-- CreateTable
CREATE TABLE `ai_chat_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `question` VARCHAR(500) NOT NULL,
    `answer` TEXT NULL,
    `status` ENUM('dijawab', 'ditolak', 'gagal') NOT NULL,
    `topic` VARCHAR(20) NOT NULL,
    `tools` VARCHAR(255) NULL,
    `pii_masked` SMALLINT NOT NULL DEFAULT 0,
    `injection_flag` BOOLEAN NOT NULL DEFAULT false,
    `link_count` TINYINT NOT NULL DEFAULT 0,
    `model` VARCHAR(60) NULL,
    `rounds` TINYINT NULL,
    `input_tokens` INTEGER NULL,
    `output_tokens` INTEGER NULL,
    `latency_ms` INTEGER NOT NULL,
    `error` VARCHAR(255) NULL,
    `request_id` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL,

    INDEX `ai_chat_logs_created_at`(`created_at`),
    INDEX `ai_chat_logs_status_created_at`(`status`, `created_at`),
    INDEX `ai_chat_logs_topic_created_at`(`topic`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `source` ENUM('dashboard', 'mobile') NOT NULL,
    `actor_type` ENUM('staf', 'pengunjung', 'anonim') NOT NULL,
    `actor_id` BIGINT NULL,
    `actor_label` VARCHAR(120) NULL,
    `action` VARCHAR(10) NOT NULL,
    `path` VARCHAR(191) NOT NULL,
    `status_code` SMALLINT NOT NULL,
    `ip` VARCHAR(45) NULL,
    `request_id` VARCHAR(64) NULL,
    `duration_ms` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL,

    INDEX `audit_logs_created_at`(`created_at`),
    INDEX `audit_logs_source_created_at`(`source`, `created_at`),
    INDEX `audit_logs_actor_created_at`(`actor_type`, `actor_id`, `created_at`),
    INDEX `audit_logs_status_created_at`(`status_code`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
