// Import database connection
import db from '../config/db.js';

// Import bcrypt for hashing passwords and OTPs
import bcrypt from 'bcryptjs';

// Import crypto for generating random OTP
import crypto from 'crypto';

// Import net module for normal SMTP connection
import net from 'net';

// Import tls module for secure SMTP connection
import tls from 'tls';


// OTP validity duration in minutes
const OTP_EXPIRY_MINUTES = 5;

// Regular expression for email validation
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


// Check whether request content type is JSON
const isJsonRequest = (req) =>
    req.headers['content-type'] &&
    req.headers['content-type'].includes('application/json');


// Convert email to lowercase and remove spaces
const normalizeEmail = (value) =>
    String(value || '').trim().toLowerCase();


// Remove extra spaces and limit text length
const sanitizeText = (value, maxLength) =>
    String(value || '').trim().slice(0, maxLength);


// Generate random 6-digit OTP
const generateOtp = () =>
    String(crypto.randomInt(100000, 1000000));


// Send SMTP command and wait for server response
const smtpCommand = (socket, command) =>
    new Promise((resolve, reject) => {

        // Store received data
        let buffer = '';

        // Handle server response
        const onData = (chunk) => {

            // Add received chunk to buffer
            buffer += chunk.toString();

            // Split lines
            const lines = buffer.trimEnd().split(/\r?\n/);

            // Get last response line
            const lastLine = lines[lines.length - 1] || '';

            // Check whether SMTP response is complete
            if (/^\d{3}\s/.test(lastLine)) {

                // Stop listening for data
                socket.off('data', onData);

                // Extract response code
                const code = Number(lastLine.slice(0, 3));

                // Reject promise if code indicates error
                if (code >= 400) {
                    reject(new Error(lastLine));
                } else {

                    // Otherwise return response
                    resolve(buffer);
                }
            }
        };

        // Listen for data
        socket.on('data', onData);

        // Send command if provided
        if (command) {
            socket.write(`${command}\r\n`);
        }
    });


// Send OTP email to customer
const sendOtpEmail = async (email, otp) => {

    // Read SMTP configuration from environment variables
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    // Sender email
    const from = process.env.SMTP_FROM || user;

    // If SMTP configuration is missing, print OTP in console
    if (!host || !from) {

        console.log(`Registration OTP for ${email}: ${otp}`);
        return;
    }

    // Create connection
    const socket =
        port === 465
            ? tls.connect(port, host, { servername: host })
            : net.connect(port, host);

    try {

        // Receive initial SMTP greeting
        await smtpCommand(socket);

        // Identify client to server
        await smtpCommand(socket, `EHLO ${host}`);

        // Current active socket
        let activeSocket = socket;

        // Upgrade to TLS if using STARTTLS
        if (port !== 465) {

            // Request secure connection
            await smtpCommand(activeSocket, 'STARTTLS');

            // Wrap socket with TLS
            activeSocket = tls.connect({
                socket,
                servername: host
            });

            // Reintroduce client
            await smtpCommand(activeSocket, `EHLO ${host}`);
        }

        // Authenticate if username and password are provided
        if (user && pass) {

            // Start login process
            await smtpCommand(activeSocket, 'AUTH LOGIN');

            // Send username encoded in Base64
            await smtpCommand(
                activeSocket,
                Buffer.from(user).toString('base64')
            );

            // Send password encoded in Base64
            await smtpCommand(
                activeSocket,
                Buffer.from(pass).toString('base64')
            );
        }

        // Set sender address
        await smtpCommand(
            activeSocket,
            `MAIL FROM:<${from}>`
        );

        // Set recipient address
        await smtpCommand(
            activeSocket,
            `RCPT TO:<${email}>`
        );

        // Tell SMTP server that email content is coming
        await smtpCommand(activeSocket, 'DATA');

        // Wait for data response
        const dataResponse = smtpCommand(activeSocket);

        // Write email headers and body
        activeSocket.write(
            [
                `From: Foodie Delight <${from}>`,
                `To: ${email}`,
                'Subject: Your Foodie Delight OTP',
                'Content-Type: text/plain; charset=utf-8',
                '',
                `Your registration OTP is ${otp}. It will expire in ${OTP_EXPIRY_MINUTES} minutes.`,
                '.'
            ].join('\r\n') + '\r\n'
        );

        // Wait until email is accepted
        await dataResponse;

        // Close SMTP session
        await smtpCommand(
            activeSocket,
            'QUIT'
        ).catch(() => {});

    } finally {

        // Close socket connection
        socket.end();
    }
};
// Store registration information and OTP temporarily
const storeRegistrationOtp = async ({ name, address, email, password }) => {

    // Generate a new 6-digit OTP
    const otp = generateOtp();

    // Hash OTP before saving into database
    const otpHash = await bcrypt.hash(otp, 10);

    // Hash password before saving
    const passwordHash = await bcrypt.hash(password, 10);

    // Insert new record or update existing pending registration
    await db.promise().query(
        `
        INSERT INTO registration_otps
        (
            email,
            customer_name,
            customer_address,
            password_hash,
            otp_hash,
            expires_at
        )
        VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))

        ON DUPLICATE KEY UPDATE
            customer_name = VALUES(customer_name),
            customer_address = VALUES(customer_address),
            password_hash = VALUES(password_hash),
            otp_hash = VALUES(otp_hash),
            expires_at = VALUES(expires_at),
            created_at = CURRENT_TIMESTAMP
        `,
        [
            email,
            name,
            address,
            passwordHash,
            otpHash,
            OTP_EXPIRY_MINUTES
        ]
    );

    // Send OTP email to customer
    await sendOtpEmail(email, otp);
};


