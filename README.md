# Expense Tracker

A small full-stack expense tracker. You register, log in, add what you spent, and the
page shows your total for the month and a bar chart of the last six months. Every row
belongs to one user, so nobody can see anybody else's money.

Node.js and Express on the server, SQLite for the database, plain HTML/CSS/JavaScript in
the browser. No React, no build step, no API keys, no paid services. Five files.

---

## What you need

- **Node.js 18 or newer** (`node -v` to check; it was built and tested on Node 22)
- npm, which comes with Node

Nothing else. No database server to install, no account to create anywhere.

## Run it

```bash
cd expense-tracker
npm install      # downloads express, express-session, bcryptjs, better-sqlite3
npm start        # prints: Expense tracker running at http://localhost:3000
```

Open <http://localhost:3000>, click **Register**, use any email and a password of 6+
characters. No email is actually sent; there is no mail server involved. Click **Log out**
and **Log in** again to see the session working.

The database file `expenses.db` is created next to `server.js` the first time you start
the app. Delete that file to start from zero.

### What to try

1. Add two or three expenses with different dates in different months, and watch the
   chart change.
2. Click **Edit** on a row, change the amount, save. The month total and the chart move
   with it.
3. Open the page in a second browser (or an incognito window), register a second user,
   and notice that user sees an empty list. That is the `user_id` check doing its job.
4. Log out, then visit <http://localhost:3000/api/expenses> directly. You get
   `401 {"error":"You are not logged in"}`. The browser can ask for anything; the server
   decides.

## The five files

| File | What it does |
| --- | --- |
| `server.js` | Everything on the server: creates the SQLite tables, hashes passwords, checks sessions, and answers all the `/api` routes. |
| `public/index.html` | The whole frontend in one file: the markup, the CSS in a `<style>` block, and the JavaScript in a `<script>` block. |
| `package.json` | The project name, the `npm start` command, and the four libraries it needs. |
| `.gitignore` | Tells git to skip `node_modules/` and the database file. |
| `README.md` | This file. |

`package-lock.json` appears after `npm install`. That is normal and it should be committed.

## How a request moves

```
browser                         server.js                      expenses.db
  |                                |                                |
  |-- POST /api/expenses --------->|                                |
  |   Cookie: connect.sid=abc      | 1. express-session turns the   |
  |   {"amount":250,...}           |    cookie into req.session      |
  |                                |    .userId (401 if missing)    |
  |                                | 2. readExpense() checks the    |
  |                                |    body (400 if bad)           |
  |                                | 3. INSERT ... VALUES (?,?,?) -->|
  |<-- 201 {"expense":{...}} ------|                                |
  |                                |                                |
  |-- GET /api/expenses ---------->|  SELECT ... WHERE user_id = ?  |
  |<-- 200 {"expenses":[...]} -----|                                |
```

## The API

Every route except register and login needs the session cookie. `curl` needs
`-c cookies.txt` on the first call and `-b cookies.txt` on the rest.

| Method and path | What it does | Success | Errors |
| --- | --- | --- | --- |
| `POST /api/register` | Create an account and log in | `201` | `400` bad email, short password, email taken |
| `POST /api/login` | Log in | `200` | `401` wrong email or password |
| `POST /api/logout` | End the session | `200` | - |
| `GET /api/me` | Who am I | `200` | `401` not logged in |
| `GET /api/expenses` | My expenses, newest date first | `200` | `401` |
| `POST /api/expenses` | Add one | `201` | `400` bad input, `401` |
| `PUT /api/expenses/:id` | Change one | `200` | `400`, `401`, `404` not mine / not found |
| `DELETE /api/expenses/:id` | Delete one | `200` | `401`, `404` not mine / not found |
| `GET /api/summary` | This month's total + last six months | `200` | `401` |

### Examples

