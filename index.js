import express from 'express';
import path from 'path';
import db from './src/config/db.js';
import { loginHandler } from './src/handler/loginHandler.js';
import { registerHandler, resendOtpHandler, verifyOtpHandler } from './src/handler/registerHandler.js';
import { adminSessionHandler, loginAdminHandler, logoutAdminHandler, requireAdmin } from './src/handler/adminHandler.js';
import { addMenuItem } from './src/handler/addMenuItemHandler.js';

const PORT = Number(process.env.PORT || 4000);
const DEFAULT_RESTAURANT_ID = Number(process.env.DEFAULT_RESTAURANT_ID || 1);
const app = express();

app.disable('x-powered-by');
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
});
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(express.static(path.join(process.cwd(), 'src', 'styles')));

const templates = path.resolve(process.cwd(), 'src', 'templates');

const sendPage = (res, fileName) => {
    res.sendFile(path.join(templates, fileName));
};

const BLOCKED_CUSTOMER_STATUSES = ['RESTRICTED', 'SUSPENDED', 'BLOCKED'];
const CUSTOMER_CANCEL_WINDOW_MINUTES = 10;
const CUSTOMER_CANCEL_WINDOW_SECONDS = CUSTOMER_CANCEL_WINDOW_MINUTES * 60;
const FAILED_ORDER_FRAUD_LIMIT = 5;
const FAILED_ORDER_STATUSES = ['CANCELLED', 'REJECTED'];

const isPositiveInteger = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0;

const toPositiveInteger = (value) => {
    const normalized = Number(value);
    return Number.isSafeInteger(normalized) && normalized > 0 ? normalized : null;
};

const toNonNegativeInteger = (value, fallback = 0) => {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }

    const normalized = Number(value);
    return Number.isSafeInteger(normalized) && normalized >= 0 ? normalized : null;
};

const toMoney = (value) => {
    const normalized = Number(value);
    return Number.isFinite(normalized) && normalized >= 0 ? Number(normalized.toFixed(2)) : null;
};

const sanitizeText = (value, maxLength) => String(value || '').trim().slice(0, maxLength);

const isHttpUrl = (value) => {
    if (!value) {
        return true;
    }

    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol);
    } catch {
        return false;
    }
};

const createLockedSequenceId = async (connection, tableName, columnName) => {
    const lockName = `food_delivery:${tableName}:${columnName}`;
    const [lockRows] = await connection.query('SELECT GET_LOCK(?, 10) AS acquired', [lockName]);

    if (Number(lockRows[0]?.acquired) !== 1) {
        throw new Error('The system is busy. Please try again.');
    }

    try {
        const [nextIdRows] = await connection.query(`SELECT COALESCE(MAX(${columnName}), 0) + 1 AS nextId FROM ${tableName}`);
        return Number(nextIdRows[0].nextId);
    } finally {
        await connection.query('SELECT RELEASE_LOCK(?)', [lockName]);
    }
};

