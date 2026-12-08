-- Initial schema for the Shoes & Bags Business Management System.
-- Derived from prisma/schema.prisma; InnoDB and utf8mb4.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `brands` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `brands_public_id_key` (`public_id`),
  UNIQUE KEY `brands_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `business_settings` (
  `id` INT DEFAULT 1 NOT NULL,
  `business_name` VARCHAR(160) DEFAULT 'Shoes & Bags' NOT NULL,
  `timezone` VARCHAR(64) DEFAULT 'Asia/Dhaka' NOT NULL,
  `currency_code` CHAR(3) DEFAULT 'BDT' NOT NULL,
  `global_low_stock` INT UNSIGNED DEFAULT 5 NOT NULL,
  `date_format` VARCHAR(24) DEFAULT 'dd/MM/yyyy' NOT NULL,
  `order_attention_hours` INT UNSIGNED DEFAULT 24 NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `categories` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `parent_id` INT UNSIGNED NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `categories_public_id_key` (`public_id`),
  UNIQUE KEY `categories_parent_id_name_key` (`parent_id`, `name`),
  CONSTRAINT `categories_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `categories` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `customers` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `phone` VARCHAR(32) NULL,
  `alternate_phones` TEXT NULL,
  `email` VARCHAR(190) NULL,
  `address` TEXT NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `customers_public_id_key` (`public_id`),
  KEY `customers_phone_idx` (`phone`),
  KEY `customers_name_idx` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `idempotency_records` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `scope` VARCHAR(160) NOT NULL,
  `key` VARCHAR(100) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `response_json` JSON NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idempotency_records_scope_key_key` (`scope`, `key`),
  KEY `idempotency_records_expires_at_idx` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `permissions` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `key` VARCHAR(100) NOT NULL,
  `label` VARCHAR(120) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `permissions_key_key` (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `roles` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `description` VARCHAR(255) NULL,
  `is_system` TINYINT(1) DEFAULT 0 NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `roles_public_id_key` (`public_id`),
  UNIQUE KEY `roles_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `stores` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `type` VARCHAR(20) DEFAULT 'STORE' NOT NULL,
  `address` TEXT NULL,
  `phone` VARCHAR(32) NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stores_public_id_key` (`public_id`),
  UNIQUE KEY `stores_code_key` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `suppliers` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `phone` VARCHAR(32) NULL,
  `email` VARCHAR(190) NULL,
  `address` TEXT NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `suppliers_public_id_key` (`public_id`),
  KEY `suppliers_name_status_idx` (`name`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `document_sequences` (
  `key` VARCHAR(40) NOT NULL,
  `value` INT UNSIGNED DEFAULT 0 NOT NULL,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `orders` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `number` VARCHAR(32) NOT NULL,
  `channel` ENUM('IN_STORE','FACEBOOK','INSTAGRAM','WEBSITE','PHONE','MARKETPLACE','OTHER') NOT NULL,
  `status` ENUM('PENDING','PRE_ORDER','ON_HOLD','CONFIRMED','READY_TO_DISPATCH','DISPATCHED','DELIVERED','PARTIALLY_DELIVERED','RETURN_PROCESSING','RETURNED','DAMAGED','CANCELLED','EXCHANGE_PROCESSING','EXCHANGED') DEFAULT 'PENDING' NOT NULL,
  `settlement_status` ENUM('NOT_APPLICABLE','UNSETTLED','IN_PAYMENT','SETTLED') DEFAULT 'UNSETTLED' NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `customer_id` INT UNSIGNED NULL,
  `customer_name_snapshot` VARCHAR(160) NULL,
  `customer_phone_snapshot` VARCHAR(32) NULL,
  `address_snapshot` TEXT NULL,
  `subtotal` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `discount_total` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `delivery_charge` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `total` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `amount_paid` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `order_date` DATE NOT NULL,
  `version` INT UNSIGNED DEFAULT 1 NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `orders_public_id_key` (`public_id`),
  UNIQUE KEY `orders_number_key` (`number`),
  KEY `orders_store_id_status_created_at_idx` (`store_id`, `status`, `created_at`),
  KEY `orders_customer_id_idx` (`customer_id`),
  CONSTRAINT `orders_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `orders_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `products` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `sku` VARCHAR(80) NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `slug` VARCHAR(200) NOT NULL,
  `description` TEXT NULL,
  `category_id` INT UNSIGNED NULL,
  `brand_id` INT UNSIGNED NULL,
  `purchase_cost` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `selling_price` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `discount_price` DECIMAL(14,2) NULL,
  `image_url` VARCHAR(2048) NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_public_id_key` (`public_id`),
  UNIQUE KEY `products_sku_key` (`sku`),
  UNIQUE KEY `products_slug_key` (`slug`),
  KEY `products_title_status_idx` (`title`, `status`),
  CONSTRAINT `products_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `products_brand_id_fkey` FOREIGN KEY (`brand_id`) REFERENCES `brands` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `purchases` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `number` VARCHAR(32) NOT NULL,
  `supplier_id` INT UNSIGNED NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `status` ENUM('PENDING','PARTIALLY_RECEIVED','RECEIVED','CANCELLED') DEFAULT 'PENDING' NOT NULL,
  `purchase_date` DATE NOT NULL,
  `version` INT UNSIGNED DEFAULT 1 NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `purchases_public_id_key` (`public_id`),
  UNIQUE KEY `purchases_number_key` (`number`),
  CONSTRAINT `purchases_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `purchases_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `role_permissions` (
  `role_id` INT UNSIGNED NOT NULL,
  `permission_id` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`role_id`, `permission_id`),
  CONSTRAINT `role_permissions_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `role_permissions_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `users` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `username` VARCHAR(80) NOT NULL,
  `email` VARCHAR(190) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `must_change_password` TINYINT(1) DEFAULT 0 NOT NULL,
  `role_id` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_public_id_key` (`public_id`),
  UNIQUE KEY `users_username_key` (`username`),
  UNIQUE KEY `users_email_key` (`email`),
  KEY `users_status_role_id_idx` (`status`, `role_id`),
  CONSTRAINT `users_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `activity_logs` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `actor_id` INT UNSIGNED NULL,
  `action` VARCHAR(100) NOT NULL,
  `module` VARCHAR(60) NOT NULL,
  `reference_type` VARCHAR(60) NULL,
  `reference_id` VARCHAR(64) NULL,
  `reason` VARCHAR(500) NULL,
  `before_json` JSON NULL,
  `after_json` JSON NULL,
  `request_id` VARCHAR(64) NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `activity_logs_public_id_key` (`public_id`),
  KEY `activity_logs_module_created_at_idx` (`module`, `created_at`),
  KEY `activity_logs_reference_type_reference_id_idx` (`reference_type`, `reference_id`),
  CONSTRAINT `activity_logs_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `product_variants` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `product_id` INT UNSIGNED NOT NULL,
  `sku` VARCHAR(100) NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `purchase_cost` DECIMAL(14,2) NULL,
  `average_cost` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `selling_price` DECIMAL(14,2) NULL,
  `discount_price` DECIMAL(14,2) NULL,
  `low_stock_threshold` INT UNSIGNED NULL,
  `image_url` VARCHAR(2048) NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `product_variants_public_id_key` (`public_id`),
  UNIQUE KEY `product_variants_sku_key` (`sku`),
  KEY `product_variants_product_id_status_idx` (`product_id`, `status`),
  CONSTRAINT `product_variants_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `receiving_batches` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `purchase_id` INT UNSIGNED NOT NULL,
  `received_at` DATETIME(3) NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `receiving_batches_public_id_key` (`public_id`),
  CONSTRAINT `receiving_batches_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchases` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `user_sessions` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `user_id` INT UNSIGNED NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_sessions_token_hash_key` (`token_hash`),
  KEY `user_sessions_user_id_expires_at_idx` (`user_id`, `expires_at`),
  CONSTRAINT `user_sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `user_stores` (
  `user_id` INT UNSIGNED NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `is_primary` TINYINT(1) DEFAULT 0 NOT NULL,
  PRIMARY KEY (`user_id`, `store_id`),
  KEY `user_stores_store_id_idx` (`store_id`),
  CONSTRAINT `user_stores_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `user_stores_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `inventory_balances` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `on_hand` INT DEFAULT 0 NOT NULL,
  `reserved` INT DEFAULT 0 NOT NULL,
  `pending_inspection` INT DEFAULT 0 NOT NULL,
  `damaged` INT DEFAULT 0 NOT NULL,
  `version` INT UNSIGNED DEFAULT 1 NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `inventory_balances_store_id_variant_id_key` (`store_id`, `variant_id`),
  KEY `inventory_balances_variant_id_idx` (`variant_id`),
  CONSTRAINT `inventory_balances_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `inventory_balances_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `inventory_movements` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `bucket` ENUM('ON_HAND','RESERVED','PENDING_INSPECTION','DAMAGED','IN_TRANSIT') NOT NULL,
  `quantity` INT NOT NULL,
  `type` ENUM('PURCHASE_RECEIPT','ORDER_DISPATCH','IN_STORE_SALE','RETURN_RECEIPT','EXCHANGE_RECEIPT','INSPECTION_RESTOCK','INSPECTION_DAMAGED','ADJUSTMENT','DAMAGED_WRITE_OFF','TRANSFER_OUT','TRANSFER_IN','RESERVATION','RESERVATION_RELEASE','OVERRIDE_REVERSAL') NOT NULL,
  `reference_type` VARCHAR(40) NULL,
  `reference_id` VARCHAR(64) NULL,
  `reason` VARCHAR(500) NULL,
  `actor_id` INT UNSIGNED NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `inventory_movements_public_id_key` (`public_id`),
  KEY `inventory_movements_variant_id_store_id_created_at_idx` (`variant_id`, `store_id`, `created_at`),
  KEY `inventory_movements_reference_type_reference_id_idx` (`reference_type`, `reference_id`),
  CONSTRAINT `inventory_movements_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `inventory_movements_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `inventory_movements_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `order_lines` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `order_id` INT UNSIGNED NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `sku_snapshot` VARCHAR(100) NOT NULL,
  `title_snapshot` VARCHAR(180) NOT NULL,
  `quantity` INT UNSIGNED NOT NULL,
  `unit_price` DECIMAL(14,2) NOT NULL,
  `discount` DECIMAL(14,2) DEFAULT 0 NOT NULL,
  `line_total` DECIMAL(14,2) NOT NULL,
  `cost_snapshot` DECIMAL(14,2) NULL,
  `delivered_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `order_lines_public_id_key` (`public_id`),
  KEY `order_lines_order_id_idx` (`order_id`),
  CONSTRAINT `order_lines_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_lines_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `purchase_lines` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `purchase_id` INT UNSIGNED NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `ordered_quantity` INT UNSIGNED NOT NULL,
  `unit_cost` DECIMAL(14,2) NOT NULL,
  `received_quantity` INT UNSIGNED DEFAULT 0 NOT NULL,
  `over_received_quantity` INT UNSIGNED DEFAULT 0 NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `purchase_lines_purchase_id_variant_id_key` (`purchase_id`, `variant_id`),
  CONSTRAINT `purchase_lines_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchases` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `purchase_lines_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `receiving_batch_lines` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `batch_id` INT UNSIGNED NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `quantity` INT UNSIGNED NOT NULL,
  `actual_unit_cost` DECIMAL(14,2) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `receiving_batch_lines_variant_id_store_id_idx` (`variant_id`, `store_id`),
  CONSTRAINT `receiving_batch_lines_batch_id_fkey` FOREIGN KEY (`batch_id`) REFERENCES `receiving_batches` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `receiving_batch_lines_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `receiving_batch_lines_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Purchasing receipt snapshots and operational transfer records.
ALTER TABLE `suppliers`
  ADD COLUMN `contact_person` VARCHAR(120) NULL,
  ADD COLUMN `note` TEXT NULL,
  ADD UNIQUE KEY `suppliers_name_key` (`name`);

ALTER TABLE `purchases`
  ADD COLUMN `supplier_name_snapshot` VARCHAR(160) NOT NULL,
  ADD COLUMN `supplier_phone_snapshot` VARCHAR(32) NULL,
  ADD COLUMN `supplier_invoice_number` VARCHAR(100) NULL,
  ADD COLUMN `note` TEXT NULL,
  ADD COLUMN `ordered_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00;