// Handle customer registration request
export const registerHandler = async (req, res) => {

    // Get request body
    const body = req.body || {};

    // Sanitize customer name
    const name = sanitizeText(
        body.name ?? body.customer_name,
        100
    );

    // Sanitize customer address
    const address = sanitizeText(
        body.address ?? body.customer_address,
        255
    );

    // Normalize email address
    const email = normalizeEmail(
        body.email ?? body.customer_email
    );

    // Get password as string
    const password = String(
        body.password ??
        body.customer_password ??
        ''
    );

    // Check whether all required fields are provided
    if (!name || !address || !password || !email) {

        // Return JSON response if request is JSON
        if (isJsonRequest(req)) {
            return res.status(400).json({
                message:
                    'Name, address, password, and email are required.'
            });
        }

        // Return normal text response
        return res
            .status(400)
            .send(
                'Name, address, password, and email are required.'
            );
    }

    // Validate input values
    if (
        name.length < 2 ||
        address.length < 5 ||
        !EMAIL_PATTERN.test(email) ||
        password.length < 8
    ) {

        // Validation error message
        const message =
            'Enter a valid name, address, email, and a password of at least 8 characters.';

        // Return JSON response
        if (isJsonRequest(req)) {
            return res.status(400).json({
                message
            });
        }

        // Return plain response
        return res.status(400).send(message);
    }

    try {

        // Check whether account already exists
        const [existingUsers] =
            await db.promise().query(
                `
                SELECT customer_id
                FROM customer
                WHERE customer_email = ?
                LIMIT 1
                `,
                [email]
            );

        // If email already exists
        if (existingUsers.length > 0) {

            // JSON response
            if (isJsonRequest(req)) {
                return res.status(409).json({
                    message:
                        'An account with that email already exists.'
                });
            }

            // Plain response
            return res
                .status(409)
                .send(
                    'An account with that email already exists.'
                );
        }

        // Save registration information and send OTP
        await storeRegistrationOtp({
            name,
            address,
            email,
            password
        });

        // JSON success response
        if (isJsonRequest(req)) {
            return res.json({
                success: true,

                // Redirect user to OTP verification page
                redirect:
                    `/verify-otp?email=${encodeURIComponent(email)}`,

                email
            });
        }

        // Redirect browser to OTP page
        return res.redirect(
            `/verify-otp?email=${encodeURIComponent(email)}`
        );

    } catch (error) {

        // Print error in server console
        console.error(
            'Register error:',
            error
        );

        // Extract error message
        const msg =
            error && error.message
                ? error.message
                : 'Unable to create account right now.';

        // JSON error response
        if (isJsonRequest(req)) {
            return res.status(500).json({
                message: msg
            });
        }

        // Plain error response
        return res.status(500).send(msg);
    }
};