const ensureColumn = async (tableName, columnName, columnDefinition) => {
    const databaseName = process.env.DB_NAME || 'food_delivery';
    const [rows] = await db.promise().query(
        `
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ?
          AND TABLE_NAME = ?
          AND COLUMN_NAME = ?
        LIMIT 1
        `,
        [databaseName, tableName, columnName]
    );

    if (rows.length === 0) {
        await db.promise().query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`);
    }
};

const ensureIndex = async (tableName, indexName, createSql) => {
    const databaseName = process.env.DB_NAME || 'food_delivery';
    const [rows] = await db.promise().query(
        `
        SELECT INDEX_NAME
        FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = ?
          AND TABLE_NAME = ?
          AND INDEX_NAME = ?
        LIMIT 1
        `,
        [databaseName, tableName, indexName]
    );

    if (rows.length === 0) {
        await db.promise().query(createSql);
    }
};

const ensureOrderContactColumns = async () => {
    await ensureColumn('customer', 'customer_phone', 'VARCHAR(30) NULL');
    await ensureColumn('delivery_details', 'customer_phone', 'VARCHAR(30) NULL');
};

const ensureDatabaseIndexes = async () => {
    await ensureIndex('order_details', 'idx_order_details_customer_status', 'CREATE INDEX idx_order_details_customer_status ON order_details (customer_id, order_status)');
    await ensureIndex('delivery_details', 'idx_delivery_details_partner_status', 'CREATE INDEX idx_delivery_details_partner_status ON delivery_details (delivery_partner_id, delivery_status)');
    await ensureIndex('orders', 'idx_orders_order_id', 'CREATE INDEX idx_orders_order_id ON orders (order_id)');
    await ensureIndex('menu_item', 'idx_menu_item_restaurant_category', 'CREATE INDEX idx_menu_item_restaurant_category ON menu_item (restaurant_id, category_id)');
    await ensureIndex('fraud_detection', 'idx_fraud_detection_customer_flag', 'CREATE INDEX idx_fraud_detection_customer_flag ON fraud_detection (customer_id, flag)');
};

const toDisplayStatus = (status) => String(status || '')
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const blockCustomerIfFailedOrderLimitReached = async (connection, customerId) => {
    const [failedRows] = await connection.query(
        `
        SELECT
            c.customer_id AS customerId,
            c.customer_name AS customerName,
            c.customer_email AS customerEmail,
            COUNT(od.order_id) AS failedOrderCount
        FROM customer c
        INNER JOIN order_details od ON od.customer_id = c.customer_id
        WHERE c.customer_id = ?
          AND od.order_status IN (?, ?)
        GROUP BY c.customer_id, c.customer_name, c.customer_email
        `,
        [customerId, ...FAILED_ORDER_STATUSES]
    );

    const failedOrderCount = Number(failedRows[0]?.failedOrderCount || 0);

    if (failedOrderCount >= FAILED_ORDER_FRAUD_LIMIT) {
        const reason = `Customer has ${failedOrderCount} failed/unpicked orders.`;

        await connection.query(
            "UPDATE customer SET account_status = 'BLOCKED' WHERE customer_id = ?",
            [customerId]
        );

        return { blocked: true, failedOrderCount, reason };
    }

    return { blocked: false, failedOrderCount };
};

const findFraudReasons = async (connection, customerId, deliveryAddress) => {
    const reasons = [];

    const [hourlyRows] = await connection.query(
        `
        SELECT COUNT(*) AS orderCount
        FROM order_details
        WHERE customer_id = ?
          AND order_timestamp >= DATE_SUB(NOW(), INTERVAL 1 HOUR)
        `,
        [customerId]
    );

    if (Number(hourlyRows[0].orderCount) >= 4) {
        reasons.push('Multiple orders in a short time window (>=4 orders in 1 hour).');
    }

    const [dailyRows] = await connection.query(
        `
        SELECT COUNT(*) AS orderCount, COALESCE(SUM(payment_amount), 0) AS totalAmount
        FROM order_details
        WHERE customer_id = ?
          AND order_timestamp >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
        `,
        [customerId]
    );

    const dailyOrderCount = Number(dailyRows[0].orderCount);
    const dailyTotalAmount = Number(dailyRows[0].totalAmount);

    if (dailyOrderCount >= 8) {
        reasons.push('Unusually high order frequency (>=8 orders in 24 hours).');
    }

    if (dailyTotalAmount >= 5000) {
        reasons.push('Unusually high payment volume (>=5000 in 24 hours).');
    }

    const normalizedAddress = String(deliveryAddress || '').trim().toLowerCase();
    const suspiciousAddressPattern = /(fake|test|unknown|n\/a|null|xxx)/i;

    if (normalizedAddress.length < 10 || suspiciousAddressPattern.test(normalizedAddress)) {
        reasons.push('Invalid or suspicious delivery address pattern detected.');
    }

    return reasons;
};

const saveFraudFlags = async (connection, customerId, reasons) => {
    if (!Array.isArray(reasons) || reasons.length === 0) {
        return;
    }

    for (const reason of reasons) {
        const nextId = await createLockedSequenceId(connection, 'fraud_detection', 'id');

        await connection.query(
            'INSERT INTO fraud_detection (id, customer_id, flag, reason) VALUES (?, ?, ?, ?)',
            [nextId, customerId, true, reason]
        );
    }

    await connection.query(
        `
        UPDATE customer
        SET account_status = CASE
            WHEN account_status IN ('RESTRICTED', 'SUSPENDED', 'BLOCKED') THEN account_status
            ELSE 'UNDER_REVIEW'
        END
        WHERE customer_id = ?
        `,
        [customerId]
    );
};


app.get('/', (req, res) => {
    sendPage(res, 'index.html');
});
app.get('/login', (req, res) => {
    sendPage(res, 'login.html');
});

app.get('/register', (req, res) => {
    sendPage(res, 'register.html');
});

app.post('/register', registerHandler);

app.get('/verify-otp', (req, res) => {
    sendPage(res, 'verifyOtp.html');
});

app.post('/api/register/verify-otp', verifyOtpHandler);
app.post('/api/register/resend-otp', resendOtpHandler);

app.get('/menu', (req, res) => {
    sendPage(res, 'menu.html');
});

app.post('/login', loginHandler);

app.get('/about', (req, res) => {
    sendPage(res, 'about.html');
});

app.get('/contact', (req, res) => {
    sendPage(res, 'contact.html');
});

app.get('/delivery', (req, res) => {
    sendPage(res, 'delivery.html');
});

app.post('/api/contact', async (req, res) => {
    const name = sanitizeText(req.body?.name, 100);
    const email = sanitizeText(req.body?.email, 100).toLowerCase();
    const message = sanitizeText(req.body?.message, 5000);

    if (!name || !email || !message) {
        return res.status(400).json({ message: 'Name, email, and message are required.' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ message: 'A valid email address is required.' });
    }

    try {
        const [result] = await db.promise().query(
            'INSERT INTO contact (name, email, message) VALUES (?, ?, ?)',
            [name, email, message]
        );

        return res.status(201).json({
            success: true,
            contactId: result.insertId
        });
    } catch (error) {
        console.error('Create contact message error:', error);
        return res.status(500).json({ message: 'Unable to submit your message.' });
    }
});

app.get('/api/contact-requests', requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            `
            SELECT
                id,
                name,
                email,
                message,
                created_at AS createdAt
            FROM contact
            ORDER BY created_at DESC, id DESC
            `
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load contact requests error:', error);
        return res.status(500).json({ message: 'Unable to load contact requests.' });
    }
});

app.delete('/api/contact-requests/:contactId', requireAdmin, async (req, res) => {
    const { contactId } = req.params;

    try {
        const [result] = await db.promise().query(
            'DELETE FROM contact WHERE id = ?',
            [contactId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Contact request not found.' });
        }

        return res.json({ deleted: true, contactId: Number(contactId) });
    } catch (error) {
        console.error('Delete contact request error:', error);
        return res.status(500).json({ message: 'Unable to delete contact request.' });
    }
});

app.get('/admin', (req, res) => {
    sendPage(res, 'admin.html');
});

app.get('/add-menu-item', requireAdmin, (req, res) => {
    sendPage(res, 'addMenuItem.html');
});

app.post('/api/admin/login', loginAdminHandler);
app.post('/api/admin/logout', logoutAdminHandler);
app.get('/api/admin/session', requireAdmin, adminSessionHandler);

// নতুন খাবার যোগ করার রুট (POST)
app.post('/api/menu-items', requireAdmin, addMenuItem);

app.get('/api/menu-items', async (req, res) => {
    try {
        const [rows] = await db.promise().query(`
            SELECT
                mi.item_code AS itemCode,
                mi.item_name AS itemName,
                mi.price,
                mi.image_url AS imageUrl,
                mi.available_quantity AS availableQuantity,
                mi.restaurant_id AS restaurantId,
                r.restaurant_name AS restaurantName,
                c.category_id AS categoryId,
                c.category_name AS categoryName
            FROM menu_item mi
            INNER JOIN restaurant r ON mi.restaurant_id = r.restaurant_id
            LEFT JOIN category c ON mi.category_id = c.category_id
            ORDER BY mi.item_code DESC
        `);
        return res.json(rows);
    } catch (error) {
        console.error('Load menu items error:', error);
        return res.status(500).json({ message: 'Unable to load menu items.' });
    }
});

app.put('/api/menu-items/:itemCode', requireAdmin, async (req, res) => {
    const itemCode = toPositiveInteger(req.params.itemCode);
    const itemName = sanitizeText(req.body?.itemName, 120);
    const price = toMoney(req.body?.price);
    const imageUrl = sanitizeText(req.body?.imageUrl, 500);
    const availableQuantity = toNonNegativeInteger(req.body?.availableQuantity, null);
    const categoryId = req.body?.categoryId ? toPositiveInteger(req.body.categoryId) : null;

    if (!itemCode || !itemName || price === null) {
        return res.status(400).json({ message: 'A valid item code, name, and price are required.' });
    }

    if (availableQuantity === null) {
        return res.status(400).json({ message: 'Available quantity must be zero or greater.' });
    }

    if (!isHttpUrl(imageUrl)) {
        return res.status(400).json({ message: 'Image URL must start with http or https.' });
    }

    try {
        if (categoryId) {
            const [categoryRows] = await db.promise().query(
                'SELECT category_id FROM category WHERE category_id = ? AND restaurant_id = ? LIMIT 1',
                [categoryId, DEFAULT_RESTAURANT_ID]
            );

            if (categoryRows.length === 0) {
                return res.status(400).json({ message: 'Selected category was not found for this restaurant.' });
            }
        }

        const [result] = await db.promise().query(
            `
            UPDATE menu_item
            SET item_name = ?,
                price = ?,
                image_url = ?,
                available_quantity = COALESCE(?, available_quantity),
                category_id = ?
            WHERE item_code = ?
            `,
            [itemName, price, imageUrl || null, availableQuantity, categoryId, itemCode]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Menu item not found with this code.' });
        }

        return res.json({
            success: true,
            message: 'Menu item updated successfully!'
        });
    } catch (error) {
        console.error('Update menu item error:', error);
        return res.status(500).json({ message: 'Internal server error while updating.' });
    }
});

app.delete('/api/menu-items/:itemCode', requireAdmin, async (req, res) => {
    const itemCode = toPositiveInteger(req.params.itemCode);

    if (!itemCode) {
        return res.status(400).json({ message: 'Valid item code is required.' });
    }

    try {
        const [result] = await db.promise().query(
            'DELETE FROM menu_item WHERE item_code = ?',
            [itemCode]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Menu item not found.' });
        }

        return res.json({ deleted: true });
    } catch (error) {
        console.error('Delete menu item error:', error);
        return res.status(500).json({ message: 'Unable to delete menu item.' });
    }
});

// 🌟 এই রুটটি থেকে হার্ডকোডেড ক্যাটাগরি লিস্ট পুরোপুরি মুছে ফেলা হয়েছে!
app.get('/api/admin-options', async (req, res) => {
    try {
        let restaurants = [];
        let categories = [];
        try {
            const [rows] = await db.promise().query(
                `
                SELECT restaurant_id AS restaurantId, restaurant_name AS restaurantName
                FROM restaurant
                WHERE restaurant_id = ?
                `,
                [DEFAULT_RESTAURANT_ID]
            );
            restaurants = rows;
        } catch (error) {
            console.error('Unable to load restaurant options:', error.message);
        }

        try {
            const [rows] = await db.promise().query(`
                SELECT
                    category_id AS categoryId,
                    category_name AS categoryName,
                    restaurant_id AS restaurantId
                FROM category
                WHERE restaurant_id = ?
                ORDER BY category_id DESC
            `,
                [DEFAULT_RESTAURANT_ID]
            );
            categories = rows;
        } catch (error) {
            console.error('Unable to load category options:', error.message);
        }

        return res.json({ restaurants, categories });
    } catch (error) {
        console.error('Load admin options error:', error);
        return res.status(500).json({ message: 'Unable to load admin options.' });
    }
});

app.post('/api/categories', requireAdmin, async (req, res) => {
    const categoryId = toPositiveInteger(req.body?.categoryId);
    const categoryName = sanitizeText(req.body?.categoryName, 100);
    const restaurantId = DEFAULT_RESTAURANT_ID;

    if (!categoryId || !categoryName) {
        return res.status(400).json({ message: 'Category id and name are required.' });
    }

    try {
        await db.promise().query(
            'INSERT INTO category (category_id, category_name, restaurant_id) VALUES (?, ?, ?)',
            [categoryId, categoryName, restaurantId]
        );

        return res.status(201).json({ inserted: true });
    } catch (error) {
        console.error('Create category error:', error);

        if (error && error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'A category with that ID already exists.' });
        }

        return res.status(500).json({ message: 'Unable to add category.' });
    }
});

app.post('/api/restaurants', requireAdmin, async (req, res) => {
    const restaurantName = sanitizeText(req.body?.restaurantName, 120);
    const restaurantAddress = sanitizeText(req.body?.restaurantAddress, 255);
    const restaurantPassword = sanitizeText(req.body?.restaurantPassword, 255);
    const restaurantPhoneNo = sanitizeText(req.body?.restaurantPhoneNo, 30);
    const adminId = toPositiveInteger(req.body?.adminId);
    const restaurantId = DEFAULT_RESTAURANT_ID;

    if (!restaurantName || !restaurantAddress || !restaurantPassword || !restaurantPhoneNo || !adminId) {
        return res.status(400).json({ message: 'Restaurant name, address, password, phone, and admin id are required.' });
    }

    try {
        await db.promise().query(
            `
            INSERT INTO restaurant (restaurant_id, restaurant_name, restaurant_address, restaurant_password, restaurant_phoneno, admin_id)
            VALUES (?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                restaurant_name = VALUES(restaurant_name),
                restaurant_address = VALUES(restaurant_address),
                restaurant_password = VALUES(restaurant_password),
                restaurant_phoneno = VALUES(restaurant_phoneno),
                admin_id = VALUES(admin_id)
            `,
            [restaurantId, restaurantName, restaurantAddress, restaurantPassword, restaurantPhoneNo, adminId]
        );

        return res.status(200).json({ updated: true, restaurantId });
    } catch (error) {
        console.error('Update restaurant error:', error);
        return res.status(500).json({ message: 'Unable to update restaurant.' });
    }
});

app.post('/api/orders/confirm', async (req, res) => {
    const { items } = req.body;
    const customerId = toPositiveInteger(req.body?.customerId);
    const normalizedDeliveryAddress = sanitizeText(req.body?.deliveryAddress, 255);
    const normalizedCustomerPhone = sanitizeText(req.body?.customerPhone, 30);
    const paymentMode = sanitizeText(req.body?.paymentMode || 'Cash On Delivery', 50);

    if (!customerId || !normalizedDeliveryAddress || !normalizedCustomerPhone || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: 'Customer id, delivery address, phone number, and cart items are required.' });
    }

    if (items.length > 50) {
        return res.status(400).json({ message: 'Cart contains too many items.' });
    }

    const connection = await db.promise().getConnection();

    try {
        await connection.beginTransaction();

        const [customers] = await connection.query(
            'SELECT customer_id, account_status FROM customer WHERE customer_id = ? LIMIT 1',
            [customerId]
        );

        if (customers.length === 0) {
            throw new Error('Customer not found. Please register first.');
        }

        const customerStatus = String(customers[0].account_status || '').toUpperCase();
        if (BLOCKED_CUSTOMER_STATUSES.includes(customerStatus)) {
            const error = new Error(customerStatus === 'BLOCKED'
                ? 'Your account is blocked. Further order activities are restricted.'
                : customerStatus === 'SUSPENDED'
                    ? 'Your account has been suspended due to multiple cancellations'
                : 'Your account is blocked or suspended. Please contact admin before placing a new order.');
            error.statusCode = 403;
            throw error;
        }

        await connection.query(
            'UPDATE customer SET customer_phone = ? WHERE customer_id = ?',
            [normalizedCustomerPhone, customerId]
        );

        const paymentId = await createLockedSequenceId(connection, 'payment_details', 'payment_id');

        await connection.query(
            'INSERT INTO payment_details (payment_id, payment_mode, payment_timestamp) VALUES (?, ?, NOW())',
            [paymentId, paymentMode || 'Cash On Delivery']
        );

        const orderId = await createLockedSequenceId(connection, 'order_details', 'order_id');

        let totalAmount = 0;

        for (const item of items) {
            const itemCode = Number(item.itemCode);
            const quantity = Number(item.quantity);

            if (!itemCode || !quantity || quantity <= 0) {
                throw new Error('Invalid cart item payload.');
            }

            const [menuRows] = await connection.query(
                'SELECT price FROM menu_item WHERE item_code = ? LIMIT 1',
                [itemCode]
            );

            if (menuRows.length === 0) {
                throw new Error(`Menu item ${itemCode} not found.`);
            }

            totalAmount += Number(menuRows[0].price) * quantity;
        }

        await connection.query(
            `
            INSERT INTO order_details (order_id, order_timestamp, payment_amount, order_status, customer_id, payment_id)
            VALUES (?, NOW(), ?, ?, ?, ?)
            `,
            [orderId, totalAmount, 'CONFIRMED', customerId, paymentId]
        );

        for (const item of items) {
            await connection.query(
                'INSERT INTO orders (order_id, food_code, item_code, quantity) VALUES (?, ?, ?, ?)',
                [orderId, Number(item.itemCode), Number(item.itemCode), Number(item.quantity)]
            );
        }

        const deliveryId = await createLockedSequenceId(connection, 'delivery_details', 'delivery_id');

        await connection.query(
            `
            INSERT INTO delivery_details (delivery_id, order_id, delivery_status, delivery_address, customer_phone)
            VALUES (?, ?, ?, ?, ?)
            `,
            [deliveryId, orderId, 'PENDING', normalizedDeliveryAddress, normalizedCustomerPhone]
        );

        const fraudReasons = await findFraudReasons(connection, Number(customerId), normalizedDeliveryAddress);
        await saveFraudFlags(connection, Number(customerId), fraudReasons);

        await connection.commit();

        return res.status(201).json({
            message: 'Order confirmed successfully.',
            orderId,
            paymentId,
            deliveryId,
            totalAmount,
            fraudFlagged: fraudReasons.length > 0,
            fraudReasons
        });
    } catch (error) {
        await connection.rollback();
        console.error('Confirm order error:', error);
        return res.status(error.statusCode || 500).json({ message: error.message || 'Unable to confirm order.' });
    } finally {
        connection.release();
    }
});

app.get('/api/orders/customer/:customerId', async (req, res) => {
    const { customerId } = req.params;

    try {
        const [rows] = await db.promise().query(
            `
            SELECT
                od.order_id AS orderId,
                od.order_timestamp AS orderTimestamp,
                DATE_ADD(od.order_timestamp, INTERVAL ? MINUTE) AS cancellationExpiresAt,
                CASE
                    WHEN od.order_status IN ('CONFIRMED', 'ACCEPTED')
                     AND TIMESTAMPDIFF(SECOND, od.order_timestamp, NOW()) <= ?
                    THEN TRUE
                    ELSE FALSE
                END AS canCancel,
                od.payment_amount AS totalAmount,
                od.order_status AS orderStatus,
                dd.delivery_status AS deliveryStatus,
                dd.delivery_address AS deliveryAddress,
                mi.item_code AS itemCode,
                mi.item_name AS itemName,
                o.quantity AS quantity
            FROM order_details od
            LEFT JOIN delivery_details dd ON dd.order_id = od.order_id
            LEFT JOIN orders o ON o.order_id = od.order_id
            LEFT JOIN menu_item mi ON mi.item_code = o.item_code
            WHERE od.customer_id = ?
            ORDER BY od.order_id DESC
            `,
            [CUSTOMER_CANCEL_WINDOW_MINUTES, CUSTOMER_CANCEL_WINDOW_SECONDS, customerId]
        );

        return res.json(rows);
    } catch (error) {
        console.error('Customer order history error:', error);
        return res.status(500).json({ message: 'Unable to load order history.' });
    }
});

app.put('/api/orders/:orderId/cancel', async (req, res) => {
    const { orderId } = req.params;
    const { customerId } = req.body || {};

    if (!customerId) {
        return res.status(400).json({ message: 'Customer id is required.' });
    }

    const connection = await db.promise().getConnection();

    try {
        await connection.beginTransaction();

        const [orders] = await connection.query(
            `
            SELECT
                od.order_id,
                od.customer_id,
                od.order_status,
                od.order_timestamp,
                TIMESTAMPDIFF(SECOND, od.order_timestamp, NOW()) AS orderAgeSeconds,
                c.account_status AS accountStatus
            FROM order_details od
            INNER JOIN customer c ON c.customer_id = od.customer_id
            WHERE od.order_id = ? AND od.customer_id = ?
            LIMIT 1
            FOR UPDATE
            `,
            [orderId, customerId]
        );

        if (orders.length === 0) {
            throw new Error('Order not found for this customer.');
        }

        if (!['CONFIRMED', 'ACCEPTED'].includes(orders[0].order_status)) {
            throw new Error('Only pending or accepted orders can be cancelled by customer.');
        }

        const accountStatus = String(orders[0].accountStatus || '').toUpperCase();
        if (BLOCKED_CUSTOMER_STATUSES.includes(accountStatus)) {
            throw new Error(accountStatus === 'SUSPENDED'
                ? 'Your account has been suspended due to multiple cancellations'
                : 'Your account is blocked. Further order activities are restricted.');
        }

        if (Number(orders[0].orderAgeSeconds) > CUSTOMER_CANCEL_WINDOW_SECONDS) {
            await connection.commit();

            return res.status(400).json({
                cancelled: false,
                orderId: Number(orderId),
                customerId: Number(customerId),
                message: 'Order cancellation time expired. Orders can only be cancelled within 10 minutes.'
            });
        }

        await connection.query(
            "UPDATE order_details SET order_status = 'CANCELLED' WHERE order_id = ?",
            [orderId]
        );

        await connection.query(
            "UPDATE delivery_details SET delivery_status = 'CANCELLED' WHERE order_id = ?",
            [orderId]
        );

        await connection.commit();

        return res.json({
            cancelled: true,
            orderId: Number(orderId),
            customerId: Number(customerId),
            message: 'Order cancelled successfully.'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Cancel order error:', error);
        const message = error.message || 'Unable to cancel order.';
        const statusCode = message.includes('cancellation time expired')
            ? 400
            : (message.includes('suspended') || message.includes('blocked') || message.includes('restricted') ? 403 : 500);
        return res.status(statusCode).json({ message });
    } finally {
        connection.release();
    }
});

app.get('/api/customers', requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            `
            SELECT
                c.customer_id AS customerId,
                c.customer_name AS customerName,
                c.customer_email AS customerEmail,
                c.customer_address AS customerAddress,
                c.account_status AS accountStatus,
                COUNT(od.order_id) AS totalOrders,
                SUM(CASE WHEN od.order_status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelledOrders,
                COALESCE(SUM(CASE WHEN od.order_status = 'DELIVERED' THEN od.payment_amount ELSE 0 END), 0) AS totalSpent
            FROM customer c
            LEFT JOIN order_details od ON od.customer_id = c.customer_id
            GROUP BY c.customer_id, c.customer_name, c.customer_email, c.customer_address, c.account_status
            ORDER BY c.customer_id DESC
            `
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load customers error:', error);
        return res.status(500).json({ message: 'Unable to load customers.' });
    }
});

app.put('/api/customers/:customerId/status', requireAdmin, async (req, res) => {
    const { customerId } = req.params;
    const { accountStatus } = req.body;
    const allowedStatuses = ['ACTIVE', 'UNDER_REVIEW', 'RESTRICTED', 'SUSPENDED', 'BLOCKED'];

    if (!allowedStatuses.includes(accountStatus)) {
        return res.status(400).json({ message: 'Invalid account status.' });
    }

    try {
        const [result] = await db.promise().query(
            'UPDATE customer SET account_status = ? WHERE customer_id = ?',
            [accountStatus, customerId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Customer not found.' });
        }

        return res.json({ updated: true, customerId: Number(customerId), accountStatus });
    } catch (error) {
        console.error('Update customer status error:', error);
        return res.status(500).json({ message: 'Unable to update customer status.' });
    }
});

app.get('/api/orders/admin', requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            `
            SELECT
                od.order_id AS orderId,
                od.order_timestamp AS orderTimestamp,
                od.order_status AS orderStatus,
                od.payment_amount AS totalAmount,
                c.customer_id AS customerId,
                c.customer_name AS customerName,
                dd.delivery_id AS deliveryId,
                dd.delivery_status AS deliveryStatus,
                dd.delivery_address AS deliveryAddress,
                dd.delivery_partner_id AS deliveryPartnerId,
                dp.partner_name AS deliveryPartnerName,
                GROUP_CONCAT(CONCAT(mi.item_name, ' x', o.quantity) SEPARATOR ', ') AS items
            FROM order_details od
            LEFT JOIN customer c ON c.customer_id = od.customer_id
            LEFT JOIN delivery_details dd ON dd.order_id = od.order_id
            LEFT JOIN delivery_partner dp ON dp.partner_id = dd.delivery_partner_id
            LEFT JOIN orders o ON o.order_id = od.order_id
            LEFT JOIN menu_item mi ON mi.item_code = o.item_code
            GROUP BY
                od.order_id,
                od.order_timestamp,
                od.order_status,
                od.payment_amount,
                c.customer_id,
                c.customer_name,
                dd.delivery_id,
                dd.delivery_status,
                dd.delivery_address,
                dd.delivery_partner_id,
                dp.partner_name
            ORDER BY od.order_id DESC
            `
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load admin orders error:', error);
        return res.status(500).json({ message: 'Unable to load orders for admin.' });
    }
});

app.get('/api/restaurants/:restaurantId/orders', requireAdmin, async (req, res) => {
    const statusFilter = String(req.query.status || '').trim();

    try {
        const params = [DEFAULT_RESTAURANT_ID];
        let statusClause = '';

        if (statusFilter) {
            statusClause = ' AND od.order_status = ? ';
            params.push(statusFilter);
        }

        const [rows] = await db.promise().query(
            `
            SELECT
                od.order_id AS orderId,
                od.order_timestamp AS orderTimestamp,
                od.order_status AS orderStatus,
                od.payment_amount AS totalAmount,
                c.customer_id AS customerId,
                c.customer_name AS customerName,
                dd.delivery_status AS deliveryStatus,
                dd.delivery_address AS deliveryAddress,
                GROUP_CONCAT(CONCAT(mi.item_name, ' x', o.quantity) SEPARATOR ', ') AS items
            FROM order_details od
            INNER JOIN orders o ON o.order_id = od.order_id
            INNER JOIN menu_item mi ON mi.item_code = o.item_code
            INNER JOIN customer c ON c.customer_id = od.customer_id
            LEFT JOIN delivery_details dd ON dd.order_id = od.order_id
            WHERE mi.restaurant_id = ?
            ${statusClause}
            GROUP BY
                od.order_id,
                od.order_timestamp,
                od.order_status,
                od.payment_amount,
                c.customer_id,
                c.customer_name,
                dd.delivery_status,
                dd.delivery_address
            ORDER BY od.order_id DESC
            `,
            params
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load restaurant orders error:', error);
        return res.status(500).json({ message: 'Unable to load restaurant orders.' });
    }
});

app.put('/api/orders/:orderId/status', requireAdmin, async (req, res) => {
    const { orderId } = req.params;
    const { orderStatus } = req.body;
    const allowedStatuses = ['CONFIRMED', 'ACCEPTED', 'REJECTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];

    if (!allowedStatuses.includes(orderStatus)) {
        return res.status(400).json({ message: 'Invalid order status.' });
    }

    try {
        const [result] = await db.promise().query(
            'UPDATE order_details SET order_status = ? WHERE order_id = ?',
            [orderStatus, orderId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Order not found.' });
        }

        if (orderStatus === 'ACCEPTED') {
            await db.promise().query(
                `
                UPDATE delivery_details
                SET delivery_status = 'PENDING'
                WHERE order_id = ?
                  AND delivery_partner_id IS NULL
                  AND delivery_status NOT IN ('DELIVERED', 'CANCELLED')
                `,
                [orderId]
            );
        }

        if (orderStatus === 'OUT_FOR_DELIVERY' || orderStatus === 'DELIVERED') {
            const deliveryStatus = orderStatus === 'OUT_FOR_DELIVERY' ? 'IN_TRANSIT' : 'DELIVERED';
            await db.promise().query(
                'UPDATE delivery_details SET delivery_status = ? WHERE order_id = ?',
                [deliveryStatus, orderId]
            );
        }

        if (['REJECTED', 'CANCELLED'].includes(orderStatus)) {
            const [customerRows] = await db.promise().query(
                'SELECT customer_id AS customerId FROM order_details WHERE order_id = ? LIMIT 1',
                [orderId]
            );
            if (customerRows.length > 0) {
                await blockCustomerIfFailedOrderLimitReached(db.promise(), Number(customerRows[0].customerId));
            }
        }

        return res.json({ updated: true, orderId: Number(orderId), orderStatus, orderStatusLabel: toDisplayStatus(orderStatus) });
    } catch (error) {
        console.error('Update order status error:', error);
        return res.status(500).json({ message: 'Unable to update order status.' });
    }
});

app.get('/api/fraud-flags', requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            `
            SELECT
                fd.id,
                fd.customer_id AS customerId,
                c.customer_name AS customerName,
                c.account_status AS accountStatus,
                fd.reason,
                MAX(od.order_timestamp) AS lastOrderTimestamp
            FROM fraud_detection fd
            INNER JOIN customer c ON c.customer_id = fd.customer_id
            LEFT JOIN order_details od ON od.customer_id = fd.customer_id
            WHERE fd.flag = TRUE
            GROUP BY fd.id, fd.customer_id, c.customer_name, c.account_status, fd.reason
            ORDER BY fd.id DESC
            `
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load fraud flags error:', error);
        return res.status(500).json({ message: 'Unable to load fraud flags.' });
    }
});

app.post('/api/fraud-detection/run/:customerId', requireAdmin, async (req, res) => {
    const { customerId } = req.params;
    const connection = await db.promise().getConnection();

    try {
        const [customers] = await connection.query(
            'SELECT customer_id, customer_address FROM customer WHERE customer_id = ? LIMIT 1',
            [customerId]
        );

        if (customers.length === 0) {
            return res.status(404).json({ message: 'Customer not found.' });
        }

        const reasons = await findFraudReasons(connection, Number(customerId), customers[0].customer_address);
        await saveFraudFlags(connection, Number(customerId), reasons);

        return res.json({
            flagged: reasons.length > 0,
            customerId: Number(customerId),
            reasons
        });
    } catch (error) {
        console.error('Run fraud detection error:', error);
        return res.status(500).json({ message: 'Unable to run fraud detection.' });
    } finally {
        connection.release();
    }
});

app.put('/api/fraud-flags/:customerId/restrict', requireAdmin, async (req, res) => {
    const { customerId } = req.params;

    try {
        const [result] = await db.promise().query(
            "UPDATE customer SET account_status = 'RESTRICTED' WHERE customer_id = ?",
            [customerId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Customer not found.' });
        }

        return res.json({ restricted: true, customerId: Number(customerId) });
    } catch (error) {
        console.error('Restrict customer error:', error);
        return res.status(500).json({ message: 'Unable to restrict customer.' });
    }
});

app.delete('/api/fraud-flags/:flagId', requireAdmin, async (req, res) => {
    const { flagId } = req.params;

    try {
        const [result] = await db.promise().query(
            'UPDATE fraud_detection SET flag = FALSE WHERE id = ?',
            [flagId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Fraud flag not found.' });
        }

        return res.json({ cleared: true, flagId: Number(flagId) });
    } catch (error) {
        console.error('Clear fraud flag error:', error);
        return res.status(500).json({ message: 'Unable to clear fraud flag.' });
    }
});

app.get('/api/delivery-partners', requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            'SELECT partner_id AS partnerId, partner_name AS partnerName, phone_no AS phoneNo, availability_status AS availabilityStatus FROM delivery_partner ORDER BY partner_id DESC'
        );
        return res.json(rows);
    } catch (error) {
        console.error('Load delivery partners error:', error);
        return res.status(500).json({ message: 'Unable to load delivery partners.' });
    }
});

app.put('/api/delivery/:orderId/status', requireAdmin, async (req, res) => {
    const { orderId } = req.params;
    const { deliveryStatus } = req.body || {};
    const allowedStatuses = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'CANCELLED'];

    if (!allowedStatuses.includes(deliveryStatus)) {
        return res.status(400).json({ message: 'Invalid delivery status.' });
    }

    try {
        const [result] = await db.promise().query(
            'UPDATE delivery_details SET delivery_status = ? WHERE order_id = ?',
            [deliveryStatus, orderId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Delivery record not found.' });
        }

        return res.json({ updated: true, orderId: Number(orderId), deliveryStatus });
    } catch (error) {
        console.error('Update delivery status error:', error);
        return res.status(500).json({ message: 'Unable to update delivery status.' });
    }
});

app.get('/api/payments/summary', requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            `
            SELECT
                pd.payment_mode AS paymentMode,
                COUNT(pd.payment_id) AS totalTransactions,
                COALESCE(SUM(od.payment_amount), 0) AS totalAmount
            FROM payment_details pd
            INNER JOIN order_details od ON od.payment_id = pd.payment_id
            WHERE od.order_status = 'DELIVERED'
            GROUP BY pd.payment_mode
            ORDER BY totalAmount DESC
            `
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load payment summary error:', error);
        return res.status(500).json({ message: 'Unable to load payment summary.' });
    }
});

app.post('/api/delivery-partners', requireAdmin, async (req, res) => {
    const { partnerId, partnerName, phoneNo } = req.body;

    if (!partnerId || !partnerName || !phoneNo) {
        return res.status(400).json({ message: 'Partner id, name, and phone are required.' });
    }

    try {
        await db.promise().query(
            'INSERT INTO delivery_partner (partner_id, partner_name, phone_no, availability_status) VALUES (?, ?, ?, ?)',
            [partnerId, partnerName, phoneNo, 'AVAILABLE']
        );

        return res.status(201).json({ inserted: true });
    } catch (error) {
        console.error('Create delivery partner error:', error);
        return res.status(500).json({ message: 'Unable to create delivery partner.' });
    }
});

app.post('/api/delivery/assign', requireAdmin, async (req, res) => {
    const { orderId, partnerId } = req.body;

    if (!orderId || !partnerId) {
        return res.status(400).json({ message: 'Order id and partner id are required.' });
    }

    const connection = await db.promise().getConnection();

    try {
        await connection.beginTransaction();

        const [deliveryRows] = await connection.query(
            'SELECT delivery_id FROM delivery_details WHERE order_id = ? LIMIT 1',
            [orderId]
        );

        if (deliveryRows.length === 0) {
            throw new Error('Delivery record not found for the order.');
        }

        const [partnerRows] = await connection.query(
            'SELECT partner_id, availability_status FROM delivery_partner WHERE partner_id = ? LIMIT 1',
            [partnerId]
        );

        if (partnerRows.length === 0) {
            throw new Error('Delivery partner not found.');
        }

        if (partnerRows[0].availability_status !== 'AVAILABLE') {
            throw new Error('Delivery partner is not available.');
        }

        await connection.query(
            'UPDATE delivery_details SET delivery_partner_id = ?, delivery_status = ? WHERE order_id = ?',
            [partnerId, 'ASSIGNED', orderId]
        );

        await connection.query(
            "UPDATE delivery_partner SET availability_status = 'ON_DELIVERY' WHERE partner_id = ?",
            [partnerId]
        );

        await connection.query(
            `
            UPDATE order_details
            SET order_status = CASE
                WHEN order_status = 'CONFIRMED' THEN 'ACCEPTED'
                ELSE order_status
            END
            WHERE order_id = ?
            `,
            [orderId]
        );

        await connection.commit();

        return res.json({ assigned: true, orderId: Number(orderId), partnerId: Number(partnerId) });
    } catch (error) {
        await connection.rollback();
        console.error('Assign delivery partner error:', error);
        return res.status(500).json({ message: error.message || 'Unable to assign delivery partner.' });
    } finally {
        connection.release();
    }
});

app.get('/api/delivery/orders', async (req, res) => {
    const partnerId = Number(req.query.partnerId);

    if (!partnerId) {
        return res.status(400).json({ message: 'Delivery partner id is required.' });
    }

    try {
        const [partnerRows] = await db.promise().query(
            'SELECT partner_id FROM delivery_partner WHERE partner_id = ? LIMIT 1',
            [partnerId]
        );

        if (partnerRows.length === 0) {
            return res.status(404).json({ message: 'Delivery partner not found.' });
        }

        const [rows] = await db.promise().query(
            `
            SELECT
                od.order_id AS orderId,
                od.order_timestamp AS orderTimestamp,
                od.order_status AS orderStatus,
                od.payment_amount AS totalAmount,
                c.customer_name AS customerName,
                c.customer_email AS customerEmail,
                COALESCE(dd.customer_phone, c.customer_phone) AS customerPhone,
                dd.delivery_status AS deliveryStatus,
                dd.delivery_address AS deliveryAddress,
                GROUP_CONCAT(CONCAT(mi.item_name, ' x', o.quantity) SEPARATOR ', ') AS items
            FROM delivery_details dd
            INNER JOIN order_details od ON od.order_id = dd.order_id
            INNER JOIN customer c ON c.customer_id = od.customer_id
            LEFT JOIN orders o ON o.order_id = od.order_id
            LEFT JOIN menu_item mi ON mi.item_code = o.item_code
            WHERE dd.delivery_partner_id = ?
              AND dd.delivery_status IN ('ASSIGNED', 'IN_TRANSIT')
              AND od.order_status <> 'CANCELLED'
            GROUP BY
                od.order_id,
                od.order_timestamp,
                od.order_status,
                od.payment_amount,
                c.customer_name,
                c.customer_email,
                dd.customer_phone,
                c.customer_phone,
                dd.delivery_status,
                dd.delivery_address
            ORDER BY od.order_id DESC
            `,
            [partnerId]
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load delivery orders error:', error);
        return res.status(500).json({ message: 'Unable to load assigned orders.' });
    }
});

app.get('/api/delivery/available-orders', async (req, res) => {
    const partnerId = Number(req.query.partnerId);

    if (!partnerId) {
        return res.status(400).json({ message: 'Delivery partner id is required.' });
    }

    try {
        const [partnerRows] = await db.promise().query(
            'SELECT partner_id FROM delivery_partner WHERE partner_id = ? LIMIT 1',
            [partnerId]
        );

        if (partnerRows.length === 0) {
            return res.status(404).json({ message: 'Delivery partner not found.' });
        }

        const [rows] = await db.promise().query(
            `
            SELECT
                od.order_id AS orderId,
                od.order_timestamp AS orderTimestamp,
                od.order_status AS orderStatus,
                od.payment_amount AS totalAmount,
                c.customer_id AS customerId,
                c.customer_name AS customerName,
                c.customer_email AS customerEmail,
                COALESCE(dd.customer_phone, c.customer_phone) AS customerPhone,
                dd.delivery_status AS deliveryStatus,
                dd.delivery_address AS deliveryAddress,
                GROUP_CONCAT(CONCAT(mi.item_name, ' x', o.quantity) SEPARATOR ', ') AS items
            FROM delivery_details dd
            INNER JOIN order_details od ON od.order_id = dd.order_id
            INNER JOIN customer c ON c.customer_id = od.customer_id
            LEFT JOIN orders o ON o.order_id = od.order_id
            LEFT JOIN menu_item mi ON mi.item_code = o.item_code
            WHERE od.order_status = 'ACCEPTED'
              AND dd.delivery_status = 'PENDING'
              AND dd.delivery_partner_id IS NULL
            GROUP BY
                od.order_id,
                od.order_timestamp,
                od.order_status,
                od.payment_amount,
                c.customer_id,
                c.customer_name,
                c.customer_email,
                dd.customer_phone,
                c.customer_phone,
                dd.delivery_status,
                dd.delivery_address
            ORDER BY od.order_id ASC
            `
        );

        return res.json(rows);
    } catch (error) {
        console.error('Load available delivery orders error:', error);
        return res.status(500).json({ message: 'Unable to load available orders.' });
    }
});

app.post('/api/delivery/orders/:orderId/pick', async (req, res) => {
    const { orderId } = req.params;
    const { partnerId } = req.body || {};

    if (!partnerId) {
        return res.status(400).json({ message: 'Delivery partner id is required.' });
    }

    const connection = await db.promise().getConnection();

    try {
        await connection.beginTransaction();

        const [partnerRows] = await connection.query(
            'SELECT partner_id, availability_status FROM delivery_partner WHERE partner_id = ? LIMIT 1',
            [partnerId]
        );

        if (partnerRows.length === 0) {
            throw new Error('Delivery partner not found.');
        }

        if (partnerRows[0].availability_status === 'OFFLINE') {
            throw new Error('Delivery partner is offline.');
        }

        const [deliveryRows] = await connection.query(
            `
            SELECT dd.delivery_id, dd.delivery_partner_id, dd.delivery_status, od.order_status
            FROM delivery_details dd
            INNER JOIN order_details od ON od.order_id = dd.order_id
            WHERE dd.order_id = ?
            LIMIT 1
            FOR UPDATE
            `,
            [orderId]
        );

        if (deliveryRows.length === 0) {
            throw new Error('Delivery record not found for this order.');
        }

        const delivery = deliveryRows[0];

        if (delivery.order_status !== 'ACCEPTED' || delivery.delivery_status !== 'PENDING' || delivery.delivery_partner_id) {
            throw new Error('This order is no longer available for pickup.');
        }

        await connection.query(
            'UPDATE delivery_details SET delivery_partner_id = ?, delivery_status = ? WHERE order_id = ?',
            [partnerId, 'ASSIGNED', orderId]
        );

        await connection.query(
            "UPDATE delivery_partner SET availability_status = 'ON_DELIVERY' WHERE partner_id = ?",
            [partnerId]
        );

        await connection.commit();

        return res.json({
            picked: true,
            orderId: Number(orderId),
            partnerId: Number(partnerId),
            deliveryStatus: 'ASSIGNED',
            orderStatus: 'ACCEPTED'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Pick delivery order error:', error);
        return res.status(500).json({ message: error.message || 'Unable to pick order.' });
    } finally {
        connection.release();
    }
});

app.put('/api/delivery/orders/:orderId/status', async (req, res) => {
    const { orderId } = req.params;
    const { partnerId, deliveryStatus } = req.body || {};
    const allowedStatuses = ['IN_TRANSIT', 'DELIVERED'];

    if (!partnerId || !allowedStatuses.includes(deliveryStatus)) {
        return res.status(400).json({ message: 'Partner id and valid delivery status are required.' });
    }

    const connection = await db.promise().getConnection();

    try {
        await connection.beginTransaction();

        const [deliveryRows] = await connection.query(
            `
            SELECT delivery_id, delivery_status
            FROM delivery_details
            WHERE order_id = ? AND delivery_partner_id = ?
            LIMIT 1
            `,
            [orderId, partnerId]
        );

        if (deliveryRows.length === 0) {
            throw new Error('Assigned delivery order not found.');
        }

        await connection.query(
            'UPDATE delivery_details SET delivery_status = ? WHERE order_id = ?',
            [deliveryStatus, orderId]
        );

        if (deliveryStatus === 'IN_TRANSIT') {
            await connection.query(
                "UPDATE order_details SET order_status = 'OUT_FOR_DELIVERY' WHERE order_id = ?",
                [orderId]
            );
        }

        if (deliveryStatus === 'DELIVERED') {
            await connection.query(
                "UPDATE order_details SET order_status = 'DELIVERED' WHERE order_id = ?",
                [orderId]
            );

            await connection.query(
                "UPDATE delivery_partner SET availability_status = 'AVAILABLE' WHERE partner_id = ?",
                [partnerId]
            );
        }

        await connection.commit();

        return res.json({
            updated: true,
            orderId: Number(orderId),
            deliveryStatus,
            orderStatus: deliveryStatus === 'DELIVERED' ? 'DELIVERED' : 'OUT_FOR_DELIVERY'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Delivery partner status update error:', error);
        return res.status(500).json({ message: error.message || 'Unable to update delivery order.' });
    } finally {
        connection.release();
    }
});

app.put('/api/delivery/orders/:orderId/reject', async (req, res) => {
    const { orderId } = req.params;
    const { partnerId } = req.body || {};

    if (!partnerId) {
        return res.status(400).json({ message: 'Delivery partner id is required.' });
    }

    const connection = await db.promise().getConnection();

    try {
        await connection.beginTransaction();

        const [deliveryRows] = await connection.query(
            `
            SELECT delivery_id, delivery_status
            FROM delivery_details
            WHERE order_id = ? AND delivery_partner_id = ?
            LIMIT 1
            FOR UPDATE
            `,
            [orderId, partnerId]
        );

        if (deliveryRows.length === 0) {
            throw new Error('Assigned delivery order not found.');
        }

        if (!['ASSIGNED', 'IN_TRANSIT'].includes(deliveryRows[0].delivery_status)) {
            throw new Error('Only assigned delivery orders can be rejected.');
        }

        await connection.query(
            `
            UPDATE delivery_details
            SET delivery_partner_id = NULL,
                delivery_status = 'PENDING'
            WHERE order_id = ?
            `,
            [orderId]
        );

        await connection.query(
            "UPDATE order_details SET order_status = 'ACCEPTED' WHERE order_id = ?",
            [orderId]
        );

        await connection.query(
            "UPDATE delivery_partner SET availability_status = 'AVAILABLE' WHERE partner_id = ?",
            [partnerId]
        );

        await connection.commit();

        return res.json({
            rejected: true,
            orderId: Number(orderId),
            partnerId: Number(partnerId),
            deliveryStatus: 'PENDING',
            orderStatus: 'ACCEPTED'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Delivery partner reject order error:', error);
        return res.status(500).json({ message: error.message || 'Unable to reject delivery order.' });
    } finally {
        connection.release();
    }
});

const HOST = process.env.HOST || '127.0.0.1';

try {
    await ensureOrderContactColumns();
    await ensureDatabaseIndexes();
} catch (error) {
    const detail = error.code ? `${error.code}: ${error.message}` : error.message;
    console.error(`Failed to prepare database compatibility updates (${detail})`);
}

const server = app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
});

server.on('error', (error) => {
    console.error('Server failed to start:', error);
});
