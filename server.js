// ============================================================
//  Expense Tracker - the backend
//  One file, four jobs: create the database, handle login,
//  serve the JSON API, and hand the browser the HTML page.
//
//  Start it with:  npm start
//  Then open:      http://localhost:3000
// ============================================================

const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

const PORT = process.env.PORT || 3000;

// The only categories we accept. The server checks against this list,
// so a bad request cannot get in even if the browser is bypassed.
const CATEGORIES = ['Food', 'Travel', 'Bills', 'Shopping', 'Health', 'Other'];

// ------------------------------------------------------------
// 1. The database
// ------------------------------------------------------------
// SQLite keeps the whole database in a single file next to this
// script. The file is created automatically on the first run.
const db = new Database(path.join(__dirname, 'expenses.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON'); // makes the REFERENCES below enforced

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount     REAL    NOT NULL,
    category   TEXT    NOT NULL,
    date       TEXT    NOT NULL,
    note       TEXT    NOT NULL DEFAULT '',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses (user_id, date);
`);

// Prepared statements: written once, reused for every request.
// Every ? is filled in by SQLite itself, so a value can never be read
// as SQL. That is what stops SQL injection.
const sql = {
  insertUser: db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)'),
  findUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  findUserById: db.prepare('SELECT id, email FROM users WHERE id = ?'),

  listExpenses: db.prepare(`
    SELECT id, amount, category, date, note
    FROM expenses WHERE user_id = ?
    ORDER BY date DESC, id DESC`),
  getExpense: db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?'),
  insertExpense: db.prepare(
    'INSERT INTO expenses (user_id, amount, category, date, note) VALUES (?, ?, ?, ?, ?)'
  ),
  updateExpense: db.prepare(`
    UPDATE expenses SET amount = ?, category = ?, date = ?, note = ?
    WHERE id = ? AND user_id = ?`),
  deleteExpense: db.prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?'),

  totalForMonth: db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total FROM expenses
    WHERE user_id = ? AND substr(date, 1, 7) = ?`),
  totalsSince: db.prepare(`
    SELECT substr(date, 1, 7) AS month, SUM(amount) AS total FROM expenses
    WHERE user_id = ? AND substr(date, 1, 7) >= ?
    GROUP BY month`),
};

// ------------------------------------------------------------
// 2. App setup
// ------------------------------------------------------------
const app = express();

app.use(express.json()); // turns a JSON request body into req.body

// A session is a cookie holding an id. The server keeps the data for
// that id (here: which user is logged in). The password never travels
// again after login, and no user id is trusted from the browser.
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev-only-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true, // JavaScript in the page cannot read the cookie
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24 * 7, // one week
    },
  })
);

// ------------------------------------------------------------
// 3. Small helpers
// ------------------------------------------------------------
const round2 = (n) => Math.round(n * 100) / 100;
const pad2 = (n) => String(n).padStart(2, '0');
const monthKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;

// Blocks the request with 401 if nobody is logged in.
function requireLogin(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'You are not logged in' });
  }
  next();
}

