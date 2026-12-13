const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });
const express = require("express");
const cors = require("cors");

const { Pool } = require("pg");

const PORT = process.env.PORT || 3000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === "false" ? false : { rejectUnauthorized: false },
  max: 5,
  connectionTimeoutMillis: 12000,
});

const allowedOrigins = (process.env.ALLOWED_ORIGINS ||
  "http://127.0.0.1:5500,http://localhost:5500").split(",");

const app = express();
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: "20kb" }));

const root = path.join(__dirname, "..");
app.use("/assets", express.static(path.join(root, "assets")));
app.get(["/index.html", "/createTask.html", "/taskDetails.html", "/login.html"], (req, res) => {
  res.sendFile(req.path.slice(1), { root });
});

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

function validateTask(body) {
  const errors = {};
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const category = body.category;

  if (!title || title.length > 120)
    errors.title = "Введи назву до 120 символів.";
  if (!description || description.length > 2000)
    errors.description = "Введи опис до 2000 символів.";
  if (!["Frontend", "Backend", "JavaScript", "QA", "DevOps"].includes(category))
    errors.category = "Обери напрям.";

  return { errors, data: { title, description, category } };
}

function getPullRequestUrl(value) {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/([1-9]\d*)\/?(?:[?#][^\s]*)?$/i.exec(value.trim());
  if (!match || [".", ".."].includes(match[1]) || [".", ".."].includes(match[2])) return "";
  return `https://github.com/${match[1]}/${match[2]}/pull/${match[3]}`;
}

app.get("/", (req, res) => res.redirect("/index.html"));

app.get("/api", (req, res) => {
  res.json({
    name: "DevReview REST API",
    status: "Server is running",
    endpoints: ["GET /api/health", "GET /api/tasks", "GET /api/tasks/:id",
      "POST /api/tasks", "PATCH /api/tasks/:id"],
  });
});

app.get("/api/health", async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok" });
});

const crypto = require("node:crypto");
const scrypt = require("node:util").promisify(crypto.scrypt);
const secure = process.env.RENDER === "true" || process.env.NODE_ENV === "production";
const cookieOptions = { httpOnly: true, sameSite: "lax", secure, path: "/" };
const cookieName = secure ? "__Host-devreview" : "devreview";
const attempts = new Map();

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function sessionHash(req) {
  const cookie = (req.headers.cookie || "").split(";").find(item =>
    item.trim().startsWith(cookieName + "="));
  return cookie ? hashToken(cookie.split("=")[1]) : null;
}

async function passwordKey(password, salt) {
  return scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

async function startSession(req, res, user, status) {
  const token = crypto.randomBytes(32).toString("hex");
  await pool.query("DELETE FROM devreview.sessions WHERE expires_at <= now() OR token_hash = $1",
    [sessionHash(req)]);
  await pool.query(
    "INSERT INTO devreview.sessions (account_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '24 hours')",
    [user.id, hashToken(token)],
  );
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: 86400000 });
  res.status(status).json({ id: user.id, role: user.role, email: user.email });
}

async function requireUser(req, res, next) {
  const token = sessionHash(req);
  if (token) {
    const { rows } = await pool.query(
      "SELECT a.id, a.email, a.role FROM devreview.accounts a JOIN devreview.sessions s ON a.id = s.account_id WHERE s.token_hash = $1 AND s.expires_at > now()",
      [token],
    );
    req.user = rows[0];
  }
  if (!req.user) return res.status(401).json({ error: "Увійди в обліковий запис." });
  next();
}

app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.get("origin");
    const sameOrigin = origin === (secure ? "https://" : "http://") + req.get("host");
    if (!req.is("application/json") || (origin && !sameOrigin && !allowedOrigins.includes(origin)))
      return res.status(403).json({ error: "Недозволений запит." });
  }
  next();
});

app.post(["/api/register", "/api/login"], async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body?.password;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ error: "Введи коректну електронну адресу." });
  if (typeof password !== "string" || password.trim().length < 8 || password.length > 128)
    return res.status(400).json({ error: "Пароль має містити від 8 до 128 символів." });

  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
  const limit = attempts.get(req.ip) || { count: 0, until: now + 600000 };
  attempts.set(req.ip, limit);
  if (++limit.count > 20)
    return res.status(429).json({ error: "Забагато спроб. Спробуй за 10 хвилин." });

  if (req.path === "/api/register") {
    const salt = crypto.randomBytes(16).toString("hex");
    const key = await passwordKey(password, salt);
    const { rows } = await pool.query(
      "INSERT INTO devreview.accounts (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id,email,role",
      [email, salt + ":" + key.toString("hex")],
    );
    if (!rows.length) return res.status(409).json({ error: "Ця адреса вже зареєстрована. Увійди до акаунта." });
    return startSession(req, res, rows[0], 201);
  }

  const { rows } = await pool.query(
    "SELECT id, email, role, password_hash FROM devreview.accounts WHERE email = $1", [email],
  );
  const [salt, hash] = (rows[0]?.password_hash || "missing:").split(":");
  const key = await passwordKey(password, salt);
  if (!rows.length || !crypto.timingSafeEqual(key, Buffer.from(hash, "hex")))
    return res.status(401).json({ error: "Неправильна пошта або пароль." });
  return startSession(req, res, rows[0], 200);
});

