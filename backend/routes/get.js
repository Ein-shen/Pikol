import express from "express";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

// =====================================================
// LEADERBOARD
// GET /api/leaderboard
// =====================================================
router.get("/leaderboard", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query("SELECT * FROM leaderboard");
        res.json(rows);
    } catch (err) {
        console.error("LEADERBOARD ERROR:", err);
        res.status(500).json({ message: "Could not load the leaderboard." });
    }
});

// =====================================================
// GET ALL TOURNAMENTS (only for logged-in user)
// GET /api/tournaments
// =====================================================
router.get("/tournaments", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT id, name, type, created_at, COUNT(*) OVER() AS total_count
             FROM tournaments
             WHERE user_id = $1
             ORDER BY id DESC`,
            [req.user.id]
        );

        res.json({
            total: rows.length ? Number(rows[0].total_count) : 0,
            tournaments: rows,
        });
    } catch (err) {
        console.error("GET TOURNAMENTS ERROR:", err);
        res.status(500).json({ message: "Could not load tournaments." });
    }
});

// =====================================================
// GET the 5 most recent tournaments (for the sidebar)
// GET /api/tournaments/recent
// =====================================================
router.get("/tournaments/recent", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT id, name, type, created_at
             FROM tournaments
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 5`,
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error("GET RECENT TOURNAMENTS ERROR:", err);
        res.status(500).json({ message: "Could not load recent tournaments." });
    }
});

// =====================================================
// GET tournament by id (parallel queries, owned by user)
// =====================================================
router.get("/tournaments/:id", requireAuth, async (req, res) => {
    try {
        const t = await pool.query(
            "SELECT id, name FROM tournaments WHERE id = $1 AND user_id = $2",
            [req.params.id, req.user.id]
        );
        if (t.rows.length === 0) {
            return res.status(404).json({ message: "Tournament not found." });
        }

        const [teams, matches] = await Promise.all([
            pool.query(
                `SELECT p.id, p.id AS "pairId", p.name, p.player1, p.player2
                 FROM tournament_pairs tp
                 JOIN pairs p ON p.id = tp.pair_id
                 WHERE tp.tournament_id = $1
                 ORDER BY tp.position`,
                [req.params.id]
            ),
            pool.query(
                `SELECT round, match_number AS "matchNumber", score1, score2
                 FROM matches WHERE tournament_id = $1`,
                [req.params.id]
            ),
        ]);

        res.json({ ...t.rows[0], teams: teams.rows, matches: matches.rows });
    } catch (err) {
        console.error("GET TOURNAMENT ERROR:", err);
        res.status(500).json({ message: "Could not load the tournament." });
    }
});

// =====================================================
// GET HERO/profile (/me)
// =====================================================
router.get("/me", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT id, username, email, full_name AS fullname, COALESCE(photo_url, '') AS photo_url
             FROM users WHERE id = $1`,
            [req.user.id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ message: "User not found." });
        }

        res.json(rows[0]);
    } catch (err) {
        console.error("GET ME ERROR:", err);
        res.status(500).json({ message: "Could not load user." });
    }
});

// =====================================================
// GET USERS (Navbar.jsx api.get('/users'))
// =====================================================
router.get("/users", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT id, username, email, COALESCE(photo_url, '') AS "photoUrl"
             FROM users WHERE id = $1`,
            [req.user.id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ message: "User not found." });
        }

        res.json(rows[0]);
    } catch (err) {
        console.error("GET USERS ERROR:", err);
        try {
            const { rows } = await pool.query(
                "SELECT id, username, email FROM users WHERE id = $1",
                [req.user.id]
            );
            if (rows.length > 0) {
                return res.json({ ...rows[0], photoUrl: "" });
            }
        } catch {}
        res.status(500).json({ message: "Could not load user profile." });
    }
});

