import db from '../config/db.js';
import bcrypt from 'bcryptjs';

// ─── এই পুরো function টা customer এর login সামলায় ───────────────────────────
export const loginHandler = async (req, res) => {

    // ─── email আর password নিয়ে পরিষ্কার করে ────────────────────────────────
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    // ─── email বা password খালি থাকলে error দাও ──────────────────────────────
    if (!email || !password) {
        if (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
            return res.status(400).json({ message: 'Email and password are required.' });
        }
        return res.status(400).send('Email and password are required.');
    }

    try {
        // ─── database এ গিয়ে email দিয়ে customer খোঁজো ──────────────────────
        const [rows] = await db.promise().query(
            'SELECT customer_id, customer_name, customer_email, customer_password, account_status, is_verified FROM customer WHERE customer_email = ? LIMIT 1',
            [email]
        );

        // ─── customer না পেলে error দাও ──────────────────────────────────────
        if (rows.length === 0) {
            if (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
                return res.status(401).json({ message: 'Invalid email or password.' });
            }
            return res.status(401).send('Invalid email or password.');
        }

        const user = rows[0];

        // ─── password মিলছে কিনা চেক করো ────────────────────────────────────
        const match = await bcrypt.compare(password, user.customer_password);

        if (!match) {
            if (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
                return res.status(401).json({ message: 'Invalid email or password.' });
            }
            return res.status(401).send('Invalid email or password.');
        }

        // ─── email verify করা না হলে ঢুকতে দিও না ───────────────────────────
        if (!user.is_verified) {
            if (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
                return res.status(403).json({ message: 'Please verify your email OTP before login.' });
            }
            return res.status(403).send('Please verify your email OTP before login.');
        }

        // ─── account বন্ধ বা সীমাবদ্ধ থাকলে আলাদা message দাও ──────────────
        if (['RESTRICTED', 'SUSPENDED', 'BLOCKED'].includes(String(user.account_status || '').toUpperCase())) {
            const accountStatus = String(user.account_status || '').toUpperCase();
            const restrictionMessage = accountStatus === 'BLOCKED'
                ? 'Your account is blocked. Further order activities are restricted.'
                : accountStatus === 'SUSPENDED'
                    ? 'Your account has been suspended due to multiple cancellations'
                    : 'Your account is restricted. Please contact admin.';

            if (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
                return res.status(403).json({ message: restrictionMessage });
            }
            return res.status(403).send(restrictionMessage);
        }

        // ─── সব ঠিক থাকলে login সফল, menu তে পাঠাও ─────────────────────────
        if (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
            return res.json({
                success: true,
                redirect: '/menu',
                customerId: user.customer_id,
                customerName: user.customer_name,
                customerEmail: user.customer_email
            });
        }

        return res.redirect('/menu');

    } catch (error) {
        // ─── কোনো অপ্রত্যাশিত সমস্যা হলে error দাও ─────────────────────────
        console.error('Login error:', error);
        if (req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
            return res.status(500).json({ message: 'Unable to process login right now.' });
        }
        return res.status(500).send('Unable to process login right now.');
    }
};