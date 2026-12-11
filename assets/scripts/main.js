const TASKS_KEY = "devreview.tasks";

function getTasks() {
  const savedTasks = localStorage.getItem(TASKS_KEY);
  return savedTasks ? JSON.parse(savedTasks) : [];
}

function setupCreateTaskForm() {
  const form = document.getElementById("createTaskForm");

  if (!form) return;

  const titleInput = document.getElementById("taskTitle");
  const categorySelect = document.getElementById("taskCategory");
  const descriptionInput = document.getElementById("taskDescription");
  const message = document.getElementById("taskFormMessage");
  const submitButton = form.querySelector('button[type="submit"]');

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const title = titleInput.value.trim();
    const description = descriptionInput.value.trim();

    if (!title || !description) {
      message.textContent = "Введи назву й опис задачі. Поле містить лише пробіли.";
      message.hidden = false;
      const emptyField = !title ? titleInput : descriptionInput;
      emptyField.focus();
      return;
    }

    try {
      const tasks = getTasks();

      const lastId = tasks.reduce((max, task) => Math.max(max, task.id), 104);

      const newTask = {
        id: lastId + 1,
        title,
        category: categorySelect.value,
        description,
        status: "todo"
      };

      tasks.push(newTask);
      localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
    } catch (error) {
      console.error("Не вдалося зберегти задачу", error);
      message.textContent = "Не вдалося зберегти задачу в цьому браузері.";
      message.hidden = false;
      return;
    }

    window.location.href = "index.html#todo";
  });

  submitButton.disabled = false;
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
  return card;
}

function showSavedTasks() {
  const board = document.querySelector(".task-board");

  if (!board) return;

  const totalTasks = document.getElementById("totalTasks");

  try {
    const tasks = getTasks();

    for (const task of tasks) {
      const column = document.getElementById(task.status);
      const card = board.querySelector(`[data-task-id="${task.id}"]`) || createTaskCard(task);
      column.append(card);
    }

    document.getElementById("reviewCount").textContent = board.querySelectorAll("#in-review .task-card").length;
    totalTasks.textContent = board.querySelectorAll(".task-card").length;
  } catch (error) {
    console.error("Не вдалося завантажити збережені задачі", error);
    const message = document.createElement("p");
    message.textContent = "Не вдалося завантажити збережені задачі з цього браузера.";
    board.before(message);
  }
}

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

function moveTask(task, nextStatus, changes = {}) {
  const tasks = getTasks();
  const storedTask = tasks.find(item => item.id === task.id);
  const current = storedTask || demoTasks.find(item => item.id === task.id);
  if (!current || current.status !== task.status) {
    window.location.reload();
    return;
  }
  const updated = { ...current, ...changes, status: nextStatus };
  if (storedTask) Object.assign(storedTask, updated);
  else tasks.push(updated);
  localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
  window.location.href = `index.html#${nextStatus}`;
}

function showTaskDetails() {
  const content = document.getElementById("taskContent");
  if (!content) return;

  const message = document.getElementById("taskMessage");
  const id = Number(new URLSearchParams(window.location.search).get("id"));
  let task;
  try {
    task = getTasks().find(item => item.id === id) || demoTasks.find(item => item.id === id);
  } catch (error) {
    console.error(error);
    message.textContent = "Не вдалося прочитати збережені задачі.";
    return;
  }
  if (!task) {
    message.textContent = "Задачу не знайдено. Обери її на дошці.";
    return;
  }

  document.title = `DEV-${task.id} — ${task.title} — DevReview`;
  document.getElementById("backToBoard").href = `index.html#${task.status}`;
  content.querySelector(".task-id").textContent = `DEV-${task.id}`;
  content.querySelector("h1").textContent = task.title;
  content.querySelector(".task-status").textContent = statusLabels[task.status];
  content.querySelector(".task-tag").textContent = task.category;
  document.getElementById("taskDescription").textContent = task.description;
  document.getElementById("validationCriteria").hidden = task.id !== 103;
  content.querySelector(".mentor-feedback").hidden = task.id !== 103;
  document.getElementById("emptyFeedback").hidden = task.id === 103;
  const startAction = document.getElementById("startTaskAction");
  startAction.hidden = task.status !== "todo";
  document.getElementById("startTask").onclick = () => {
    try {
      moveTask(task, "in-progress");
    } catch (error) {
      console.error(error);
      message.textContent = "Не вдалося зберегти статус задачі. Спробуй ще раз.";
      return;
    }

  };
  const savedUrl = getPullRequestUrl(task.prUrl || "");
  const link = document.getElementById("prLink");
  link.hidden = !savedUrl;
  if (savedUrl) link.href = savedUrl;
  document.getElementById("emptyPr").hidden = Boolean(savedUrl) || task.status === "in-progress";
  const form = document.getElementById("prForm");
  form.parentElement.hidden = task.status !== "in-progress";
  const input = document.getElementById("prUrl");
  input.oninput = () => input.setCustomValidity("");
  form.onsubmit = (event) => {
    event.preventDefault();
    const prUrl = getPullRequestUrl(input.value);
    if (!prUrl) {
      input.setCustomValidity("Введи посилання виду https://github.com/owner/repo/pull/123");
      input.reportValidity();
      return;
    }
    try {
      moveTask(task, "in-review", { prUrl });
    } catch (error) {
      console.error(error);
      message.textContent = "Не вдалося зберегти посилання. Спробуй ще раз.";
    }
  };
  content.hidden = false;
}

showTaskDetails();
setupCreateTaskForm();
showSavedTasks();

window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    showSavedTasks();
    showTaskDetails();
  }
});
