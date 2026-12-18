import express from "express";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

// =====================================================
// HELPER: delete every match this one feeds into
// =====================================================
export async function clearDownstream(client, tournamentId, round, matchNumber) {
    let n = matchNumber;

    for (let r = round + 1; r <= 10; r++) {
        n = Math.ceil(n / 2);

        await client.query(
            `DELETE FROM matches
             WHERE tournament_id = $1
             AND round = $2
             AND match_number = $3`,
            [tournamentId, r, n]
        );
    }
}

// =====================================================
// HELPER: tournament ownership & type checks
// =====================================================
export async function isOwnedTournament(id, userId, type = null) {
    const query = type
        ? "SELECT 1 FROM tournaments WHERE id = $1 AND user_id = $2 AND type = $3"
        : "SELECT 1 FROM tournaments WHERE id = $1 AND user_id = $2";
    const params = type ? [id, userId, type] : [id, userId];
    const { rows } = await pool.query(query, params);
    return rows.length > 0;
}

export async function isQuadro(id) {
    const { rows } = await pool.query(
        "SELECT 1 FROM tournaments WHERE id = $1 AND type = 'quadro'",
        [id]
    );
    return rows.length > 0;
}

export async function isTop2(id) {
    const { rows } = await pool.query(
        "SELECT 1 FROM tournaments WHERE id = $1 AND type = 'top2'",
        [id]
    );
    return rows.length > 0;
}

export async function isTop3(id) {
    const { rows } = await pool.query(
        "SELECT 1 FROM tournaments WHERE id = $1 AND type = 'top3'",
        [id]
    );
    return rows.length > 0;
}

export async function isSingle(id) {
    const { rows } = await pool.query(
        "SELECT 1 FROM tournaments WHERE id = $1 AND type = 'single'",
        [id]
    );
    return rows.length > 0;
}

// =====================================================
// SAVE A FINISHED MATCH
// PUT /api/tournaments/:id/matches
// =====================================================
router.put("/tournaments/:id/matches", requireAuth, async (req, res) => {
    const { id } = req.params;
    const {
        round,
        matchNumber,
        pair1Id,
        pair2Id,
        score1,
        score2,
        winnerPairId
    } = req.body;

    if (!(await isOwnedTournament(id, req.user.id))) {
        return res.status(404).json({ message: "Tournament not found." });
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const old = await client.query(
            `SELECT winner_pair_id FROM matches
             WHERE tournament_id = $1
             AND round = $2
             AND match_number = $3`,
            [id, round, matchNumber]
        );

        await client.query(
            `INSERT INTO matches
                (tournament_id, round, match_number, pair1_id, pair2_id,
                 score1, score2, winner_pair_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (tournament_id, round, match_number)
             DO UPDATE SET
                pair1_id = EXCLUDED.pair1_id,
                pair2_id = EXCLUDED.pair2_id,
                score1 = EXCLUDED.score1,
                score2 = EXCLUDED.score2,
                winner_pair_id = EXCLUDED.winner_pair_id`,
            [id, round, matchNumber, pair1Id, pair2Id, score1, score2, winnerPairId]
        );

        if (old.rows[0]?.winner_pair_id !== winnerPairId) {
            await clearDownstream(client, id, round, matchNumber);
        }

        await client.query("COMMIT");
        return res.json({ ok: true });

    } catch (err) {
        await client.query("ROLLBACK");
        console.error("SAVE MATCH ERROR:", err);
        return res.status(500).json({ message: "Could not save the match." });

    } finally {
        client.release();
    }
});

// =====================================================
// SCORE VALIDATION
// =====================================================
const MAX_SCORE = 11;
const validScore = (n) =>
    Number.isInteger(n) && n >= 0 && n <= MAX_SCORE;

