// Подготовка базы: создать базу (если её нет), таблицы и новую игру.
// Запуск: npm run db:setup
// Повторный запуск начинает игру заново (все данные игры удаляются).
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Не задан DATABASE_URL. Скопируйте server/.env.example в server/.env и впишите пароль.');
  process.exit(1);
}

// 1. Создать базу, если её нет. Для этого подключаемся к служебной базе postgres.
export async function ensureDatabase(databaseUrl) {
  const target = new URL(databaseUrl);
  const dbName = decodeURIComponent(target.pathname.slice(1));
  const admin = new URL(databaseUrl);
  admin.pathname = '/postgres';

  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [dbName]);
    if (rowCount === 0) {
      // Имя базы нельзя передать параметром, поэтому экранируем его как идентификатор.
      await client.query(`create database ${client.escapeIdentifier(dbName)}`);
      console.log(`Создана база ${dbName}`);
    } else {
      console.log(`База ${dbName} уже есть`);
    }
  } finally {
    await client.end();
  }
}

// 2. Создать таблицы.
export async function applySchema(databaseUrl) {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

// Запуск как скрипта (а не импорт из тестов).
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await ensureDatabase(url);
    await applySchema(url);
    console.log('Таблицы готовы');
    const { newGame } = await import('./game.js');
    const { pool } = await import('./db.js');
    await newGame();
    await pool.end();
    console.log('Новая игра создана: Ларёк №1, в кассе 5 000 ₸');
  } catch (err) {
    console.error('Ошибка подготовки базы:', err.message);
    process.exit(1);
  }
}
