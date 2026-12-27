// Общая подготовка для тестов: отдельная база shop_game_test, чтобы не трогать вашу игру.
process.env.DATABASE_URL = process.env.DATABASE_URL.replace(/\/[^/?]+(\?|$)/, '/shop_game_test$1');

const { ensureDatabase, applySchema } = await import('../src/setup.js');
await ensureDatabase(process.env.DATABASE_URL);
await applySchema(process.env.DATABASE_URL);
