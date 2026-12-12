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
});

const allowedOrigins = (process.env.ALLOWED_ORIGINS ||
  "https://senseithecreator.github.io,http://127.0.0.1:5500,http://localhost:5500").split(",");

const app = express();
app.use(cors({ origin: allowedOrigins }));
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

app.get("/", (req, res) => {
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

app.get("/api/tasks", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, title, category, status, mentor_comment AS "mentorComment"
       FROM tasks ORDER BY id`,
  );
  res.json(rows);
});

app.get("/api/tasks/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Невірний id задачі" });

  const { rows } = await pool.query(
    `SELECT id, title, description, category, status, pr_url AS "prUrl",
            mentor_comment AS "mentorComment", created_at AS "createdAt"
       FROM tasks WHERE id = $1`,
    [id],
  );
  if (!rows.length) return res.status(404).json({ error: "Задачу не знайдено" });
  res.json(rows[0]);
});

app.post("/api/tasks", async (req, res) => {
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
  let result;
  if (decision === "approved" || decision === "changes_requested") {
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
      `UPDATE tasks SET status = 'in-progress'
        WHERE id = $1 AND status = 'todo' RETURNING id, status`,
      [id],
    );
  } else if (!decision && status === "in-review") {
    const url = typeof prUrl === "string" ? getPullRequestUrl(prUrl) : "";
    if (!url) return res.status(400).json({ error: "Перевір посилання на GitHub PR." });

    result = await pool.query(
      `UPDATE tasks SET status = 'in-review', pr_url = $1
        WHERE id = $2 AND status = 'in-progress' RETURNING id, status`,
      [url, id],
    );
  } else {
    return res.status(400).json({ error: "Невірна дія" });
  }

  if (!result.rows.length) {
    const task = await pool.query("SELECT id FROM tasks WHERE id = $1", [id]);
    if (!task.rows.length) return res.status(404).json({ error: "Задачу не знайдено" });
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

app.listen(PORT, () => console.log(`Server is running on port ${PORT}`));
