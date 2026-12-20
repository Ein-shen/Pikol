import express from "express";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import multer from "multer";
import path from "path";
import fs from "fs";

const router = express.Router();

// =====================================================
// MULTER SETUP (local profile photos)
// =====================================================
const uploadDir = path.join(process.cwd(), "uploads", "profile");
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `user-${req.user.id}-${Date.now()}${ext}`);
    },
});

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
    fileFilter: (req, file, cb) => {
        if (!file.mimetype.startsWith("image/")) {
            return cb(new Error("Only image files are allowed."));
        }
        cb(null, true);
    },
});

// =====================================================
// POST /api/me/photo : upload profile photo
// =====================================================
router.post("/me/photo", requireAuth, (req, res) => {
    upload.single("photo")(req, res, async (err) => {
        if (err) {
            const message =
                err.code === "LIMIT_FILE_SIZE"
                    ? "Image must be smaller than 5 MB."
                    : err.message || "Upload failed.";
            return res.status(400).json({ message });
        }

        if (!req.file) {
            return res.status(400).json({ message: "No photo uploaded." });
        }

        const photoUrl = `${req.protocol}://${req.get("host")}/uploads/profile/${req.file.filename}`;

        try {
            const old = await pool.query(
                "SELECT photo_url FROM users WHERE id = $1",
                [req.user.id]
            );
            const oldUrl = old.rows[0]?.photo_url;
            if (oldUrl && oldUrl.includes("/uploads/profile/")) {
                fs.unlink(path.join(uploadDir, path.basename(oldUrl)), () => {});
            }

            const result = await pool.query(
                `UPDATE users SET photo_url = $1 WHERE id = $2
                 RETURNING id, username, email, full_name AS fullname,
                           COALESCE(photo_url, '') AS photo_url`,
                [photoUrl, req.user.id]
            );

            res.json({ user: result.rows[0] });
        } catch (dbErr) {
            console.error("UPLOAD PHOTO ERROR:", dbErr);
            res.status(500).json({ message: "Could not save profile photo." });
        }
    });
});

// =====================================================
// CREATE TOURNAMENT + SAVE PAIRS (owned by req.user.id)
// POST /api/tournaments
// =====================================================
router.post("/tournaments", requireAuth, async (req, res) => {
    const { name, type, teams } = req.body;

    if (!name || !type || !Array.isArray(teams) || teams.length === 0) {
        return res.status(400).json({ message: "Missing tournament data." });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const t = await client.query(
            `INSERT INTO tournaments (name, type, user_id)
             VALUES ($1, $2, $3)
             RETURNING id`,
            [name, type, req.user.id]
        );
        const tournamentId = t.rows[0].id;

        const p1Low = teams.map((tm) => String(tm.player1 || "").trim().toLowerCase());
        const p2Low = teams.map((tm) => String(tm.player2 || "").trim().toLowerCase());

        const existingRes = await client.query(
            `SELECT id,
                    LEAST(lower(player1), lower(player2)) AS k1,
                    GREATEST(lower(player1), lower(player2)) AS k2
             FROM pairs
             WHERE (LEAST(lower(player1), lower(player2)), GREATEST(lower(player1), lower(player2)))
                IN (
                    SELECT LEAST(a, b), GREATEST(a, b)
                    FROM unnest($1::text[], $2::text[]) AS u(a, b)
                )`,
            [p1Low, p2Low]
        );

        const pairMap = new Map();
        for (const row of existingRes.rows) {
            pairMap.set(`${row.k1}|${row.k2}`, row.id);
        }

        const missing = [];
        const seenMissing = new Set();
        for (const team of teams) {
            const a = String(team.player1 || "").trim().toLowerCase();
            const b = String(team.player2 || "").trim().toLowerCase();
            const key = a < b ? `${a}|${b}` : `${b}|${a}`;
            if (!pairMap.has(key) && !seenMissing.has(key)) {
                seenMissing.add(key);
                missing.push({ key, name: team.name, player1: team.player1, player2: team.player2 });
            }
        }

        if (missing.length > 0) {
            const insRes = await client.query(
                `INSERT INTO pairs (name, player1, player2)
                 SELECT * FROM unnest($1::text[], $2::text[], $3::text[])
                 RETURNING id,
                           LEAST(lower(player1), lower(player2)) AS k1,
                           GREATEST(lower(player1), lower(player2)) AS k2`,
                [
                    missing.map((m) => m.name),
                    missing.map((m) => m.player1),
                    missing.map((m) => m.player2),
                ]
            );
            for (const row of insRes.rows) {
                pairMap.set(`${row.k1}|${row.k2}`, row.id);
            }
        }

        const pairs = {};
        const pairIds = [];
        const positions = [];

        teams.forEach((team, index) => {
            const a = String(team.player1 || "").trim().toLowerCase();
            const b = String(team.player2 || "").trim().toLowerCase();
            const key = a < b ? `${a}|${b}` : `${b}|${a}`;
            const pairId = pairMap.get(key);
            pairs[team.id] = pairId;
            pairIds.push(pairId);
            positions.push(index);
        });

        await client.query(
            `INSERT INTO tournament_pairs (tournament_id, pair_id, position)
             SELECT $1, pair_id, pos
             FROM unnest($2::int[], $3::int[]) AS u(pair_id, pos)`,
            [tournamentId, pairIds, positions]
        );

        await client.query("COMMIT");
        res.status(201).json({ tournamentId, pairs });
    } catch (err) {
        await client.query("ROLLBACK");
        console.error("CREATE TOURNAMENT ERROR:", err);
        res.status(500).json({ message: "Could not save the tournament." });
    } finally {
        client.release();
    }
});

export default router;