const INVENTORY_SQL = `
  SELECT
    pg_database_size(current_database()) AS database_bytes,
    (SELECT COALESCE(SUM(size_bytes),0) FROM resources WHERE storage_path IS NOT NULL) AS current_file_bytes,
    (SELECT COALESCE(SUM(local_media_size_bytes),0) FROM resources WHERE local_media_path IS NOT NULL) AS downloaded_media_bytes,
    (SELECT COALESCE(SUM(size_bytes),0) FROM resource_versions) AS historical_version_bytes,
    (SELECT COALESCE(SUM(size_bytes),0) FROM resource_upload_staging WHERE NOT published) AS unpublished_upload_expected_bytes,
    (SELECT COUNT(*) FROM resource_download_jobs WHERE status='downloading') AS downloading,
    (SELECT COUNT(*) FROM resource_download_jobs WHERE status IN ('queued','scheduled')) AS waiting,
    (SELECT COUNT(*) FROM resource_download_jobs WHERE status='paused') AS paused,
    (SELECT COUNT(*) FROM resources WHERE (storage_path IS NOT NULL AND size_bytes IS NULL)
      OR (local_media_path IS NOT NULL AND local_media_size_bytes IS NULL)) +
    (SELECT COUNT(*) FROM resource_versions WHERE size_bytes IS NULL) AS unknown_size_records
`;

export function createStorageInventory(pool, ttlMs = 60_000, measureFootprint = async () => ({})) {
  let lastRead = -Infinity;
  let cached;
  let pending;
  let failed = false;

  async function sample() {
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SET LOCAL statement_timeout = '3s'");
      const { rows: [row] } = await client.query(INVENTORY_SQL);
      const fields = Object.fromEntries(Object.entries(row).map(([key, value]) => {
        const number = Number(value);
        return [key, value !== null && Number.isSafeInteger(number) && number >= 0 ? number : null];
      }));
      await client.query('COMMIT');
      return fields;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => { discard = true; });
      throw error;
    } finally {
      client.release(discard);
    }
  }

  return async function readStorageInventory() {
    if (pending) return pending;
    if (performance.now() - lastRead < ttlMs) {
      if (cached) return { ...cached, stale: failed };
      throw new Error('Storage inventory is temporarily unavailable');
    }
    pending = sample().then(async fields => {
      const footprint = await measureFootprint().catch(() => ({ partial: true }));
      cached = { ...fields, ...footprint, sampled_at: new Date().toISOString() };
      failed = false;
      return { ...cached, stale: false };
    }).catch(error => {
      failed = true;
      if (cached) return { ...cached, stale: true };
      throw error;
    }).finally(() => {
      lastRead = performance.now();
      pending = undefined;
    });
    return pending;
  };
}