// =====================================================
// TOP2: save group-stage score
// PUT /api/top2/:id/group-matches
// =====================================================
router.put("/top2/:id/group-matches", requireAuth, async (req, res) => {
    const { group, pair1Id, pair2Id, score1, score2, winnerPairId } = req.body;

    if (!validScore(score1) || !validScore(score2) || score1 === score2) {
        return res.status(400).json({
            message: "Scores must be 0 to 11 and cannot tie."
        });
    }

    try {
        if (!(await isOwnedTournament(req.params.id, req.user.id, "top2"))) {
            return res.status(404).json({ message: "Top2 tournament not found." });
        }

        await pool.query(
            `INSERT INTO group_matches
                (tournament_id, group_name, pair1_id, pair2_id,
                 score1, score2, winner_pair_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (
                 tournament_id,
                 group_name,
                 LEAST(pair1_id, pair2_id),
                 GREATEST(pair1_id, pair2_id)
             )
             DO UPDATE SET
                pair1_id = EXCLUDED.pair1_id,
                pair2_id = EXCLUDED.pair2_id,
                score1 = EXCLUDED.score1,
                score2 = EXCLUDED.score2,
                winner_pair_id = EXCLUDED.winner_pair_id`,
            [req.params.id, group, pair1Id, pair2Id, score1, score2, winnerPairId]
        );

        return res.json({ ok: true });

    } catch (err) {
        console.error("SAVE GROUP MATCH ERROR:", err);
        return res.status(500).json({
            message: "Could not save the group match."
        });
    }
});

// =====================================================
// EDIT TEAMS OF A TOP2 TOURNAMENT
// PUT /api/top2/:id/teams
// =====================================================
router.put("/top2/:id/teams", requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const name = String(req.body.name || "").trim();
    const incoming = Array.isArray(req.body.teams) ? req.body.teams : [];

    const teams = incoming.map((t) => ({
        pairId: t.pairId == null ? null : Number(t.pairId),
        player1: String(t.player1 || "").trim(),
        player2: String(t.player2 || "").trim(),
    }));

    if (!Number.isInteger(id)) {
        return res.status(400).json({ message: "Invalid tournament id." });
    }
    if (!name) {
        return res.status(400).json({ message: "Name is required." });
    }
    if (teams.length < 2 || teams.some((t) => !t.player1 || !t.player2)) {
        return res.status(400).json({ message: "Every team needs two players." });
    }
    if (teams.some((t) => t.pairId !== null && !Number.isInteger(t.pairId))) {
        return res.status(400).json({ message: "Invalid team id." });
    }

    const players = teams.flatMap((t) => [t.player1.toLowerCase(), t.player2.toLowerCase()]);
    if (new Set(players).size !== players.length) {
        return res.status(400).json({ message: "Each player must belong to only one team." });
    }

    const client = await pool.connect();

    try {
        const check = await client.query(
            "SELECT 1 FROM tournaments WHERE id = $1 AND type = 'top2' AND user_id = $2",
            [id, req.user.id]
        );
        if (check.rows.length === 0) {
            return res.status(404).json({ message: "Top2 tournament not found." });
        }

        await client.query("BEGIN");

        const current = await client.query(
            `SELECT pair_id, "position" FROM tournament_pairs
             WHERE tournament_id = $1 ORDER BY "position"`,
            [id]
        );
        const currentIds = current.rows.map((r) => r.pair_id);
        const firstPosition = current.rows.length ? Number(current.rows[0].position) : 1;
        const keptIds = teams.filter((t) => t.pairId !== null).map((t) => t.pairId);

        if (keptIds.some((pid) => !currentIds.includes(pid))) {
            await client.query("ROLLBACK");
            return res.status(400).json({ message: "Unknown team in the list." });
        }

        const removedIds = currentIds.filter((pid) => !keptIds.includes(pid));
        const structureChanged = removedIds.length > 0 || teams.some((t) => t.pairId === null);

        for (const t of teams) {
            if (t.pairId === null) continue;
            await client.query(
                "UPDATE pairs SET player1 = $1, player2 = $2 WHERE id = $3",
                [t.player1, t.player2, t.pairId]
            );
        }

        if (structureChanged) {
            await client.query("DELETE FROM matches WHERE tournament_id = $1", [id]);
            await client.query("DELETE FROM group_matches WHERE tournament_id = $1", [id]);
            await client.query("DELETE FROM tournament_pairs WHERE tournament_id = $1", [id]);

            for (let i = 0; i < teams.length; i++) {
                let pairId = teams[i].pairId;

                if (pairId === null) {
                    const ins = await client.query(
                        `INSERT INTO pairs (name, player1, player2)
                         VALUES ($1, $2, $3) RETURNING id`,
                        [`Team ${i + 1}`, teams[i].player1, teams[i].player2]
                    );
                    pairId = ins.rows[0].id;
                }

                await client.query(
                    `INSERT INTO tournament_pairs (tournament_id, pair_id, "position")
                     VALUES ($1, $2, $3)`,
                    [id, pairId, firstPosition + i]
                );
            }

            if (removedIds.length) {
                await client.query(
                    `DELETE FROM pairs
                     WHERE id = ANY($1::int[])
                       AND NOT EXISTS (
                           SELECT 1 FROM tournament_pairs tp WHERE tp.pair_id = pairs.id
                       )`,
                    [removedIds]
                );
            }
        }

        await client.query("UPDATE tournaments SET name = $1 WHERE id = $2 AND user_id = $3", [
            name,
            id,
            req.user.id,
        ]);

        await client.query("COMMIT");
        return res.json({ ok: true, reset: structureChanged });

    } catch (err) {
        try { await client.query("ROLLBACK"); } catch {}
        console.error("EDIT TOP2 ROSTER ERROR:", err.message);
        return res.status(500).json({ message: "Could not update the tournament." });

    } finally {
        client.release();
    }
});

