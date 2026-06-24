CREATE DATABASE IF NOT EXISTS food_delivery;
USE food_delivery;

CREATE TABLE IF NOT EXISTS admin (
  admin_id INT PRIMARY KEY,
  admin_name VARCHAR(100) NOT NULL,
  admin_password VARCHAR(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS customer (
  customer_id INT AUTO_INCREMENT PRIMARY KEY,
  customer_name VARCHAR(100) NOT NULL,
  customer_address VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(30) NULL,
  customer_password VARCHAR(255) NOT NULL,
  customer_email VARCHAR(120) NOT NULL UNIQUE,
  account_status ENUM('ACTIVE', 'UNDER_REVIEW', 'RESTRICTED', 'SUSPENDED', 'BLOCKED') NOT NULL DEFAULT 'ACTIVE',
  cancellation_count INT NOT NULL DEFAULT 0,
  admin_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_id)
    REFERENCES admin(admin_id)
    ON UPDATE CASCADE
    ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS restaurant (
  restaurant_id INT PRIMARY KEY,
  restaurant_name VARCHAR(120) NOT NULL,
  restaurant_address VARCHAR(255) NOT NULL,
  restaurant_password VARCHAR(255) NOT NULL,
  restaurant_phoneno VARCHAR(30) NOT NULL,
  admin_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_id)
    REFERENCES admin(admin_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS category (
  category_id INT PRIMARY KEY,
  category_name VARCHAR(100) NOT NULL,
  restaurant_id INT NOT NULL,
  FOREIGN KEY (restaurant_id)
    REFERENCES restaurant(restaurant_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS menu_item (
  item_code INT PRIMARY KEY,
  item_name VARCHAR(120) NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  image_url VARCHAR(500) NULL,
  available_quantity INT NOT NULL DEFAULT 100,
  restaurant_id INT NOT NULL,
  category_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (restaurant_id)
    REFERENCES restaurant(restaurant_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (category_id)
    REFERENCES category(category_id)
    ON UPDATE CASCADE
    ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payment_details (
  payment_id INT PRIMARY KEY,
  payment_mode VARCHAR(50) NOT NULL DEFAULT 'Cash On Delivery',
  payment_timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_details (
  order_id INT PRIMARY KEY,
  order_timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  payment_amount DECIMAL(10, 2) NOT NULL DEFAULT 0,
  order_status ENUM('CONFIRMED', 'ACCEPTED', 'REJECTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED') NOT NULL DEFAULT 'CONFIRMED',
  customer_id INT NOT NULL,
  payment_id INT NOT NULL,
  FOREIGN KEY (customer_id)
    REFERENCES customer(customer_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (payment_id)
    REFERENCES payment_details(payment_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  food_code INT NOT NULL,
  item_code INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  FOREIGN KEY (order_id)
    REFERENCES order_details(order_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (item_code)
    REFERENCES menu_item(item_code)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS delivery_partner (
  partner_id INT PRIMARY KEY,
  partner_name VARCHAR(100) NOT NULL,
  phone_no VARCHAR(30) NOT NULL,
  availability_status ENUM('AVAILABLE', 'ON_DELIVERY', 'OFFLINE') NOT NULL DEFAULT 'AVAILABLE'
);

CREATE TABLE IF NOT EXISTS delivery_details (
  delivery_id INT PRIMARY KEY,
  order_id INT NOT NULL,
  delivery_status ENUM('PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
  delivery_address VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(30) NULL,
  delivery_partner_id INT NULL,
  FOREIGN KEY (order_id)
    REFERENCES order_details(order_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (delivery_partner_id)
    REFERENCES delivery_partner(partner_id)
    ON UPDATE CASCADE
    ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS fraud_detection (
  id INT PRIMARY KEY,
  customer_id INT NOT NULL,
  flag BOOLEAN NOT NULL DEFAULT TRUE,
  reason VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id)
    REFERENCES customer(customer_id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS registration_otps (
  email VARCHAR(120) PRIMARY KEY,
  customer_name VARCHAR(100) NOT NULL,
  customer_address VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  otp_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contact (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(100) NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE customer
  MODIFY customer_address VARCHAR(255) NULL,
  MODIFY account_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS cancellation_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE delivery_details
  ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30) NULL;

UPDATE customer
SET account_status = UPPER(account_status)
WHERE account_status IS NOT NULL;

UPDATE customer
SET is_verified = TRUE
WHERE is_verified IS NULL;

ALTER TABLE menu_item
  MODIFY price DECIMAL(10, 2) NULL,
  MODIFY image_url VARCHAR(500) NULL,
  ADD COLUMN IF NOT EXISTS category_id INT NULL,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE fraud_detection
  MODIFY reason VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE registration_otps
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE contact
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

INSERT IGNORE INTO admin (admin_id, admin_name, admin_password)
VALUES (1, 'Default Admin', '$2a$10$zUlJ7vLUwfgunrjuK7uEqeSrpmhZoJcPn7wgjZGeV0rlkZ6aoAZRq');

INSERT IGNORE INTO restaurant (restaurant_id, restaurant_name, restaurant_address, restaurant_password, restaurant_phoneno, admin_id)
VALUES
  (1, 'Foodie Delight Kitchen', 'Main Road, Dhaka', 'restaurant123', '01700000000', 1);

INSERT IGNORE INTO category (category_id, category_name, restaurant_id)
VALUES
  (1, 'Pizza', 1),
  (2, 'Burger', 1),
  (3, 'Salad', 1);

INSERT IGNORE INTO menu_item (item_code, item_name, price, image_url, available_quantity, restaurant_id, category_id)
VALUES
  (1001, 'Margherita Pizza', 899.00, 'https://placehold.co/600x400?text=Pizza', 50, 1, 1),
  (1002, 'Chicken Burger', 649.00, 'https://placehold.co/600x400?text=Burger', 50, 1, 2),
  (1003, 'Caesar Salad', 525.00, 'https://placehold.co/600x400?text=Salad', 50, 1, 3);

INSERT IGNORE INTO delivery_partner (partner_id, partner_name, phone_no, availability_status)
VALUES
  (1, 'Alex Rivera', '01711111111', 'AVAILABLE'),
  (2, 'Maya Chen', '01722222222', 'AVAILABLE');
