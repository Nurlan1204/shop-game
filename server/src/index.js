import express from 'express';
import { pool } from './db.js';
import { GameError } from './ledger.js';
import * as game from './game.js';
import { nextDay, simulate } from './day.js';
import * as automation from './automation.js';
import { getAdaptation, resetAdaptation } from './adaptation.js';
import { listOperations, periodReport, dailyStats } from './reports.js';

const app = express();
app.use(express.json());

// Express 5 сам передаёт ошибки async-обработчиков в обработчик ошибок ниже.
const api = express.Router();

// ---- состояние ----
api.get('/health', async (req, res) => {
  const { rows } = await pool.query('select current_database() as db');
  res.json({ ok: true, database: rows[0].db });
});
api.get('/state', async (req, res) => res.json(await game.getState()));
api.post('/game/new', async (req, res) => {
  await game.newGame();
  res.json({ message: 'Новая игра: Ларёк №1, в кассе 5 000 ₸' });
});

// ---- действия игрока ----
api.post('/purchase', async (req, res) => res.json(await game.purchase(req.body)));
api.post('/sell', async (req, res) => res.json(await game.sell(req.body)));
api.post('/withdraw', async (req, res) => res.json(await game.withdraw(req.body)));
api.post('/stage/upgrade', async (req, res) => res.json(await game.upgradeToShop()));
api.post('/stores', async (req, res) => res.json(await game.openStore()));

// ---- время ----
api.post('/day/next', async (req, res) => res.json(await nextDay()));
api.post('/day/simulate', async (req, res) => res.json(await simulate(req.body.days)));

// ---- журнал и отчёты ----
api.get('/operations', async (req, res) => res.json(await listOperations(req.query)));
api.get('/report', async (req, res) => res.json(await periodReport(req.query)));
api.get('/reconcile', async (req, res) => res.json(await game.reconcile()));
api.get('/stats/daily', async (req, res) => res.json(await dailyStats(req.query)));

// ---- автоматизация ----
api.get('/rules', async (req, res) => res.json(await automation.listRules()));
api.post('/rules', async (req, res) => res.json(await automation.createRule(req.body)));
api.patch('/rules/:id', async (req, res) =>
  res.json(await automation.setRuleEnabled(Number(req.params.id), req.body.enabled)));
api.delete('/rules/:id', async (req, res) => res.json(await automation.deleteRule(Number(req.params.id))));
api.get('/automation/events', async (req, res) => res.json(await automation.listEvents()));

// ---- адаптация ----
api.get('/adaptation', async (req, res) => res.json(await getAdaptation()));
api.post('/adaptation/reset', async (req, res) => res.json(await resetAdaptation()));

app.use('/api', api);

// Ошибки игры (нельзя продать, не хватает денег…) → 400 с понятным текстом.
// Остальные — 500, подробности только в консоли сервера.
app.use((err, req, res, next) => {
  if (err instanceof GameError) {
    return res.status(400).json({ error: err.message });
  }
  if (err.code === 'ECONNREFUSED') {
    return res.status(503).json({ error: 'База данных недоступна. Запущен ли PostgreSQL?' });
  }
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

const port = process.env.API_PORT || 3001;
app.listen(port, () => {
  console.log(`Сервер запущен: http://localhost:${port}`);
});
