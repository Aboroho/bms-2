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
  `status` ENUM('PENDING','PRE_ORDER','ON_HOLD','CONFIRMED','READY_TO_DISPATCH','DISPATCHED','DELIVERED','PARTIALLY_DELIVERED','RETURN_PROCESSING','RETURNED','DAMAGED','CANCELLED','EXCHANGE_PROCESSING','PARTIALLY_EXCHANGED','EXCHANGED') DEFAULT 'PENDING' NOT NULL,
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

-- Order snapshots and lifecycle support.
ALTER TABLE `orders`
  CHANGE COLUMN `number` `order_number` VARCHAR(30) NOT NULL,
  CHANGE COLUMN `status` `internal_status` ENUM('PENDING','PRE_ORDER','ON_HOLD','CONFIRMED','READY_TO_DISPATCH','DISPATCHED','DELIVERED','PARTIALLY_DELIVERED','RETURN_PROCESSING','RETURNED','DAMAGED','CANCELLED','EXCHANGE_PROCESSING','PARTIALLY_EXCHANGED','EXCHANGED') NOT NULL DEFAULT 'PENDING',
  DROP INDEX `orders_number_key`,
  ADD UNIQUE KEY `orders_order_number_key` (`order_number`),
  DROP INDEX `orders_store_id_status_created_at_idx`,
  ADD KEY `orders_store_id_internal_status_order_date_idx` (`store_id`, `internal_status`, `order_date`),
  MODIFY COLUMN `order_date` DATETIME(3) NOT NULL,
  MODIFY COLUMN `amount_paid` DECIMAL(14,2) NULL,
  DROP COLUMN `subtotal`,
  DROP COLUMN `discount_total`,
  DROP COLUMN `total`,
  ADD COLUMN `customer_alternative_phone_snapshot` VARCHAR(32) NULL AFTER `customer_phone_snapshot`,
  ADD COLUMN `address_id` INT UNSIGNED NULL AFTER `customer_id`,
  ADD COLUMN `district_snapshot` VARCHAR(100) NULL,
  ADD COLUMN `courier_status` VARCHAR(100) NULL,
  ADD COLUMN `has_settlement_discrepancy` TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN `gross_product_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `line_discount_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `order_discount_type` ENUM('FIXED','PERCENTAGE') NULL,
  ADD COLUMN `order_discount_value` DECIMAL(14,2) NULL,
  ADD COLUMN `order_discount_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `net_product_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `customer_collectable_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `amount_paid_at` DATETIME(3) NULL,
  ADD COLUMN `courier_collected_amount` DECIMAL(14,2) NULL,
  ADD COLUMN `courier_delivery_charge` DECIMAL(14,2) NULL,
  ADD COLUMN `courier_cod_charge` DECIMAL(14,2) NULL,
  ADD COLUMN `courier_other_deductions` DECIMAL(14,2) NULL,
  ADD COLUMN `courier_consignment_id` VARCHAR(120) NULL,
  ADD COLUMN `courier_tracking_code` VARCHAR(120) NULL,
  ADD COLUMN `internal_note` TEXT NULL,
  ADD COLUMN `courier_note` TEXT NULL,
  ADD COLUMN `inventory_state` ENUM('NONE','RESERVED','DEDUCTED') NOT NULL DEFAULT 'NONE',
  ADD COLUMN `exchange_original_order_id` INT UNSIGNED NULL,
  ADD COLUMN `is_exchange_order` TINYINT(1) NOT NULL DEFAULT 0,
  ADD KEY `orders_channel_order_date_idx` (`channel`, `order_date`),
  ADD KEY `orders_courier_consignment_id_idx` (`courier_consignment_id`),
  ADD KEY `orders_settlement_status_order_date_idx` (`settlement_status`, `order_date`),
  ADD KEY `orders_exchange_original_order_id_idx` (`exchange_original_order_id`),
  ADD CONSTRAINT `orders_exchange_original_order_id_fkey` FOREIGN KEY (`exchange_original_order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `order_lines`
  CHANGE COLUMN `sku_snapshot` `variant_sku_snapshot` VARCHAR(100) NOT NULL,
  CHANGE COLUMN `title_snapshot` `product_title_snapshot` VARCHAR(180) NOT NULL,
  DROP COLUMN `discount`,
  DROP COLUMN `line_total`,
  ADD COLUMN `product_sku_snapshot` VARCHAR(100) NOT NULL,
  ADD COLUMN `variant_label_snapshot` VARCHAR(255) NOT NULL,
  ADD COLUMN `line_status` VARCHAR(32) NULL,
  ADD COLUMN `list_unit_price` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `line_discount_type` ENUM('FIXED','PERCENTAGE') NULL,
  ADD COLUMN `line_discount_value` DECIMAL(14,2) NULL,
  ADD COLUMN `line_discount_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `net_line_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN `cost_snapshot_quantity` INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN `parent_line_id` INT UNSIGNED NULL,
  ADD COLUMN `split_reason` VARCHAR(40) NULL,
  ADD COLUMN `inspection_status` ENUM('PENDING','RESTOCKED','DAMAGED') NULL,
  ADD KEY `order_lines_delivered_at_idx` (`delivered_at`),
  ADD CONSTRAINT `order_lines_parent_line_id_fkey` FOREIGN KEY (`parent_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `customers`
  DROP INDEX `customers_phone_idx`,
  DROP COLUMN `phone`,
  DROP COLUMN `alternate_phones`,
  DROP COLUMN `email`,
  DROP COLUMN `address`,
  ADD COLUMN `notes` TEXT NULL,
  ADD COLUMN `version` INT UNSIGNED NOT NULL DEFAULT 1;

CREATE TABLE `customer_phones` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `customer_id` INT UNSIGNED NOT NULL,
  `phone` VARCHAR(30) NOT NULL,
  `normalised_phone` VARCHAR(30) NOT NULL,
  `phone_type` VARCHAR(20) NOT NULL,
  `is_primary` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `customer_phones_normalised_phone_idx` (`normalised_phone`),
  KEY `customer_phones_customer_id_is_primary_idx` (`customer_id`, `is_primary`),
  CONSTRAINT `customer_phones_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `customer_addresses` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `customer_id` INT UNSIGNED NOT NULL,
  `label` VARCHAR(80) NULL,
  `address` TEXT NOT NULL,
  `district` VARCHAR(100) NOT NULL,
  `additional_information` TEXT NULL,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `customer_addresses_public_id_key` (`public_id`),
  KEY `customer_addresses_customer_id_is_default_idx` (`customer_id`, `is_default`),
  CONSTRAINT `customer_addresses_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `orders`
  ADD CONSTRAINT `orders_address_id_fkey` FOREIGN KEY (`address_id`) REFERENCES `customer_addresses` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `order_stock_reservations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id` INT UNSIGNED NOT NULL,
  `order_line_id` INT UNSIGNED NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `quantity` INT UNSIGNED NOT NULL,
  `released_quantity` INT UNSIGNED NOT NULL DEFAULT 0,
  `status` ENUM('ACTIVE','PARTIALLY_RELEASED','CONSUMED','RELEASED') NOT NULL DEFAULT 'ACTIVE',
  `reserved_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `released_at` DATETIME(3) NULL,
  `created_by` INT UNSIGNED NULL,
  PRIMARY KEY (`id`),
  KEY `order_stock_reservations_order_id_status_idx` (`order_id`, `status`),
  KEY `order_stock_reservations_store_id_variant_id_status_idx` (`store_id`, `variant_id`, `status`),
  CONSTRAINT `order_stock_reservations_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_stock_reservations_order_line_id_fkey` FOREIGN KEY (`order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_stock_reservations_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_stock_reservations_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_stock_reservations_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `order_status_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id` INT UNSIGNED NOT NULL,
  `order_line_id` INT UNSIGNED NULL,
  `from_status` VARCHAR(32) NULL,
  `to_status` VARCHAR(32) NOT NULL,
  `change_source` ENUM('USER','COURIER_WEBHOOK','SYSTEM','ADMIN_OVERRIDE') NOT NULL,
  `reason` VARCHAR(500) NULL,
  `preview_json` JSON NULL,
  `actor_user_id` INT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `order_status_history_order_id_created_at_idx` (`order_id`, `created_at`),
  KEY `order_status_history_order_line_id_created_at_idx` (`order_line_id`, `created_at`),
  CONSTRAINT `order_status_history_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_status_history_order_line_id_fkey` FOREIGN KEY (`order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_status_history_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `order_line_revisions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id` INT UNSIGNED NOT NULL,
  `order_line_id` INT UNSIGNED NULL,
  `revision_number` INT UNSIGNED NOT NULL,
  `before_json` JSON NOT NULL,
  `after_json` JSON NOT NULL,
  `reason` VARCHAR(500) NOT NULL,
  `actor_user_id` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `order_line_revisions_order_id_revision_number_key` (`order_id`, `revision_number`),
  KEY `order_line_revisions_order_line_id_created_at_idx` (`order_line_id`, `created_at`),
  CONSTRAINT `order_line_revisions_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_line_revisions_order_line_id_fkey` FOREIGN KEY (`order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `order_line_revisions_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `record_warnings` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `record_type` VARCHAR(40) NOT NULL,
  `record_id` BIGINT UNSIGNED NOT NULL,
  `warning_code` VARCHAR(80) NOT NULL,
  `severity` ENUM('INFO','WARNING','CRITICAL') NOT NULL,
  `message` VARCHAR(500) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_by` INT UNSIGNED NULL,
  `resolved_at` DATETIME(3) NULL,
  `resolved_by` INT UNSIGNED NULL,
  `resolution_note` VARCHAR(500) NULL,
  PRIMARY KEY (`id`),
  KEY `record_warnings_record_type_record_id_is_active_idx` (`record_type`, `record_id`, `is_active`),
  CONSTRAINT `record_warnings_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `record_warnings_resolved_by_fkey` FOREIGN KEY (`resolved_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `setting_options` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `setting_group` VARCHAR(60) NOT NULL,
  `code` VARCHAR(80) NOT NULL,
  `label` VARCHAR(120) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `setting_options_setting_group_code_key` (`setting_group`, `code`),
  KEY `setting_options_setting_group_is_active_sort_order_idx` (`setting_group`, `is_active`, `sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `returns` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `return_number` VARCHAR(40) NOT NULL,
  `order_id` INT UNSIGNED NOT NULL,
  `reason_code` VARCHAR(60) NOT NULL,
  `note` VARCHAR(500) NULL,
  `status` ENUM('PROCESSING','RECEIVED','INSPECTION_PENDING','PARTIALLY_INSPECTED','INSPECTED','CANCELLED') NOT NULL DEFAULT 'PROCESSING',
  `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `started_by` INT UNSIGNED NULL,
  `received_at` DATETIME(3) NULL,
  `received_by` INT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `returns_public_id_key` (`public_id`),
  UNIQUE KEY `returns_return_number_key` (`return_number`),
  KEY `returns_order_id_created_at_idx` (`order_id`, `created_at`),
  CONSTRAINT `returns_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `returns_started_by_fkey` FOREIGN KEY (`started_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `returns_received_by_fkey` FOREIGN KEY (`received_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `return_lines` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `return_id` INT UNSIGNED NOT NULL,
  `order_line_id` INT UNSIGNED NOT NULL,
  `quantity_expected` INT UNSIGNED NOT NULL,
  `quantity_received` INT UNSIGNED NOT NULL DEFAULT 0,
  `quantity_pending_inspection` INT UNSIGNED NOT NULL DEFAULT 0,
  `quantity_restocked` INT UNSIGNED NOT NULL DEFAULT 0,
  `quantity_damaged` INT UNSIGNED NOT NULL DEFAULT 0,
  `reason_code` VARCHAR(60) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `return_lines_order_line_id_idx` (`order_line_id`),
  CONSTRAINT `return_lines_return_id_fkey` FOREIGN KEY (`return_id`) REFERENCES `returns` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `return_lines_order_line_id_fkey` FOREIGN KEY (`order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `return_inspections` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `return_id` INT UNSIGNED NOT NULL,
  `note` VARCHAR(500) NULL,
  `inspected_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `inspected_by` INT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `return_inspections_public_id_key` (`public_id`),
  KEY `return_inspections_return_id_inspected_at_idx` (`return_id`, `inspected_at`),
  CONSTRAINT `return_inspections_return_id_fkey` FOREIGN KEY (`return_id`) REFERENCES `returns` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `return_inspections_inspected_by_fkey` FOREIGN KEY (`inspected_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `return_inspection_lines` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `inspection_id` INT UNSIGNED NOT NULL,
  `return_line_id` INT UNSIGNED NOT NULL,
  `order_line_id` INT UNSIGNED NOT NULL,
  `restocked_quantity` INT UNSIGNED NOT NULL,
  `damaged_quantity` INT UNSIGNED NOT NULL,
  `note` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `return_inspection_lines_return_line_id_idx` (`return_line_id`),
  CONSTRAINT `return_inspection_lines_inspection_id_fkey` FOREIGN KEY (`inspection_id`) REFERENCES `return_inspections` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `return_inspection_lines_return_line_id_fkey` FOREIGN KEY (`return_line_id`) REFERENCES `return_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `return_inspection_lines_order_line_id_fkey` FOREIGN KEY (`order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `exchange_selections` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `original_order_id` INT UNSIGNED NOT NULL,
  `created_by` INT UNSIGNED NOT NULL,
  `status` ENUM('OPEN','CONSUMED','EXPIRED','CANCELLED') NOT NULL DEFAULT 'OPEN',
  `expires_at` DATETIME(3) NOT NULL,
  `consumed_by_order_id` INT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `consumed_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `exchange_selections_public_id_key` (`public_id`),
  KEY `exchange_selections_original_order_id_status_expires_at_idx` (`original_order_id`, `status`, `expires_at`),
  CONSTRAINT `exchange_selections_original_order_id_fkey` FOREIGN KEY (`original_order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_selections_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_selections_consumed_by_order_id_fkey` FOREIGN KEY (`consumed_by_order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `exchange_selection_lines` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `selection_id` INT UNSIGNED NOT NULL,
  `original_order_line_id` INT UNSIGNED NOT NULL,
  `quantity` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `exchange_selection_lines_original_order_line_id_idx` (`original_order_line_id`),
  CONSTRAINT `exchange_selection_lines_selection_id_fkey` FOREIGN KEY (`selection_id`) REFERENCES `exchange_selections` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_selection_lines_original_order_line_id_fkey` FOREIGN KEY (`original_order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `exchange_order_links` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `original_order_id` INT UNSIGNED NOT NULL,
  `exchange_order_id` INT UNSIGNED NOT NULL,
  `original_order_line_id` INT UNSIGNED NOT NULL,
  `quantity` INT UNSIGNED NOT NULL,
  `status` ENUM('PROCESSING','EXCHANGED','REVERTED') NOT NULL DEFAULT 'PROCESSING',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_by` INT UNSIGNED NOT NULL,
  `completed_at` DATETIME(3) NULL,
  `reverted_at` DATETIME(3) NULL,
  `revert_reason` VARCHAR(500) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `exchange_order_links_public_id_key` (`public_id`),
  KEY `exchange_order_links_original_order_id_idx` (`original_order_id`),
  KEY `exchange_order_links_exchange_order_id_idx` (`exchange_order_id`),
  KEY `exchange_order_links_original_order_line_id_idx` (`original_order_line_id`),
  CONSTRAINT `exchange_order_links_original_order_id_fkey` FOREIGN KEY (`original_order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_order_links_exchange_order_id_fkey` FOREIGN KEY (`exchange_order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_order_links_original_order_line_id_fkey` FOREIGN KEY (`original_order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_order_links_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `returns` ADD COLUMN `return_type` ENUM('CUSTOMER_RETURN','EXCHANGE_GOODS') NOT NULL DEFAULT 'CUSTOMER_RETURN' AFTER `reason_code`;

CREATE TABLE `exchange_goods_receipts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `exchange_order_link_id` INT UNSIGNED NOT NULL,
  `return_id` INT UNSIGNED NOT NULL,
  `return_line_id` INT UNSIGNED NOT NULL,
  `original_order_id` INT UNSIGNED NOT NULL,
  `original_order_line_id` INT UNSIGNED NOT NULL,
  `store_id` INT UNSIGNED NOT NULL,
  `quantity_received` INT UNSIGNED NOT NULL,
  `received_at` DATETIME(3) NOT NULL,
  `received_by` INT UNSIGNED NOT NULL,
  `status` ENUM('PENDING_INSPECTION','INSPECTED','REVERSED') NOT NULL DEFAULT 'PENDING_INSPECTION',
  `reversed_at` DATETIME(3) NULL,
  `reversed_by` INT UNSIGNED NULL,
  `reversal_reason` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `exchange_goods_receipts_public_id_key` (`public_id`),
  UNIQUE KEY `exchange_goods_receipts_return_line_id_key` (`return_line_id`),
  KEY `exchange_goods_receipts_original_order_id_idx` (`original_order_id`),
  KEY `exchange_goods_receipts_original_order_line_id_idx` (`original_order_line_id`),
  CONSTRAINT `exchange_goods_receipts_exchange_order_link_id_fkey` FOREIGN KEY (`exchange_order_link_id`) REFERENCES `exchange_order_links` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_goods_receipts_return_id_fkey` FOREIGN KEY (`return_id`) REFERENCES `returns` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_goods_receipts_return_line_id_fkey` FOREIGN KEY (`return_line_id`) REFERENCES `return_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_goods_receipts_original_order_id_fkey` FOREIGN KEY (`original_order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_goods_receipts_original_order_line_id_fkey` FOREIGN KEY (`original_order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_goods_receipts_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_goods_receipts_received_by_fkey` FOREIGN KEY (`received_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `exchange_goods_receipts_reversed_by_fkey` FOREIGN KEY (`reversed_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `refunds` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `public_id` VARCHAR(30) NOT NULL,
  `refund_number` VARCHAR(40) NOT NULL,
  `order_id` INT UNSIGNED NOT NULL,
  `amount` DECIMAL(14,2) NOT NULL,
  `refund_date` DATETIME(3) NOT NULL,
  `method` VARCHAR(40) NOT NULL,
  `reason_code` VARCHAR(60) NOT NULL,
  `note` VARCHAR(500) NULL,
  `linked_order_line_id` INT UNSIGNED NULL,
  `status` ENUM('RECORDED','VOIDED') NOT NULL DEFAULT 'RECORDED',
  `override_limit` BOOLEAN NOT NULL DEFAULT FALSE,
  `override_reason` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_by` INT UNSIGNED NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  `updated_by` INT UNSIGNED NULL,
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `refunds_public_id_key` (`public_id`),
  UNIQUE KEY `refunds_refund_number_key` (`refund_number`),
  KEY `refunds_order_id_refund_date_idx` (`order_id`, `refund_date`),
  KEY `refunds_order_id_status_idx` (`order_id`, `status`),
  CONSTRAINT `refunds_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `refunds_linked_order_line_id_fkey` FOREIGN KEY (`linked_order_line_id`) REFERENCES `order_lines` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `refunds_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `refunds_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `products` ADD COLUMN `version` INT UNSIGNED NOT NULL DEFAULT 1;
ALTER TABLE `product_variants` ADD COLUMN `version` INT UNSIGNED NOT NULL DEFAULT 1;

CREATE TABLE `product_attributes` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `product_attributes_public_id_key` (`public_id`),
  UNIQUE KEY `product_attributes_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `product_attribute_values` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `attribute_id` INT UNSIGNED NOT NULL,
  `value` VARCHAR(80) NOT NULL,
  `sku_code` VARCHAR(20) NULL,
  `colour_hex` CHAR(7) NULL,
  `position` INT UNSIGNED DEFAULT 0 NOT NULL,
  `status` ENUM('ACTIVE','INACTIVE','ARCHIVED') DEFAULT 'ACTIVE' NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `product_attribute_values_public_id_key` (`public_id`),
  UNIQUE KEY `product_attribute_values_attribute_id_value_key` (`attribute_id`, `value`),
  UNIQUE KEY `product_attribute_values_attribute_id_sku_code_key` (`attribute_id`, `sku_code`),
  KEY `product_attribute_values_attribute_id_status_position_idx` (`attribute_id`, `status`, `position`),
  CONSTRAINT `product_attribute_values_attribute_id_fkey` FOREIGN KEY (`attribute_id`) REFERENCES `product_attributes` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `product_variant_attribute_values` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `variant_id` INT UNSIGNED NOT NULL,
  `value_id` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `product_variant_attribute_values_variant_id_value_id_key` (`variant_id`, `value_id`),
  KEY `product_variant_attribute_values_value_id_idx` (`value_id`),
  CONSTRAINT `product_variant_attribute_values_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `product_variant_attribute_values_value_id_fkey` FOREIGN KEY (`value_id`) REFERENCES `product_attribute_values` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `media_assets` (
  `id` INT UNSIGNED AUTO_INCREMENT NOT NULL,
  `public_id` VARCHAR(30) NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(40) NOT NULL,
  `size_bytes` INT UNSIGNED NOT NULL,
  `sha256` CHAR(64) NOT NULL,
  `content` LONGBLOB NOT NULL,
  `uploaded_by_id` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `media_assets_public_id_key` (`public_id`),
  KEY `media_assets_uploaded_by_id_created_at_idx` (`uploaded_by_id`, `created_at`),
  CONSTRAINT `media_assets_uploaded_by_id_fkey` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `auth_login_limits` (
  `key_hash` CHAR(64) NOT NULL,
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `window_started_at` DATETIME(3) NOT NULL,
  `blocked_until` DATETIME(3) NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`key_hash`),
  KEY `auth_login_limits_blocked_until_idx` (`blocked_until`),
  KEY `auth_login_limits_updated_at_idx` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
