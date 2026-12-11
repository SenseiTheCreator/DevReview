const path = require("path");
const fs = require("fs");
const express = require("express");
const { Pool } = require("pg");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

const app = express();
const root = path.resolve(__dirname, "..");
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 8000 });
const columns = 'id, title, description, category, status, pr_url AS "prUrl"';
const categories = ["Frontend", "Backend", "JavaScript", "QA", "DevOps"];
app.use(express.json({ limit: "20kb" }));

app.get("/api/health", async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok" });
});

app.get("/api/tasks", async (req, res) => {
  const result = await pool.query(`SELECT ${columns} FROM tasks ORDER BY id`);
  res.json(result.rows);
});

app.param("id", (req, res, next, id) => {
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) {
    return res.status(400).json({ error: "Некоректний номер задачі." });
  }
  next();
});

app.get("/api/tasks/:id", async (req, res) => {
  const result = await pool.query(`SELECT ${columns} FROM tasks WHERE id = $1`, [req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: "Задачу не знайдено." });
  res.json(result.rows[0]);
});

app.post("/api/tasks", async (req, res) => {
  const { title, description, category } = req.body || {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 120 ||
      typeof description !== "string" || !description.trim() || description.trim().length > 2000 ||
      !categories.includes(category)) {
    return res.status(400).json({ error: "Перевір назву, опис і напрям задачі." });
  }
  const result = await pool.query(
    `INSERT INTO tasks (title, description, category) VALUES ($1, $2, $3) RETURNING ${columns}`,
    [title.trim(), description.trim(), category]
  );
  res.status(201).json(result.rows[0]);
});

app.patch("/api/tasks/:id", async (req, res) => {
  const { status, prUrl } = req.body || {};
  if (!["in-progress", "in-review"].includes(status)) {
    return res.status(400).json({ error: "Невідомий перехід статусу." });
  }
  const review = status === "in-review";
  const validPr = /^https:\/\/github\.com\/(?!\.{1,2}\/)[\w.-]+\/(?!\.{1,2}\/)[\w.-]+\/pull\/[1-9]\d*$/;
  if (review && (typeof prUrl !== "string" || !validPr.test(prUrl))) {
    return res.status(400).json({ error: "Потрібне посилання на GitHub pull request." });
  }
  const result = await pool.query(
    `UPDATE tasks SET status = $1, pr_url = $2 WHERE id = $3 AND status = $4 RETURNING ${columns}`,
    [status, review ? prUrl : null, req.params.id, review ? "in-progress" : "todo"]
  );
  if (!result.rowCount) return res.status(409).json({ error: "Онови сторінку й перевір статус задачі." });
  res.json(result.rows[0]);
});

app.use("/assets", express.static(path.join(root, "assets")));
for (const page of ["index", "login", "createTask", "taskDetails"]) {
  app.get("/" + page + ".html", (req, res) => res.sendFile(path.join(root, page + ".html")));
}
app.get("/", (req, res) => res.sendFile(path.join(root, "index.html")));
app.use((error, req, res, next) => {
  console.error("Request failed:", error.code || error.name);
  res.status(error.status || 500).json({ error: "Не вдалося обробити запит." });
});

async function start() {
  if (!process.env.DATABASE_URL) throw new Error("Задай DATABASE_URL у server/.env або в Render.");
  await pool.query(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  const port = Number(process.env.PORT || 3100);
  app.listen(port, process.env.RENDER ? "0.0.0.0" : "127.0.0.1", () => console.log("DevReview listening on port", port));
}
start().catch(error => {
  console.error("Database startup failed:", error.code || error.message);
  process.exit(1);
});
