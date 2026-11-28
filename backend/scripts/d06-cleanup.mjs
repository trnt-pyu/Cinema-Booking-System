import 'dotenv/config';
import knex from 'knex';

// D-06 retention cleanup. Run from backend/ with DATABASE_URL configured.
// No production cron is installed by this script; schedule separately after review.
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL must be set explicitly for D-06 cleanup');
  process.exitCode = 1;
} else {
  const db = knex({ client: 'pg', connection: process.env.DATABASE_URL, pool: { min: 0, max: 2 } });
  try {
    const retentionCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const challenges = await db('ticket_lookup_challenges')
      .where('expires_at', '<', retentionCutoff).del();
    const rateLimits = await db('ticket_lookup_rate_limits')
      .where('window_started_at', '<', retentionCutoff).del();
    console.log(JSON.stringify({ expiredChallengesDeleted: challenges, expiredRateLimitRowsDeleted: rateLimits }));
  } finally {
    await db.destroy();
  }
}