// =====================================================
// TOP2: list top2 tournaments
// GET /api/top2
// =====================================================
router.get("/top2", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT t.id, t.name, t.type, t.created_at,
                    COUNT(tp.pair_id)::int AS "teamCount"
             FROM tournaments t
             LEFT JOIN tournament_pairs tp ON tp.tournament_id = t.id
             WHERE t.type = 'top2' AND t.user_id = $1
             GROUP BY t.id
             ORDER BY t.id DESC`,
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error("LIST TOP2 ERROR:", err);
        res.status(500).json({ message: "Could not load tournaments." });
    }
});

// =====================================================
// TOP2: load one (parallel queries)
// GET /api/top2/:id
// =====================================================
router.get("/top2/:id", requireAuth, async (req, res) => {
    const { id } = req.params;
    try {
        const t = await pool.query(
            "SELECT id, name, type FROM tournaments WHERE id = $1 AND type = 'top2' AND user_id = $2",
            [id, req.user.id]
        );
        if (t.rows.length === 0) {
            return res.status(404).json({ message: "Tournament not found." });
        }

        const [teams, groupMatches, matches] = await Promise.all([
            pool.query(
                `SELECT p.id, p.id AS "pairId", p.name, p.player1, p.player2
                 FROM tournament_pairs tp
                 JOIN pairs p ON p.id = tp.pair_id
                 WHERE tp.tournament_id = $1
                 ORDER BY tp.position`,
                [id]
            ),
            pool.query(
                `SELECT group_name AS "group", pair1_id AS "pair1Id",
                        pair2_id AS "pair2Id", score1, score2
                 FROM group_matches WHERE tournament_id = $1`,
                [id]
            ),
            pool.query(
                `SELECT round, match_number AS "matchNumber",
                        pair1_id AS "pair1Id", pair2_id AS "pair2Id",
                        score1, score2
                 FROM matches WHERE tournament_id = $1`,
                [id]
            ),
        ]);

        res.json({
            ...t.rows[0],
            teams: teams.rows,
            groupMatches: groupMatches.rows,
            matches: matches.rows,
        });
    } catch (err) {
        console.error("LOAD TOP2 ERROR:", err);
        res.status(500).json({ message: "Could not load the tournament." });
    }
});

// =====================================================
// SINGLE: list single elimination tournaments
// GET /api/single
// =====================================================
router.get("/single", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT t.id, t.name, t.type, t.created_at,
                    COUNT(tp.pair_id)::int AS "teamCount"
             FROM tournaments t
             LEFT JOIN tournament_pairs tp ON tp.tournament_id = t.id
             WHERE t.type = 'single' AND t.user_id = $1
             GROUP BY t.id
             ORDER BY t.id DESC`,
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error("LIST SINGLE ERROR:", err);
        res.status(500).json({ message: "Could not load tournaments." });
    }
});

// =====================================================
// SINGLE: load one (parallel queries)
// GET /api/single/:id
// =====================================================
router.get("/single/:id", requireAuth, async (req, res) => {
    const { id } = req.params;
    try {
        const t = await pool.query(
            "SELECT id, name, type FROM tournaments WHERE id = $1 AND type = 'single' AND user_id = $2",
            [id, req.user.id]
        );
        if (t.rows.length === 0) {
            return res.status(404).json({ message: "Tournament not found." });
        }

        const [teams, matches] = await Promise.all([
            pool.query(
                `SELECT p.id, p.id AS "pairId", p.name, p.player1, p.player2
                 FROM tournament_pairs tp
                 JOIN pairs p ON p.id = tp.pair_id
                 WHERE tp.tournament_id = $1
                 ORDER BY tp.position`,
                [id]
            ),
            pool.query(
                `SELECT round, match_number AS "matchNumber", score1, score2
                 FROM matches WHERE tournament_id = $1`,
                [id]
            ),
        ]);

        res.json({ ...t.rows[0], teams: teams.rows, matches: matches.rows });
    } catch (err) {
        console.error("LOAD SINGLE ERROR:", err);
        res.status(500).json({ message: "Could not load the tournament." });
    }
});

// =====================================================
// TOP3: list top3 tournaments
// GET /api/top3
// =====================================================
router.get("/top3", requireAuth, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT id, name, type, created_at
             FROM tournaments
             WHERE type = 'top3' AND user_id = $1
             ORDER BY id DESC`,
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error("LIST TOP3 ERROR:", err);
        res.status(500).json({ message: "Could not load tournaments." });
    }
});

// =====================================================
// TOP3: load one (parallel queries)
// GET /api/top3/:id
// =====================================================
router.get("/top3/:id", requireAuth, async (req, res) => {
    const { id } = req.params;
    try {
        const t = await pool.query(
            "SELECT id, name, type FROM tournaments WHERE id = $1 AND type = 'top3' AND user_id = $2",
            [id, req.user.id]
        );
        if (t.rows.length === 0) {
            return res.status(404).json({ message: "Tournament not found." });
        }

        const [teams, groupMatches, matches] = await Promise.all([
            pool.query(
                `SELECT p.id, p.id AS "pairId", p.name, p.player1, p.player2
                 FROM tournament_pairs tp
                 JOIN pairs p ON p.id = tp.pair_id
                 WHERE tp.tournament_id = $1
                 ORDER BY tp.position`,
                [id]
            ),
            pool.query(
                `SELECT group_name AS "group", pair1_id AS "pair1Id",
                        pair2_id AS "pair2Id", score1, score2
                 FROM group_matches
                 WHERE tournament_id = $1`,
                [id]
            ),
            pool.query(
                `SELECT round, match_number AS "matchNumber",
                        pair1_id AS "pair1Id", pair2_id AS "pair2Id",
                        score1, score2
                 FROM matches WHERE tournament_id = $1`,
                [id]
            ),
        ]);

        res.json({
            ...t.rows[0],
            teams: teams.rows,
            groupMatches: groupMatches.rows,
            matches: matches.rows,
        });
    } catch (err) {
        console.error("LOAD TOP3 ERROR:", err);
        res.status(500).json({
            message: "Could not load the tournament.",
        });
    }
});

export default router;