import db from '../config/db.js';

// ডিফল্ট রেস্টুরেন্ট ID নাও
const DEFAULT_RESTAURANT_ID = Number(process.env.DEFAULT_RESTAURANT_ID || 1);

// শুধু positive সংখ্যা নিতে দাও, না হলে null দাও
const toPositiveInteger = (value) => {
    const normalized = Number(value);
    return Number.isSafeInteger(normalized) && normalized > 0 ? normalized : null;
};

// শূন্য বা তার বেশি সংখ্যা নাও, খালি থাকলে 100 দাও
const toNonNegativeInteger = (value, fallback = 100) => {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }

    const normalized = Number(value);
    return Number.isSafeInteger(normalized) && normalized >= 0 ? normalized : null;
};

// দাম সঠিক কিনা চেক করো, দুই দশমিক পর্যন্த রাখো
const toMoney = (value) => {
    const normalized = Number(value);
    return Number.isFinite(normalized) && normalized >= 0 ? Number(normalized.toFixed(2)) : null;
};

// text পরিষ্কার করো এবং নির্দিষ্ট দৈর্ঘ্যে কেটে দাও
const sanitizeText = (value, maxLength) => String(value || '').trim().slice(0, maxLength);

// URL টা http বা https দিয়ে শুরু কিনা চেক করো
const isHttpUrl = (value) => {
    if (!value) return true;

    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol);
    } catch {
        return false;
    }
};

// নতুন menu item যোগ করার handler
export const addMenuItem = async (req, res) => {

    // সব input নিয়ে পরিষ্কার করো
    const itemCode = toPositiveInteger(req.body?.itemCode);
    const itemName = sanitizeText(req.body?.itemName, 120);
    const price = toMoney(req.body?.price);
    const imageUrl = sanitizeText(req.body?.imageUrl, 500);
    const availableQuantity = toNonNegativeInteger(req.body?.availableQuantity);
    const categoryId = req.body?.categoryId ? toPositiveInteger(req.body.categoryId) : null;

    // জরুরি field মিসিং থাকলে error দাও
    if (!itemCode || !itemName || price === null) {
        return res.status(400).json({ message: 'A valid item code, item name, and price are required.' });
    }

    // quantity ভুল হলে error দাও
    if (availableQuantity === null) {
        return res.status(400).json({ message: 'Available quantity must be zero or greater.' });
    }

    // image URL ভুল হলে error দাও
    if (!isHttpUrl(imageUrl)) {
        return res.status(400).json({ message: 'Image URL must start with http or https.' });
    }

    try {
        // category দেওয়া থাকলে সেটা এই রেস্টুরেন্টের কিনা চেক করো
        if (categoryId) {
            const [categoryRows] = await db.promise().query(
                'SELECT restaurant_id FROM category WHERE category_id = ? AND restaurant_id = ? LIMIT 1',
                [categoryId, DEFAULT_RESTAURANT_ID]
            );

            // category না পেলে error দাও
            if (categoryRows.length === 0) {
                return res.status(400).json({ message: 'Selected category was not found for this restaurant.' });
            }
        }

        // database এ নতুন menu item সংরক্ষণ করো
        await db.promise().query(
            `INSERT INTO menu_item (item_code, item_name, price, image_url, available_quantity, restaurant_id, category_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [itemCode, itemName, price, imageUrl || null, availableQuantity, DEFAULT_RESTAURANT_ID, categoryId]
        );

        // সফলভাবে যোগ হলে success response দাও
        return res.status(201).json({
            success: true,
            message: 'Menu item added successfully!',
            insertedId: itemCode
        });
    } catch (error) {
        console.error('Error adding menu item:', error);

        // একই item code আগে থেকে থাকলে error দাও
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ message: 'This Item Code already exists. Use a unique code.' });
        }

        // অন্য কোনো সমস্যা হলে error দাও
        return res.status(500).json({ message: 'Internal server error while adding menu item.' });
    }
};