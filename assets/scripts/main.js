const API_URL = location.hostname === "senseithecreator.github.io" || location.protocol === "file:"
  ? ""
  : ["localhost", "127.0.0.1"].includes(location.hostname)
    ? location.port === "5500" ? location.protocol + "//" + location.hostname + ":3000" : location.origin
    : location.origin;

const demoTasks = [
  {
    "id": 101,
    "status": "todo",
    "title": "Додати фільтрацію товарів за ціною",
    "category": "Frontend",
    "description": "Додай вибір мінімальної та максимальної ціни й підказку для порожнього результату."
  },
  {
    "id": 102,
    "status": "in-progress",
    "title": "Зверстати форму входу",
    "category": "Frontend",
    "description": "Створи адаптивну форму з полями електронної пошти й пароля."
  },
  {
    "id": 103,
    "mentorComment": "Перевір, що форма показує помилку, якщо поле містить лише пробіли.",
    "status": "in-review",
    "title": "Додати перевірку даних форми",
    "category": "JavaScript",
    "description": "Додай перевірку назви й опису у формі створення задачі. Якщо поле містить лише пробіли, покажи повідомлення та збережи введені дані."
  },
  {
    "id": 104,
    "status": "done",
    "title": "Налаштувати публікацію на GitHub Pages",
    "category": "DevOps",
    "description": "Налаштуй публікацію дошки з гілки main і перевір підключення стилів."
  }
];

// GitHub Pages працює локально до розгортання API на Render.
function demoRequest(id, method, data) {
  const key = "devreview.tasks";
  const saved = JSON.parse(localStorage.getItem(key) || "[]");
  const tasks = new Map(demoTasks.map(task => [task.id, task]));
  for (const task of saved) tasks.set(task.id, task);

  if (method === "GET" && !id) return [...tasks.values()];
  let task = tasks.get(id);
  if (method === "POST") {
    task = { ...data, id: Math.max(...tasks.keys()) + 1, status: "todo" };
  } else if (!task) {
    throw new Error("Задачу не знайдено.");
  } else if (method === "GET") {
    return task;
  } else {
    const expected = data.decision ? "in-review" : data.status === "in-review" ? "in-progress" : "todo";
    if (task.status !== expected) throw new Error("Онови сторінку, статус уже змінився.");
    task = { ...task };
    if (data.decision) {
      task.status = data.decision === "approved" ? "done" : "in-progress";
      task.mentorComment = data.comment;
    } else {
      Object.assign(task, data);
    }
  }
  localStorage.setItem(key, JSON.stringify([...saved.filter(item => item.id !== task.id), task]));
  return task;
}

let viewer = null;

async function request(url, method = "GET", data) {
  let response;
  try {
    response = await fetch(API_URL + url, {
      method,
      credentials: "include",
      headers: data ? { "Content-Type": "application/json" } : {},
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(70000),
    });
  } catch {
    throw new Error("Немає зв’язку із сервером. Перевір підключення й спробуй ще раз.");
  }
  const result = await response.json().catch(() => null);
  if (response.status === 401 && !document.getElementById("loginForm")) {
    location.replace("login.html?next=" + encodeURIComponent(location.pathname.split("/").pop() + location.search));
  }
  if (!response.ok || !result)
    throw new Error(Object.values(result?.fields ?? {})[0] || result?.error || "Помилка сервера.");
  return result;
}

function requestTasks(id, method = "GET", data) {
  if (!API_URL) return demoRequest(id, method, data);
  return request(id ? "/api/tasks/" + id : "/api/tasks", method, data);
}

function setupLogin(form) {
  const button = form.querySelector("button");
  const toggle = document.getElementById("authToggle");
  const note = document.getElementById("authMessage");
  const description = document.querySelector(".auth-description");
  const title = document.getElementById("login-title");
  if (!API_URL) {
    description.textContent = "Це локальна демоверсія. Облікові записи доступні у серверній версії.";
    form.hidden = true;
    toggle.hidden = true;
    return;
  }
  let register = false;
  button.disabled = false;
  toggle.onclick = () => {
    register = !register;
    title.textContent = register ? "Створити акаунт" : "Вхід у DevReview";
    document.title = title.textContent + " — DevReview";
    description.textContent = register
      ? "Нові користувачі отримують роль стажера. Пароль має містити від 8 до 128 символів."
      : "Увійди до свого облікового запису стажера або ментора.";
    button.textContent = register ? "Зареєструватися" : "Увійти";
    toggle.textContent = register ? "Уже є акаунт? Увійти" : "Створити акаунт стажера";
    form.elements.password.autocomplete = register ? "new-password" : "current-password";
    form.elements.password.value = "";
    note.textContent = "";
  };

  form.onsubmit = async event => {
    event.preventDefault();
    button.disabled = toggle.disabled = true;
    note.textContent = register ? "Створюємо акаунт…" : "Входимо…";
    try {
      const user = await request(register ? "/api/register" : "/api/login", "POST",
        Object.fromEntries(new FormData(form)));
      const next = new URLSearchParams(location.search).get("next");
      const allowed = /^taskDetails\.html\?id=\d+$/.test(next) ||
        (next === "createTask.html" && user.role === "mentor");
      form.reset();
      location.replace(allowed ? next : "index.html");
    } catch (error) {
      note.textContent = error.message;
      button.disabled = toggle.disabled = false;
    }
  };
}