// Checks an expense body and returns either { error } or { value }.
function readExpense(body) {
  const input = body || {};
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { error: 'Amount must be a number greater than 0' };
  }
  if (amount > 10000000) {
    return { error: 'Amount looks too large' };
  }
  const category = String(input.category || '');
  if (!CATEGORIES.includes(category)) {
    return { error: `Category must be one of: ${CATEGORIES.join(', ')}` };
  }
  const date = String(input.date || '');
  const realDate =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`));
  if (!realDate) {
    return { error: 'Date must look like 2026-12-01' };
  }
  const note = input.note == null ? '' : String(input.note).trim();
  if (note.length > 200) {
    return { error: 'Note must be 200 characters or fewer' };
  }
  return { value: { amount: round2(amount), category, date, note } };
}

// ------------------------------------------------------------
// 4. Auth routes
// ------------------------------------------------------------
app.post('/api/register', (req, res) => {
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  if (sql.findUserByEmail.get(email)) {
    return res.status(400).json({ error: 'That email is already registered' });
  }

  // A hash is a one-way scramble. We store only the hash, so even someone
  // reading the database file cannot see anyone's password.
  const hash = bcrypt.hashSync(password, 10);
  const info = sql.insertUser.run(email, hash);

  req.session.userId = Number(info.lastInsertRowid); // log them in straight away
  res.status(201).json({ user: { id: req.session.userId, email } });
});

app.post('/api/login', (req, res) => {
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  const user = sql.findUserByEmail.get(email);
  // compareSync hashes the typed password the same way and compares.
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }

  req.session.userId = user.id;
  res.json({ user: { id: user.id, email: user.email } });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true });
  });
});

app.get('/api/me', requireLogin, (req, res) => {
  const user = sql.findUserById.get(req.session.userId);
  if (!user) {
    return res.status(401).json({ error: 'You are not logged in' });
  }
  res.json({ user });
});

// ------------------------------------------------------------
// 5. Expense routes (every one of them needs a session)
// ------------------------------------------------------------
app.get('/api/expenses', requireLogin, (req, res) => {
  res.json({ expenses: sql.listExpenses.all(req.session.userId) });
});

app.post('/api/expenses', requireLogin, (req, res) => {
  const { error, value } = readExpense(req.body);
  if (error) return res.status(400).json({ error });

  const info = sql.insertExpense.run(
    req.session.userId,
    value.amount,
    value.category,
    value.date,
    value.note
  );
  const expense = sql.getExpense.get(Number(info.lastInsertRowid), req.session.userId);
  res.status(201).json({ expense });
});

app.put('/api/expenses/:id', requireLogin, (req, res) => {
  const id = Number(req.params.id);
  // The user_id in this lookup is the important part: an id that belongs
  // to somebody else looks exactly like an id that does not exist.
  const existing = Number.isInteger(id) ? sql.getExpense.get(id, req.session.userId) : null;
  if (!existing) return res.status(404).json({ error: 'Expense not found' });

  const { error, value } = readExpense(req.body);
  if (error) return res.status(400).json({ error });

  sql.updateExpense.run(value.amount, value.category, value.date, value.note, id, req.session.userId);
  res.json({ expense: sql.getExpense.get(id, req.session.userId) });
});

app.delete('/api/expenses/:id', requireLogin, (req, res) => {
  const id = Number(req.params.id);
  const info = Number.isInteger(id) ? sql.deleteExpense.run(id, req.session.userId) : { changes: 0 };
  if (info.changes === 0) return res.status(404).json({ error: 'Expense not found' });
  res.json({ ok: true, deleted: id });
});

app.get('/api/summary', requireLogin, (req, res) => {
  const userId = req.session.userId;
  const now = new Date();

  // The last six months, oldest first, including months with no expenses.
  const months = [];
  for (let back = 5; back >= 0; back -= 1) {
    months.push(monthKey(new Date(now.getFullYear(), now.getMonth() - back, 1)));
  }

  const rows = sql.totalsSince.all(userId, months[0]);
  const byMonth = {};
  for (const row of rows) byMonth[row.month] = row.total;

  const thisMonth = monthKey(now);
  const monthTotal = byMonth[thisMonth] || sql.totalForMonth.get(userId, thisMonth).total;

  res.json({
    thisMonth,
    monthTotal: round2(monthTotal),
    lastSixMonths: months.map((month) => ({
      month,
      total: round2(byMonth[month] || 0),
    })),
  });
});

// ------------------------------------------------------------
// 6. The page itself, then the error handling
// ------------------------------------------------------------
app.use(express.static(path.join(__dirname, 'public')));

// Any /api address that matched nothing above is a 404, as JSON.
app.use('/api', (req, res) => res.status(404).json({ error: 'No such API route' }));

// A broken JSON body should be a 400, not a crash.
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

app.listen(PORT, () => {
  console.log(`Expense tracker running at http://localhost:${PORT}`);
});