```bash
# register (saves the cookie)
curl -s -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"asha@example.com","password":"secret123"}' \
  http://localhost:3000/api/register
# 201 {"user":{"id":1,"email":"asha@example.com"}}

# log in
curl -s -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"asha@example.com","password":"secret123"}' \
  http://localhost:3000/api/login
# 200 {"user":{"id":1,"email":"asha@example.com"}}

# who am I
curl -s -b cookies.txt http://localhost:3000/api/me
# 200 {"user":{"id":1,"email":"asha@example.com"}}

# add an expense
curl -s -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"amount":250,"category":"Food","date":"2026-12-05","note":"Lunch with the team"}' \
  http://localhost:3000/api/expenses
# 201 {"expense":{"id":1,"user_id":1,"amount":250,"category":"Food",
#                 "date":"2026-12-05","note":"Lunch with the team",
#                 "created_at":"2026-12-12 03:39:12"}}

# list them
curl -s -b cookies.txt http://localhost:3000/api/expenses
# 200 {"expenses":[{"id":1,"amount":250,"category":"Food",
#                   "date":"2026-12-05","note":"Lunch with the team"}]}

# change one
curl -s -b cookies.txt -X PUT -H 'Content-Type: application/json' \
  -d '{"amount":300,"category":"Food","date":"2026-12-05","note":"Lunch, split"}' \
  http://localhost:3000/api/expenses/1
# 200 {"expense":{"id":1,"user_id":1,"amount":300,...}}

# delete one
curl -s -b cookies.txt -X DELETE http://localhost:3000/api/expenses/1
# 200 {"ok":true,"deleted":1}

# this month + the last six months
curl -s -b cookies.txt http://localhost:3000/api/summary
# 200 {"thisMonth":"2026-12","monthTotal":300,
#      "lastSixMonths":[{"month":"2026-07","total":0},{"month":"2026-08","total":0},
#                       {"month":"2026-09","total":1800},{"month":"2026-10","total":899.5},
#                       {"month":"2026-11","total":1200},{"month":"2026-12","total":300}]}

# bad input comes back as 400 with a readable reason
curl -s -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"amount":-5,"category":"Food","date":"2026-12-05"}' \
  http://localhost:3000/api/expenses
# 400 {"error":"Amount must be a number greater than 0"}
```

The valid categories are `Food`, `Travel`, `Bills`, `Shopping`, `Health`, `Other`. They
are listed in one place in `server.js` (`CATEGORIES`) and the browser gets the same list.

## The database

Two tables, created automatically:

```sql
users     (id, email UNIQUE, password_hash, created_at)
expenses  (id, user_id REFERENCES users(id) ON DELETE CASCADE,
           amount, category, date, note, created_at)
```

- `date` is stored as text in `YYYY-MM-DD` form, which sorts correctly and lets
  `substr(date, 1, 7)` group rows by month.
- Deleting a user deletes their expenses, because of `ON DELETE CASCADE` and
  `PRAGMA foreign_keys = ON`.
- You can look inside the file with `sqlite3 expenses.db '.tables'` or
  `sqlite3 expenses.db 'select * from expenses;'` if you have the sqlite3 tool installed.
  Notice that `password_hash` is a long `$2b$10$...` string, not a password.

## Putting it on GitHub

`node_modules/` and `expenses.db` are already in `.gitignore`, so they will not be
committed. `expenses.db` holds your test data and everyone's password hashes; it has no
business in a public repo, and `node_modules` is thousands of files npm can rebuild.

1. Create an empty repository on github.com called `expense-tracker`. Do **not** tick
   "Add a README file", so there is nothing to merge.
2. Then, in the project folder:

```bash
git init
git add .
git commit -m "Expense tracker: Node, Express, SQLite"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/expense-tracker.git
git push -u origin main
```

3. Check `git status` before you commit. It should list only the five files (plus
   `package-lock.json`). If `node_modules` shows up, the `.gitignore` is not being read.

Anyone who clones it runs `npm install` then `npm start`, exactly as you did.

## Before you show it to anyone

- Change the session secret. It reads `SESSION_SECRET` from the environment and falls back
  to a placeholder; on a real server set a long random value:
  `SESSION_SECRET="something-long-and-random" npm start`.
- This stores sessions in memory, which is fine for one person on one machine. A restart
  logs everyone out.
