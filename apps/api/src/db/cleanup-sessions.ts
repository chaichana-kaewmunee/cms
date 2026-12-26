import postgres from 'postgres';

const ownerUrl = process.env.OWNER_DATABASE_URL;
if (!ownerUrl) {
  console.error('OWNER_DATABASE_URL must be set (cms_app lacks DELETE privilege on sessions)');
  process.exit(1);
}

const retentionDays = Math.max(1, Number(process.env.SESSION_RETENTION_DAYS ?? 7));
const batchSize = Math.min(Math.max(100, Number(process.env.CLEANUP_BATCH_SIZE ?? 1000)), 10_000);

const sql = postgres(ownerUrl, { max: 1 });
let totalDeleted = 0;

try {
  while (true) {
    const deleted = await sql`
      WITH stale AS (
        SELECT id
        FROM sessions
        WHERE expires_at < NOW() - (${retentionDays}::int * INTERVAL '1 day')
           OR (revoked_at IS NOT NULL AND revoked_at < NOW() - (${retentionDays}::int * INTERVAL '1 day'))
        LIMIT ${batchSize}
      )
      DELETE FROM sessions s
      USING stale
      WHERE s.id = stale.id
      RETURNING s.id
    `;
    totalDeleted += deleted.length;
    if (deleted.length < batchSize) break;
  }
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      job: 'cleanup-sessions',
      retentionDays,
      deletedRows: totalDeleted,
    })
  );
} finally {
  await sql.end();
}
