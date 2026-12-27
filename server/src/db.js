import pg from 'pg';

// Пул соединений с PostgreSQL. Адрес базы берётся из .env (DATABASE_URL).
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

// Выполнить функцию внутри одной транзакции:
// либо все изменения сохраняются, либо (при ошибке) ни одно.
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