ALTER TABLE `purchase_lines`
  ADD COLUMN `product_title_snapshot` VARCHAR(180) NOT NULL,
  ADD COLUMN `variant_sku_snapshot` VARCHAR(100) NOT NULL,
  ADD COLUMN `variant_label_snapshot` VARCHAR(180) NOT NULL,
  ADD COLUMN `line_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00;

ALTER TABLE `receiving_batches`
  ADD COLUMN `batch_number` INT UNSIGNED NOT NULL,
  ADD COLUMN `store_id` INT UNSIGNED NOT NULL,
  ADD COLUMN `note` VARCHAR(500) NULL,
  ADD COLUMN `created_by` INT UNSIGNED NULL,
  ADD UNIQUE KEY `receiving_batches_purchase_id_batch_number_key` (`purchase_id`, `batch_number`),
  ADD CONSTRAINT `receiving_batches_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `receiving_batch_lines`
  ADD COLUMN `purchase_line_id` INT UNSIGNED NOT NULL,
  ADD COLUMN `quantity_over_received` INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN `line_cost_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `average_cost_before` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `average_cost_after` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `purchase_cost_before` DECIMAL(14,2) NULL,
  ADD COLUMN `purchase_cost_after` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD CONSTRAINT `receiving_batch_lines_purchase_line_id_fkey` FOREIGN KEY (`purchase_line_id`) REFERENCES `purchase_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE `transfers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `number` VARCHAR(32) NOT NULL,
  `source_store_id` INT UNSIGNED NOT NULL,
  `destination_store_id` INT UNSIGNED NOT NULL,
  `status` ENUM('DRAFT','IN_TRANSIT','RECEIVED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  `note` VARCHAR(500) NULL,
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `sent_at` DATETIME(3) NULL,
  `received_at` DATETIME(3) NULL,
  `cancelled_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_by` INT UNSIGNED NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `transfers_public_id_key` (`public_id`),
  UNIQUE KEY `transfers_number_key` (`number`),
  KEY `transfers_source_store_id_status_created_at_idx` (`source_store_id`, `status`, `created_at`),
  KEY `transfers_destination_store_id_status_created_at_idx` (`destination_store_id`, `status`, `created_at`),
  CONSTRAINT `transfers_source_store_id_fkey` FOREIGN KEY (`source_store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `transfers_destination_store_id_fkey` FOREIGN KEY (`destination_store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `transfer_lines` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `transfer_id` INT UNSIGNED NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `sku_snapshot` VARCHAR(100) NOT NULL,
  `title_snapshot` VARCHAR(180) NOT NULL,
  `quantity` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `transfer_lines_transfer_id_variant_id_key` (`transfer_id`, `variant_id`),
  CONSTRAINT `transfer_lines_transfer_id_fkey` FOREIGN KEY (`transfer_id`) REFERENCES `transfers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `transfer_lines_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
