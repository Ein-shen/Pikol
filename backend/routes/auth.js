import express from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import pool from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// =====================================================
// COOKIE OPTIONS (explicit path: '/' so clearCookie always matches)
// =====================================================
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
};

// =====================================================
// GENERATE JWT
// =====================================================
const generateToken = (id) => {
    if (!process.env.JWT_SECRET) {
        throw new Error('JWT_SECRET is not configured in .env');
    }

    return jwt.sign(
        { id },
        process.env.JWT_SECRET,
        {
            expiresIn: '30d',
            algorithm: 'HS256',
        }
    );
};

// =====================================================
// SIGNUP
// POST /api/auth/signup
// =====================================================
router.post('/signup', async (req, res) => {
    try {
        const username = String(req.body?.username || '').trim();
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');

        if (!username || !email || !password) {
            return res.status(400).json({
                message: 'Please provide username, email, and password',
            });
        }

        if (username.length < 3 || username.length > 100) {
            return res.status(400).json({
                message: 'Username must be 3-100 characters',
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({
                message: 'Please provide a valid email address',
            });
        }

        if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
            return res.status(400).json({
                message: 'Password must be 8-72 characters',
            });
        }

        const userExists = await pool.query(
            'SELECT id FROM users WHERE email = $1',
            [email]
        );

        if (userExists.rows.length > 0) {
            return res.status(400).json({
                message: 'Email is already registered',
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const newUser = await pool.query(
            `INSERT INTO users (username, email, password_hash)
             VALUES ($1, $2, $3)
             RETURNING id, username, email, created_at`,
            [username, email, passwordHash]
        );

        const user = newUser.rows[0];
        const token = generateToken(user.id);

        res.cookie('token', token, cookieOptions);

        return res.status(201).json({
            message: 'Signup successful',
            user,
        });
    } catch (error) {
        console.error('SIGNUP ERROR:', error);

        if (error.code === '23505') {
            return res.status(400).json({
                message: 'Username or email already exists',
            });
        }

        if (error.code === '42P01') {
            return res.status(500).json({
                message: 'Database table "users" does not exist',
            });
        }

        if (error.code === '42703') {
            return res.status(500).json({
                message: 'Database column is missing',
                detail: error.message,
            });
        }

        return res.status(500).json({
            message: error.message || 'Server error',
            code: error.code || null,
        });
    }
});

// =====================================================
// LOGIN
// POST /api/auth/login
// =====================================================
router.post('/login', async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');

        if (!email || !password) {
            return res.status(400).json({
                message: 'Please provide email and password',
            });
        }

        const result = await pool.query(
            `SELECT id, username, email, password_hash
             FROM users
             WHERE email = $1`,
            [email]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'Invalid credentials',
            });
        }

        const user = result.rows[0];
        const isMatch = await bcrypt.compare(password, user.password_hash);

        if (!isMatch) {
            return res.status(401).json({
                message: 'Invalid credentials',
            });
        }

        const token = generateToken(user.id);
        res.cookie('token', token, cookieOptions);

        return res.status(200).json({
            message: 'Login successful',
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
            },
        });
    } catch (error) {
        console.error('LOGIN ERROR:', error);

        return res.status(500).json({
            message: error.message || 'Server error',
            code: error.code || null,
        });
    }
});

// =====================================================
// GET CURRENT USER
// GET /api/auth/me
// =====================================================
router.get('/me', requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            'SELECT id, username, email FROM users WHERE id = $1',
            [req.user.id]
        );

        if (rows.length === 0) {
            return res.status(401).json({
                message: 'Not authorized, user not found',
            });
        }

        return res.status(200).json({
            user: rows[0],
        });
    } catch (error) {
        console.error('ME ERROR:', error);
        return res.status(503).json({
            message: 'Database temporarily unavailable',
        });
    }
});

// =====================================================
// LOGOUT
// POST /api/auth/logout
// =====================================================
router.post('/logout', (req, res) => {
    res.clearCookie('token', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
    });

    return res.status(200).json({
        message: 'Logged out successfully',
    });
});

export default router;