// Handle OTP verification request
export const verifyOtpHandler = async (req, res) => {

    // Get email from request body and normalize it
    const email = normalizeEmail(req.body?.email);

    // Get OTP and remove extra spaces
    const otp = String(req.body?.otp || '').trim();

    // Check whether email and OTP are provided
    if (!email || !otp) {
        return res.status(400).json({
            message: 'Email and OTP are required.'
        });
    }

    // Validate email format and OTP format
    if (!EMAIL_PATTERN.test(email) || !/^\d{6}$/.test(otp)) {
        return res.status(400).json({
            message: 'A valid email and 6 digit OTP are required.'
        });
    }

    // Create database connection
    const connection = await db.promise().getConnection();

    try {

        // Start database transaction
        await connection.beginTransaction();

        // Fetch pending registration record and lock it
        const [pendingRows] = await connection.query(
            `
            SELECT *
            FROM registration_otps
            WHERE email = ?
            LIMIT 1
            FOR UPDATE
            `,
            [email]
        );

        // If no pending OTP exists
        if (pendingRows.length === 0) {
            throw new Error(
                'No pending OTP found. Please register again.'
            );
        }

        // Get pending registration data
        const pending = pendingRows[0];

        // Check whether OTP has expired
        if (new Date(pending.expires_at).getTime() < Date.now()) {

            // Remove expired record
            await connection.query(
                'DELETE FROM registration_otps WHERE email = ?',
                [email]
            );

            throw new Error(
                'OTP expired. Please register again or resend OTP.'
            );
        }

        // Compare entered OTP with hashed OTP
        const matches = await bcrypt.compare(
            String(otp),
            pending.otp_hash
        );

        // If OTP does not match
        if (!matches) {
            throw new Error(
                'Incorrect OTP. Please try again.'
            );
        }

        // Check if account already exists
        const [existingUsers] = await connection.query(
            `
            SELECT customer_id
            FROM customer
            WHERE customer_email = ?
            LIMIT 1
            `,
            [email]
        );

        // Prevent duplicate account creation
        if (existingUsers.length > 0) {
            throw new Error(
                'An account with that email already exists.'
            );
        }

        // Insert verified customer into customer table
        const [result] = await connection.query(
            `
            INSERT INTO customer
            (
                customer_name,
                customer_address,
                customer_password,
                customer_email,
                account_status,
                is_verified
            )
            VALUES
            (?, ?, ?, ?, 'ACTIVE', TRUE)
            `,
            [
                pending.customer_name,
                pending.customer_address,
                pending.password_hash,
                email
            ]
        );

        // Delete pending OTP record after successful registration
        await connection.query(
            'DELETE FROM registration_otps WHERE email = ?',
            [email]
        );

        // Commit transaction
        await connection.commit();

        // Return success response
        return res.json({
            success: true,

            // Redirect user to login page
            redirect: '/login',

            // Newly created customer id
            customerId: result.insertId
        });

    } catch (error) {

        // Roll back transaction if any error occurs
        await connection.rollback();

        // Print error in console
        console.error(
            'Verify OTP error:',
            error
        );

        // Return error message
        return res.status(400).json({
            message:
                error.message ||
                'Unable to verify OTP.'
        });

    } finally {

        // Release database connection
        connection.release();
    }
};


// Handle resend OTP request
export const resendOtpHandler = async (req, res) => {

    // Get and normalize email
    const email = normalizeEmail(req.body?.email);

    // Check whether email is provided
    if (!email) {
        return res.status(400).json({
            message: 'Email is required.'
        });
    }

    // Validate email format
    if (!EMAIL_PATTERN.test(email)) {
        return res.status(400).json({
            message: 'A valid email is required.'
        });
    }

    try {

        // Check whether pending registration exists
        const [pendingRows] = await db.promise().query(
            `
            SELECT
                customer_name,
                customer_address,
                password_hash
            FROM registration_otps
            WHERE email = ?
            LIMIT 1
            `,
            [email]
        );

        // If no pending registration found
        if (pendingRows.length === 0) {
            return res.status(404).json({
                message:
                    'No pending registration found for this email.'
            });
        }

        // Generate new OTP
        const otp = generateOtp();

        // Hash new OTP
        const otpHash = await bcrypt.hash(otp, 10);

        // Update OTP and expiration time
        await db.promise().query(
            `
            UPDATE registration_otps
            SET
                otp_hash = ?,
                expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
                created_at = CURRENT_TIMESTAMP
            WHERE email = ?
            `,
            [
                otpHash,
                OTP_EXPIRY_MINUTES,
                email
            ]
        );

        // Send new OTP email
        await sendOtpEmail(email, otp);

        // Return success response
        return res.json({
            success: true,
            message: 'OTP resent successfully.'
        });

    } catch (error) {

        // Print error in server console
        console.error(
            'Resend OTP error:',
            error
        );

        // Return error response
        return res.status(500).json({
            message:
                error.message ||
                'Unable to resend OTP.'
        });
    }
};