- It runs on `http://` locally. A deployed version wants HTTPS.

## The five things to be able to explain

**1. Routing.** A route is a method plus a path: `GET /api/expenses` is a different thing
from `POST /api/expenses`, even though the path is the same. Express matches the request
to the function you registered and passes it `req` and `res`. `/api/expenses/:id` has a
parameter, so `/api/expenses/7` gives you `req.params.id === '7'`. I put everything under
`/api` so the JSON routes and the page itself never get confused, and I return JSON with a
real status code, not a 200 with `{error: ...}` inside, because the browser's `fetch`
already tells you success or failure from the status.

**2. Sessions versus passwords.** The password is used once, at login. The server hashes
what you typed, compares it with the stored hash, and if it matches it puts a random
session id in a cookie and remembers on its side which user that id belongs to. Every
later request just carries the cookie, so the password is not sent again and cannot be
stolen from the wire on every page. `req.session.userId` is set by the server, never by
the browser: a client cannot claim to be user 1 by sending `userId: 1`. The cookie is
`httpOnly` so page JavaScript cannot read it, and `sameSite: 'lax'` so another site cannot
ride along on it easily. The second half of the same idea: every query includes
`WHERE user_id = ?`, so even a correct session can only touch its own rows.

**3. Why hashing.** A hash is one-way: you can turn a password into `$2b$10$...` but not
back. So the database never holds a password, and if the file leaks, the passwords do not
leak with it. bcrypt also adds a random salt per password (two users with the same
password get different hashes) and a cost factor (`10` here) that makes guessing slow.
Login works by hashing what was typed and comparing the hashes, not by decoding anything.
That is also why the app cannot email you your old password, only let you set a new one.

**4. SQL with parameters.** Every query uses `?` placeholders and lets SQLite fill them in.
The database treats the value as a value, never as part of the SQL text. If you built the
string yourself, `' OR 1=1--` typed into the email field would become part of the query and
the login check could pass without a password. With placeholders that whole string is just
an email that matches no row. The prepared statements are created once, at the top of
`server.js`, and reused, which is also faster. I tested it: that exact string in the login
form gets a 401.

**5. Why validation is on the server.** The checks in the browser are for the person using
the page: they get a message immediately instead of a round trip. They are not security.
Anyone can open the console and call `fetch('/api/expenses', ...)` with any body, or use
`curl`. So the server checks everything again: the amount is a positive number, the
category is one of the six, the date parses, the note is not too long, and the row belongs
to the logged-in user. Bad input gets `400` with a readable message; not being logged in
gets `401`; a row that is not yours gets `404`, the same answer as a row that does not
exist, so nobody can probe for other people's ids.

## Known simplifications

Honest limits, worth saying out loud rather than being caught by them:

- Amounts are stored as `REAL` (floating point). Fine for a personal tracker; real money
  systems store integer paise/cents to avoid rounding drift.
- Sessions live in the server's memory, so a restart logs you out, and it does not work
  across more than one server process.
- No email verification, password reset, or "remember me" toggle. Registering with an
  email you do not own works, because nothing is sent.
- No CSRF token. `sameSite: 'lax'` on the cookie covers the common cases; a production app
  would add a token.
- The list is not paginated. A few hundred rows is fine; tens of thousands would want
  limits and paging.
- "This month" uses the server's local date. On your laptop that is your timezone; on a
  server in another region it would be that region's month boundary.
- One SQLite file, one writer at a time. That is plenty for this, and it is the reason
  there is nothing to install.

## If something goes wrong

| What you see | What it means |
| --- | --- |
| `Error: Cannot find module 'express'` | Run `npm install` inside the project folder. |
| `EADDRINUSE` on port 3000 | Something else is on 3000. `PORT=3001 npm start`. |
| A red 401 in the browser console on first load | Expected. The page asks `/api/me` to see if you are logged in, and you are not yet. |
| `SQLITE_CANTOPEN` or a permissions error | The folder is read-only. Move the project somewhere you can write. |
| Login says wrong email or password | Passwords are case-sensitive; emails are not. If it is a fresh database, register again. |