// =====================================================
// TOP2: save playoff score
// PUT /api/top2/:id/matches
// =====================================================
router.put("/top2/:id/matches", requireAuth, async (req, res) => {
    const {
        round,
        matchNumber,
        pair1Id,
        pair2Id,
        score1,
        score2,
        winnerPairId
    } = req.body;

    if (!validScore(score1) || !validScore(score2) || score1 === score2) {
        return res.status(400).json({
            message: "Scores must be 0 to 11 and cannot tie."
        });
    }

    try {
        if (!(await isOwnedTournament(req.params.id, req.user.id, "top2"))) {
            return res.status(404).json({ message: "Top2 tournament not found." });
        }

        await pool.query(
            `INSERT INTO matches
                (tournament_id, round, match_number, pair1_id, pair2_id,
                 score1, score2, winner_pair_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (tournament_id, round, match_number)
             DO UPDATE SET
                pair1_id = EXCLUDED.pair1_id,
                pair2_id = EXCLUDED.pair2_id,
                score1 = EXCLUDED.score1,
                score2 = EXCLUDED.score2,
                winner_pair_id = EXCLUDED.winner_pair_id`,
            [req.params.id, round, matchNumber, pair1Id, pair2Id, score1, score2, winnerPairId]
        );

        return res.json({ ok: true });

    } catch (err) {
        console.error("SAVE TOP2 MATCH ERROR:", err);
        return res.status(500).json({ message: "Could not save the match." });
    }
});

// =====================================================
// TOP2: rename
// PUT /api/top2/:id
// =====================================================
router.put("/top2/:id", requireAuth, async (req, res) => {
    const name = String(req.body.name || "").trim();

    if (!name) {
        return res.status(400).json({ message: "Name is required." });
    }

    try {
        const { rowCount } = await pool.query(
            "UPDATE tournaments SET name = $1 WHERE id = $2 AND type = 'top2' AND user_id = $3",
            [name, req.params.id, req.user.id]
        );

        if (rowCount === 0) {
            return res.status(404).json({ message: "Top2 tournament not found." });
        }

        return res.json({ ok: true });

    } catch (err) {
        console.error("RENAME TOP2 ERROR:", err);
        return res.status(500).json({
            message: "Could not rename the tournament."
        });
    }
});

// =====================================================
// SINGLE: rename
// PUT /api/single/:id
// =====================================================
router.put("/single/:id", requireAuth, async (req, res) => {
    const name = String(req.body.name || "").trim();

    if (!name) {
        return res.status(400).json({ message: "Name is required." });
    }

    try {
        const { rowCount } = await pool.query(
            "UPDATE tournaments SET name = $1 WHERE id = $2 AND type = 'single' AND user_id = $3",
            [name, req.params.id, req.user.id]
        );

        if (rowCount === 0) {
            return res.status(404).json({
                message: "Single tournament can't be found."
            });
        }

        return res.json({ ok: true });

    } catch (err) {
        console.error("RENAME SINGLE ERROR:", err);
        return res.status(500).json({
            message: "Couldn't rename the tournament."
        });
    }
});