async function initPage() {
  const login = document.getElementById("loginForm");
  if (login) return setupLogin(login);
  const create = document.getElementById("createTaskForm");
  const link = document.querySelector(".board-heading a");
  if (API_URL) {
    try {
      viewer = await request("/api/me");
    } catch (error) {
      const note = document.getElementById("boardMessage") || document.getElementById("taskMessage")
        || document.getElementById("taskFormMessage");
      note.hidden = false;
      note.textContent = error.message;
      return;
    }
    if (create && viewer.role !== "mentor") return location.replace("index.html");
    const account = document.getElementById("account");
    if (account) {
      const role = viewer.role === "mentor" ? "Ментор" : "Стажер";
      account.querySelector("span").textContent = role + " · " + viewer.email;
      const logout = account.querySelector("button");
      logout.onclick = async () => {
        logout.disabled = true;
        try {
          await request("/api/logout", "POST", {});
          location.replace("login.html");
        } catch (error) {
          document.getElementById("boardMessage").textContent = error.message;
          logout.disabled = false;
        }
      };
      account.hidden = false;
      document.getElementById("loginLink").hidden = true;
    }
  }
  if (link) link.hidden = Boolean(API_URL && viewer.role !== "mentor");
  setupCreateTaskForm();
  showSavedTasks();
  showTaskDetails();
}

