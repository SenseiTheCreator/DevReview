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

  const id = document.createElement("span");
  id.className = "task-id";
  id.textContent = `DEV-${task.id}`;

  const title = document.createElement("h3");
  title.textContent = task.title;

  const category = document.createElement("span");
  category.className = "task-tag";
  category.textContent = task.category;

  card.append(id, title, category);
  return card;
}

function showSavedTasks() {
  const board = document.querySelector(".task-board");

  if (!board) return;

  const todoColumn = document.getElementById("todo");
  const totalTasks = document.getElementById("totalTasks");

  try {
    const tasks = getTasks();

    for (const task of tasks) {
      todoColumn.append(createTaskCard(task));
    }

    totalTasks.textContent = board.querySelectorAll(".task-card").length;
  } catch (error) {
    console.error("Не вдалося завантажити збережені задачі", error);
    const message = document.createElement("p");
    message.textContent = "Не вдалося завантажити збережені задачі з цього браузера.";
    board.before(message);
  }
}

setupCreateTaskForm();
showSavedTasks();