// =====================================================
// TOP3: save group-stage score
// PUT /api/top3/:id/group-matches
// =====================================================
router.put("/top3/:id/group-matches", requireAuth, async (req, res) => {
    const { group, pair1Id, pair2Id, score1, score2, winnerPairId } = req.body;

    if (!validScore(score1) || !validScore(score2) || score1 === score2) {
        return res.status(400).json({
            message: "Scores must be 0 to 11 and cannot tie."
        });
    }

    try {
        if (!(await isOwnedTournament(req.params.id, req.user.id, "top3"))) {
            return res.status(404).json({ message: "Top3 tournament not found." });
        }

        await pool.query(
            `INSERT INTO group_matches
                (tournament_id, group_name, pair1_id, pair2_id,
                 score1, score2, winner_pair_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (
                 tournament_id,
                 group_name,
                 LEAST(pair1_id, pair2_id),
                 GREATEST(pair1_id, pair2_id)
             )
             DO UPDATE SET
                pair1_id = EXCLUDED.pair1_id,
                pair2_id = EXCLUDED.pair2_id,
                score1 = EXCLUDED.score1,
                score2 = EXCLUDED.score2,
                winner_pair_id = EXCLUDED.winner_pair_id`,
            [req.params.id, group, pair1Id, pair2Id, score1, score2, winnerPairId]
        );

        return res.json({ ok: true });

    } catch (err) {
        console.error("SAVE TOP3 GROUP MATCH ERROR:", err);
        return res.status(500).json({
            message: "Could not save the group match."
        });
    }
});

// =====================================================
// TOP3: save playoff score
// PUT /api/top3/:id/matches
// =====================================================
router.put("/top3/:id/matches", requireAuth, async (req, res) => {
    const {
        round,
        matchNumber,
        pair1Id,
        pair2Id,
        score1,
        score2,
        winnerPairId
    } = req.body;

    if (!validScore(score1) || !validScore(score2) || score1 === score2) {
        return res.status(400).json({
            message: "Scores must be 0 to 11 and cannot tie."
        });
    }

    try {
        if (!(await isOwnedTournament(req.params.id, req.user.id, "top3"))) {
            return res.status(404).json({ message: "Top3 tournament not found." });
        }

        await pool.query(
            `INSERT INTO matches
                (tournament_id, round, match_number, pair1_id, pair2_id,
                 score1, score2, winner_pair_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (tournament_id, round, match_number)
             DO UPDATE SET
                pair1_id = EXCLUDED.pair1_id,
                pair2_id = EXCLUDED.pair2_id,
                score1 = EXCLUDED.score1,
                score2 = EXCLUDED.score2,
                winner_pair_id = EXCLUDED.winner_pair_id`,
            [req.params.id, round, matchNumber, pair1Id, pair2Id, score1, score2, winnerPairId]
        );

        return res.json({ ok: true });

    } catch (err) {
        console.error("SAVE TOP3 MATCH ERROR:", err);
        return res.status(500).json({ message: "Could not save the match." });
    }
});

// =====================================================
// TOP3: rename
// PUT /api/top3/:id
// =====================================================
router.put("/top3/:id", requireAuth, async (req, res) => {
    const name = String(req.body.name || "").trim();

    if (!name) {
        return res.status(400).json({ message: "Name is required." });
    }

    try {
        const { rowCount } = await pool.query(
            "UPDATE tournaments SET name = $1 WHERE id = $2 AND type = 'top3' AND user_id = $3",
            [name, req.params.id, req.user.id]
        );

        if (rowCount === 0) {
            return res.status(404).json({ message: "Top3 tournament not found." });
        }

        return res.json({ ok: true });

    } catch (err) {
        console.error("RENAME TOP3 ERROR:", err);
        return res.status(500).json({
            message: "Could not rename the tournament."
        });
    }
});

// =====================================================
// UPDATE PROFILE
// PUT /api/me
// =====================================================
router.put("/me", requireAuth, async (req, res) => {
    const fullname = req.body?.fullname?.trim();
    const username = req.body?.username?.trim();

    if (!fullname && !username) {
        return res.status(400).json({
            message: "No profile data provided to update."
        });
    }

    try {
        const result = await pool.query(
            `UPDATE users
             SET full_name = COALESCE($1, full_name),
                 username = COALESCE($2, username)
             WHERE id = $3
             RETURNING id, username, email, full_name AS fullname,
                       COALESCE(photo_url, '') AS photo_url`,
            [fullname || null, username || null, req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: "User not found." });
        }

        return res.json({ user: result.rows[0] });

    } catch (err) {
        if (err.code === "23505") {
            return res.status(409).json({
                message: "That username is already taken."
            });
        }

        console.error("UPDATE PROFILE ERROR:", err);
        return res.status(500).json({ message: "Could not update profile." });
    }
});

export default router;