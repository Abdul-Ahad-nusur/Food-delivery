import db from '../config/db.js';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

// cookie এর জন্য secret key নাও, না থাকলে random বানাও
const ADMIN_COOKIE_SECRET = process.env.ADMIN_COOKIE_SECRET || crypto.randomBytes(32).toString('hex');
// ভুল login এর হিসাব রাখার জায়গা
const failedLoginAttempts = new Map();
// সর্বোচ্চ ৫ বার ভুল দেওয়া যাবে
const MAX_LOGIN_ATTEMPTS = 5;
// ৫ বার ভুল হলে ১৫ মিনিট block থাকবে
const LOCK_WINDOW_MS = 15 * 60 * 1000;

// admin ID দিয়ে একটা secret চিহ্নযুক্ত cookie value বানাও
const createAdminCookieValue = (adminId) => {
    const hash = crypto.createHmac('sha256', ADMIN_COOKIE_SECRET).update(String(adminId)).digest('hex');
    return `${adminId}:${hash}`;
};

// cookie value টা আসল কিনা যাচাই করো
const verifyAdminCookieValue = (cookieValue) => {
    if (!cookieValue || typeof cookieValue !== 'string') return false;

    const parts = cookieValue.split(':');
    if (parts.length !== 2) return false;

    const [adminId, hash] = parts;
    const expectedHash = crypto.createHmac('sha256', ADMIN_COOKIE_SECRET).update(String(adminId)).digest('hex');

    const expectedBuffer = Buffer.from(expectedHash, 'hex');
    const actualBuffer = Buffer.from(hash, 'hex');

    // দুটো hash এর length আলাদা হলে false দাও
    if (expectedBuffer.length !== actualBuffer.length) {
        return false;
    }

    // hash মিললে admin ID দাও, না মিললে false দাও
    return crypto.timingSafeEqual(expectedBuffer, actualBuffer) ? Number(adminId) : false;
};

// request এর header থেকে সব cookie পার্স করো
const parseCookies = (req) => {
    const header = req.headers.cookie || '';

    return header
        .split(';')
        .map((value) => value.trim())
        .filter(Boolean)
        .reduce((accumulator, pair) => {
            const separatorIndex = pair.indexOf('=');

            // = চিহ্ন না থাকলে skip করো
            if (separatorIndex === -1) {
                return accumulator;
            }

            const name = pair.slice(0, separatorIndex).trim();
            const value = decodeURIComponent(pair.slice(separatorIndex + 1));
            accumulator[name] = value;
            return accumulator;
        }, {});
};

// admin route এর দরজা পাহারা দেয়, cookie না থাকলে ঢুকতে দেয় না
export const requireAdmin = (req, res, next) => {
    try {
        const cookies = parseCookies(req);
        const adminId = verifyAdminCookieValue(cookies.admin_auth);

        // cookie valid না হলে error দাও
        if (!adminId) {
            return res.status(401).json({ message: 'Admin authentication required.' });
        }

        // admin ID টা request এ রেখে দাও পরে ব্যবহারের জন্য
        req.adminId = adminId;
        return next();
    } catch (error) {
        return res.status(401).json({ message: 'Admin authentication required.' });
    }
};

// admin login সামলায়
export const loginAdminHandler = async (req, res) => {
    const { adminId, adminPassword } = req.body || {};
    const normalizedAdminId = Number(adminId);
    const attemptKey = String(normalizedAdminId || req.ip || 'unknown');
    const attempts = failedLoginAttempts.get(attemptKey);
    const now = Date.now();

    // admin ID বা password খালি থাকলে error দাও
    if (!normalizedAdminId || !adminPassword) {
        return res.status(400).json({ message: 'Admin ID and password are required.' });
    }

    // ৫ বার ভুল দিলে ১৫ মিনিট block করো
    if (attempts && attempts.count >= MAX_LOGIN_ATTEMPTS && attempts.lockedUntil > now) {
        return res.status(429).json({ message: 'Too many failed attempts. Please try again later.' });
    }

    try {
        // database এ admin খোঁজো
        const [rows] = await db.promise().query(
            'SELECT admin_id, admin_name, admin_password FROM admin WHERE admin_id = ? LIMIT 1',
            [normalizedAdminId]
        );

        // admin না পেলে ভুল attempt গণনা করো
        if (rows.length === 0) {
            recordFailedLogin(attemptKey);
            return res.status(401).json({ message: 'Invalid admin ID or password.' });
        }

        const admin = rows[0];
        // password মিলছে কিনা চেক করো
        const match = await bcrypt.compare(String(adminPassword), String(admin.admin_password));

        // password না মিললে ভুল attempt গণনা করো
        if (!match) {
            recordFailedLogin(attemptKey);
            return res.status(401).json({ message: 'Invalid admin ID or password.' });
        }

        // login সফল হলে ভুল attempt এর হিসাব মুছে দাও
        failedLoginAttempts.delete(attemptKey);
        // cookie বানাও এবং browser এ সেট করো ৮ ঘণ্টার জন্য
        const cookieValue = createAdminCookieValue(admin.admin_id);
        res.cookie('admin_auth', cookieValue, {
            httpOnly: true,
            sameSite: 'lax',
            secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
            path: '/',
            maxAge: 1000 * 60 * 60 * 8
        });

        // সফলভাবে login হলে admin এর তথ্য দাও
        return res.json({
            success: true,
            adminId: Number(admin.admin_id),
            adminName: admin.admin_name
        });
    } catch (error) {
        console.error('Admin login error:', error);
        return res.status(500).json({ message: 'Unable to process admin login.' });
    }
};

// admin logout সামলায়
export const logoutAdminHandler = async (req, res) => {
    try {
        // cookie মুছে দাও
        res.cookie('admin_auth', '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
        return res.json({ success: true });
    } catch (error) {
        console.error('Admin logout error:', error);
        return res.status(500).json({ message: 'Unable to logout admin.' });
    }
};

// ভুল login এর হিসাব রাখো
const recordFailedLogin = (attemptKey) => {
    const now = Date.now();
    const current = failedLoginAttempts.get(attemptKey);

    // প্রথমবার ভুল বা আগের block শেষ হয়ে গেলে নতুন করে গণনা শুরু করো
    if (!current || current.lockedUntil <= now) {
        failedLoginAttempts.set(attemptKey, {
            count: 1,
            lockedUntil: now + LOCK_WINDOW_MS
        });
        return;
    }

    // আগের গণনার সাথে ১ যোগ করো
    failedLoginAttempts.set(attemptKey, {
        count: current.count + 1,
        lockedUntil: current.lockedUntil
    });
};

// এখন কোন admin logged in আছে সেটা চেক করো
export const adminSessionHandler = async (req, res) => {
    try {
        // database থেকে admin এর তথ্য নিয়ে আসো
        const [rows] = await db.promise().query(
            'SELECT admin_id AS adminId, admin_name AS adminName FROM admin WHERE admin_id = ? LIMIT 1',
            [req.adminId]
        );

        // admin না পেলে error দাও
        if (rows.length === 0) {
            return res.status(401).json({ message: 'Admin session not found.' });
        }

        // admin এর তথ্য দাও
        return res.json({
            authenticated: true,
            adminId: Number(rows[0].adminId),
            adminName: rows[0].adminName
        });
    } catch (error) {
        console.error('Admin session check error:', error);
        return res.status(500).json({ message: 'Unable to verify admin session.' });
    }
};