app.get("/api/me", requireUser, (req, res) => res.json(req.user));

app.post("/api/logout", async (req, res) => {
  await pool.query("DELETE FROM devreview.sessions WHERE token_hash = $1", [sessionHash(req)]);
  res.clearCookie(cookieName, cookieOptions);
  res.json({ status: "ok" });
});

app.use("/api/tasks", requireUser);

app.get("/api/tasks", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, title, category, status, assignee_id AS "assigneeId", mentor_comment AS "mentorComment"
       FROM tasks ORDER BY id`,
  );
  res.json(rows);
});

app.get("/api/tasks/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Невірний id задачі" });

  const { rows } = await pool.query(
    `SELECT id, title, description, category, status, assignee_id AS "assigneeId", pr_url AS "prUrl",
            mentor_comment AS "mentorComment", created_at AS "createdAt"
       FROM tasks WHERE id = $1`,
    [id],
  );
  if (!rows.length) return res.status(404).json({ error: "Задачу не знайдено" });
  res.json(rows[0]);
});

app.post("/api/tasks", async (req, res) => {
  if (req.user.role !== "mentor") return res.status(403).json({ error: "Задачі створює ментор." });
  const { errors, data } = validateTask(req.body ?? {});
  if (Object.keys(errors).length)
    return res.status(400).json({ error: "Перевір дані форми", fields: errors });

  const { rows } = await pool.query(
    `INSERT INTO tasks (title, description, category)
     VALUES ($1, $2, $3)
     RETURNING id, title, description, category, status, created_at AS "createdAt"`,
    [data.title, data.description, data.category],
  );
  res.status(201).json(rows[0]);
});

app.patch("/api/tasks/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Невірний id задачі" });

  const { status, prUrl, decision, comment } = req.body ?? {};
  const isReview = decision === "approved" || decision === "changes_requested";
  if (req.user.role !== (isReview ? "mentor" : "intern"))
    return res.status(403).json({ error: "Твоя роль не дозволяє цю дію." });
  let result;
  if (isReview) {
    const feedback = typeof comment === "string" ? comment.trim() : "";
    if (feedback.length > 2000 || (decision === "changes_requested" && !feedback))
      return res.status(400).json({ error: "Додай коментар до 2000 символів." });

    result = await pool.query(
      `UPDATE tasks SET status = $1, mentor_comment = $2
        WHERE id = $3 AND status = 'in-review' RETURNING id, status`,
      [decision === "approved" ? "done" : "in-progress", feedback || null, id],
    );
  } else if (!decision && status === "in-progress") {
    result = await pool.query(
      `UPDATE tasks SET status = 'in-progress', assignee_id = $2
        WHERE id = $1 AND status = 'todo' RETURNING id, status`,
      [id, req.user.id],
    );
  } else if (!decision && status === "in-review") {
    const url = typeof prUrl === "string" ? getPullRequestUrl(prUrl) : "";
    if (!url) return res.status(400).json({ error: "Перевір посилання на GitHub PR." });

    result = await pool.query(
      `UPDATE tasks SET status = 'in-review', pr_url = $1, assignee_id = $3
        WHERE id = $2 AND status = 'in-progress'
          AND (assignee_id IS NULL OR assignee_id = $3) RETURNING id, status`,
      [url, id, req.user.id],
    );
  } else {
    return res.status(400).json({ error: "Невірна дія" });
  }

  if (!result.rows.length) {
    const task = await pool.query("SELECT id, assignee_id FROM tasks WHERE id = $1", [id]);
    if (!task.rows.length) return res.status(404).json({ error: "Задачу не знайдено" });
    if (!isReview && task.rows[0].assignee_id && task.rows[0].assignee_id !== req.user.id)
      return res.status(403).json({ error: "Задачу вже виконує інший стажер." });
    return res.status(409).json({ error: "Статус задачі змінився. Онови сторінку." });
  }
  res.json(result.rows[0]);
});

app.use((req, res) => res.status(404).json({ error: "Маршрут не знайдено" }));

app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ error: "Невірний формат JSON" });
  if (err.type === "entity.too.large")
    return res.status(413).json({ error: "Забагато даних у запиті" });
  if (["23514", "22P02", "22001"].includes(err.code))
    return res.status(400).json({ error: "Перевір дані форми" });
  console.error(err.code || err.name);
  res.status(500).json({ error: "Помилка сервера. Спробуй пізніше." });
});

// Призначення ментора доступне лише з термінала власника проєкту.
async function makeMentor(email) {
  const result = await pool.query(
    "UPDATE devreview.accounts SET role = 'mentor' WHERE email = $1 RETURNING id",
    [email?.trim().toLowerCase()],
  );
  if (!result.rowCount) throw new Error("Спочатку зареєструй цей акаунт.");
  console.log("Роль ментора надано. Онови сторінку.");
}

if (require.main === module) {
  if (process.argv[2] === "--mentor") {
    makeMentor(process.argv[3]).catch(error => {
      console.error(error.code || error.message);
      process.exitCode = 1;
    }).finally(() => pool.end());
  } else {
    app.listen(PORT, () => console.log("Server is running on port " + PORT))
      .on("error", error => { console.error(error.code); process.exitCode = 1; });
  }
}

module.exports = { app, pool };
