const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { app, pool } = require("./index");

test("Реєстрація, права доступу, повний цикл задачі й вихід", async t => {
  const db = await pool.connect();
  const originalQuery = pool.query;
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    server.close();
    pool.query = originalQuery;
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  });

  // Зміни існують тільки в межах тестової транзакції.
  await db.query("BEGIN");
  await db.query("CREATE TEMP TABLE tasks (LIKE public.tasks INCLUDING ALL) ON COMMIT DROP");
  await db.query("CREATE TEMP TABLE accounts (LIKE devreview.accounts INCLUDING ALL) ON COMMIT DROP");
  await db.query("CREATE TEMP TABLE sessions (LIKE devreview.sessions INCLUDING ALL) ON COMMIT DROP");
  await db.query("SET LOCAL search_path = pg_temp");
  pool.query = (sql, values) => db.query(sql.replaceAll("devreview.", "pg_temp."), values);
  const url = "http://127.0.0.1:" + server.address().port;
  const cookies = {};
  async function send(who, method, route, code, body) {
    const response = await fetch(url + "/api/" + route, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookies[who] || "" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, code, method + " " + route);
    const cookie = response.headers.get("set-cookie");
    if (cookie) cookies[who] = cookie.split(";")[0];
    return response.json();
  }

  const password = randomBytes(18).toString("hex");
  const email = "intern@example.test";
  await send("guest", "GET", "tasks", 401);
  await send("guest", "POST", "register", 400, { email, password: "a" });
  for (const who of ["intern", "other", "mentor"]) {
    const user = await send(who, "POST", "register", 201,
      { email: who + "@example.test", password, role: "mentor" });
    assert.equal(user.role, "intern");
    assert.equal(user.password_hash, undefined);
  }
  await send("guest", "POST", "register", 409, { email, password });
  await send("guest", "POST", "login", 401, { email, password: password + "!" });
  await send("intern", "POST", "login", 200, { email, password });
  await db.query("UPDATE pg_temp.accounts SET role='mentor' WHERE email='mentor@example.test'");
  assert.equal((await send("mentor", "GET", "me", 200)).role, "mentor");
  const data = { title: "Перевірка", category: "QA", description: "Перевір форму" };
  await send("intern", "POST", "tasks", 403, data);
  await send("mentor", "POST", "tasks", 400, { ...data, title: "  " });
  const task = await send("mentor", "POST", "tasks", 201, data);
  const route = "tasks/" + task.id;
  assert.equal((await send("intern", "GET", "tasks", 200)).length, 1);
  const start = { status: "in-progress" };
  const pr = { status: "in-review", prUrl: "https://github.com/demo/repo/pull/3" };
  const approve = { decision: "approved", comment: "Готово" };
  await send("mentor", "PATCH", route, 403, start);
  await send("intern", "PATCH", route, 409, pr);
  await send("intern", "PATCH", route, 200, start);
  await send("other", "PATCH", route, 403, pr);
  await send("intern", "PATCH", route, 400, { ...pr, prUrl: "invalid" });
  await send("intern", "PATCH", route, 200, pr);
  await send("intern", "PATCH", route, 403, approve);
  await send("mentor", "PATCH", route, 400, { decision: "changes_requested" });
  await send("mentor", "PATCH", route, 200, { decision: "changes_requested", comment: "Виправ" });
  await send("intern", "PATCH", route, 200, pr);
  await send("mentor", "PATCH", route, 200, approve);
  const done = await send("intern", "GET", route, 200);
  assert.equal(done.status, "done");
  assert.equal(done.prUrl, pr.prUrl);
  assert.equal(done.mentorComment, approve.comment);
  cookies.old = cookies.intern;
  await send("intern", "POST", "logout", 200, {});
  await send("old", "GET", "me", 401);
});