function setupCreateTaskForm() {
  const form = document.getElementById("createTaskForm");
  if (!form) return;

  const message = document.getElementById("taskFormMessage");
  const button = form.querySelector('button[type="submit"]');
  button.disabled = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    data.title = data.title.trim();
    data.description = data.description.trim();
    message.hidden = false;
    if (!data.title || !data.description) {
      message.textContent = "Введи назву й опис задачі. Поле містить лише пробіли.";
      form.elements[!data.title ? "title" : "description"].focus();
      return;
    }

    button.disabled = true;
    message.textContent = "Зберігаємо задачу…";
    try {
      await requestTasks(null, "POST", data);
      form.reset();
      window.location.href = "index.html#todo";
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

function createTaskCard(task) {
  const card = document.createElement("article");
  card.className = "task-card";
  card.dataset.taskId = task.id;

  const id = document.createElement("span");
  id.className = "task-id";
  id.textContent = `DEV-${task.id}`;

  const title = document.createElement("h3");
  const link = document.createElement("a");
  link.className = "task-card-link";
  link.href = `taskDetails.html?id=${task.id}`;
  link.textContent = task.title;
  title.append(link);

  const category = document.createElement("span");
  category.className = "task-tag";
  category.textContent = task.category;

  card.append(id, title, category);
  if (task.mentorComment) {
    const review = document.getElementById("reviewTemplate").content.cloneNode(true);
    review.querySelector("p").textContent = task.mentorComment;
    card.append(review);
  }
  return card;
}

async function showSavedTasks() {
  const board = document.querySelector(".task-board");
  if (!board) return;
  const message = document.getElementById("boardMessage");
  message.textContent = "Завантажуємо задачі…";
  try {
    const tasks = await requestTasks();
    board.querySelectorAll(".task-card").forEach(card => card.remove());
    for (const task of tasks) {
      document.getElementById(task.status).append(createTaskCard(task));
    }
    document.getElementById("totalTasks").textContent = tasks.length;
    document.getElementById("reviewCount").textContent = tasks.filter(task => task.status === "in-review").length;
    document.getElementById("doneCount").textContent = tasks.filter(task => task.status === "done").length;
    message.textContent = API_URL ? "" : "Деморежим. Зміни зберігаються в цьому браузері.";
    if (!tasks.length) message.textContent = "Задач поки немає. Створи першу задачу.";
    const column = document.getElementById(location.hash.slice(1));
    if (column?.classList.contains("board-column")) column.scrollIntoView();
  } catch (error) {
    message.textContent = error.message;
  }
}

const statusLabels = {
  todo: "До виконання",
  "in-progress": "У роботі",
  "in-review": "На рев’ю",
  done: "Виконано"
};

function getPullRequestUrl(value) {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/([1-9]\d*)\/?(?:[?#][^\s]*)?$/i.exec(value.trim());
  if (!match || [".", ".."].includes(match[1]) || [".", ".."].includes(match[2])) return "";
  return `https://github.com/${match[1]}/${match[2]}/pull/${match[3]}`;
}

async function moveTask(task, changes, button) {
  const message = document.getElementById("taskMessage");
  button.disabled = true;
  message.textContent = "Зберігаємо зміни…";
  try {
    const result = await requestTasks(task.id, "PATCH", changes);
    window.location.href = `index.html#${result.status}`;
  } catch (error) {
    message.textContent = error.message;
    button.disabled = false;
  }
}

async function showTaskDetails() {
  const content = document.getElementById("taskContent");
  if (!content) return;
  const message = document.getElementById("taskMessage");
  const id = Number(new URLSearchParams(window.location.search).get("id"));
  content.hidden = true;
  if (!Number.isInteger(id) || id <= 0) {
    message.textContent = "Задачу не знайдено. Обери її на дошці.";
    return;
  }
  message.textContent = "Завантажуємо задачу…";
  let task;
  try {
    task = await requestTasks(id);
  } catch (error) {
    message.textContent = error.message;
    return;
  }
  message.textContent = "";
  document.title = `DEV-${task.id} — ${task.title} — DevReview`;
  document.getElementById("backToBoard").href = `index.html#${task.status}`;
  content.querySelector(".task-id").textContent = `DEV-${task.id}`;
  content.querySelector("h1").textContent = task.title;
  content.querySelector(".task-status").textContent = statusLabels[task.status];
  content.querySelector(".task-tag").textContent = task.category;
  document.getElementById("taskDescription").textContent = task.description;
  document.getElementById("validationCriteria").hidden = task.id !== 103;
  const feedback = content.querySelector(".mentor-feedback");
  feedback.hidden = !task.mentorComment;
  feedback.querySelector("p").textContent = task.mentorComment || "";
  document.getElementById("emptyFeedback").hidden = Boolean(task.mentorComment);

  const intern = !API_URL || viewer.role === "intern";
  const canSubmit = intern && (!task.assigneeId || task.assigneeId === viewer?.id);
  if (task.status === "in-progress" && intern && !canSubmit)
    message.textContent = "Задачу виконує інший стажер.";
  const start = document.getElementById("startTask");
  document.getElementById("startTaskAction").hidden = !intern || task.status !== "todo";
  start.disabled = false;
  start.onclick = () => moveTask(task, { status: "in-progress" }, start);

  const savedUrl = getPullRequestUrl(task.prUrl || "");
  const link = document.getElementById("prLink");
  link.hidden = !savedUrl;
  if (savedUrl) link.href = savedUrl;
  document.getElementById("emptyPr").hidden = Boolean(savedUrl) || (canSubmit && task.status === "in-progress");
  const form = document.getElementById("prForm");
  form.parentElement.hidden = !canSubmit || task.status !== "in-progress";
  const input = document.getElementById("prUrl");
  const prButton = form.querySelector("button");
  prButton.disabled = false;
  input.value = savedUrl;
  input.oninput = () => input.setCustomValidity("");
  form.onsubmit = (event) => {
    event.preventDefault();
    const prUrl = getPullRequestUrl(input.value);
    if (!prUrl) {
      input.setCustomValidity("Введи посилання виду https://github.com/owner/repo/pull/123");
      input.reportValidity();
      return;
    }
    moveTask(task, { status: "in-review", prUrl }, prButton);
  };

  const review = document.getElementById("mentorReviewForm");
  const reviewButton = review.querySelector("button");
  review.parentElement.hidden = (API_URL && viewer.role !== "mentor") || task.status !== "in-review";
  reviewButton.disabled = false;
  review.onsubmit = (event) => {
    event.preventDefault();
    const { decision, comment } = Object.fromEntries(new FormData(review));
    if (decision === "changes_requested" && !comment.trim()) {
      message.textContent = "Напиши, що потрібно доопрацювати.";
      review.elements.comment.focus();
      return;
    }
    moveTask(task, { decision, comment: comment.trim() }, reviewButton);
  };
  content.hidden = false;
}

initPage();

window.addEventListener("pageshow", event => {
  if (event.persisted) location.reload();
});
