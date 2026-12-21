(() => {
  "use strict";

  const API = "/api";
  const $ = (id) => document.getElementById(id);
  const STATUS_LABEL = { pending: "Pending", in_progress: "In progress", completed: "Completed" };
  const PRIORITY_LABEL = { high: "High", medium: "Medium", low: "Low" };

  const el = {
    list: $("taskList"), empty: $("emptyState"), emptyTitle: $("emptyTitle"), emptyText: $("emptyText"),
    fStatus: $("filterStatus"), fPriority: $("filterPriority"), clear: $("clearFilters"),
    dlg: $("taskDialog"), form: $("taskForm"), dlgTitle: $("dialogTitle"), save: $("saveBtn"),
    title: $("fTitle"), desc: $("fDescription"), prio: $("fPriority"), status: $("fStatus"), due: $("fDue"), titleErr: $("titleError"),
    confirm: $("confirmDialog"), confirmText: $("confirmText"), toast: $("toast"),
  };
  let editingId = null;
  let toastTimer;

  /* ---------- helpers ---------- */
  function showToast(msg, isError = false) {
    el.toast.textContent = msg;
    el.toast.className = "toast" + (isError ? " error" : "");
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.toast.hidden = true), 3500);
  }

  async function api(path, options = {}) {
    let res;
    try {
      res = await fetch(API + path, {
        headers: options.body ? { "Content-Type": "application/json" } : undefined,
        ...options,
      });
    } catch {
      throw new Error("Cannot reach the server. Check your connection.");
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      let msg = data.detail;
      if (Array.isArray(msg)) msg = msg.map((e) => `${(e.loc || []).slice(1).join(".")}: ${e.msg}`).join("; ");
      throw new Error(msg || `Request failed (${res.status})`);
    }
    return data;
  }

  function node(tag, props = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const c of children) n.append(c);
    return n;   // text goes through append(), so user content is never parsed as HTML
  }

  const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const fmtDate = (iso) =>
    new Date(iso + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  /* ---------- data ---------- */
  async function refresh() {
    const params = new URLSearchParams();
    if (el.fStatus.value) params.set("status", el.fStatus.value);
    if (el.fPriority.value) params.set("priority", el.fPriority.value);
    const qs = params.toString() ? `?${params}` : "";
    el.clear.hidden = !qs;
    try {
      const [tasks, stats] = await Promise.all([api(`/tasks${qs}`), api("/stats")]);
      renderStats(stats);
      renderTasks(tasks, !!qs);
    } catch (e) {
      showToast(e.message, true);
      el.list.replaceChildren();
    } finally {
      el.list.setAttribute("aria-busy", "false");
    }
  }

  function renderStats(s) {
    $("statTotal").textContent = s.total;
    $("statPending").textContent = s.pending;
    $("statProgress").textContent = s.in_progress;
    $("statDone").textContent = s.completed;
  }

  function renderTasks(tasks, filtered) {
    el.empty.hidden = tasks.length > 0;
    if (!tasks.length) {
      el.emptyTitle.textContent = filtered ? "No matching tasks" : "No tasks yet";
      el.emptyText.textContent = filtered ? "Try changing or clearing the filters." : "Create your first task to get started.";
    }
    el.list.replaceChildren(...tasks.map(taskCard));
  }

  function taskCard(t) {
    const overdue = t.due_date && t.status !== "completed" && t.due_date < todayStr();
    const statusSel = node("select", { "aria-label": `Status of ${t.title}`, class: `status-${t.status}`,
      onchange: (e) => updateStatus(t.id, e.target.value) },
      ...Object.entries(STATUS_LABEL).map(([v, l]) => {
        const o = node("option", { value: v }, l);
        if (v === t.status) o.selected = true;
        return o;
      }));

    const meta = node("div", { class: "meta" },
      node("span", { class: `badge badge--${t.priority}` }, PRIORITY_LABEL[t.priority]));
    if (t.due_date) {
      meta.append(node("span", { class: "due" + (overdue ? " due--overdue" : "") },
        `${overdue ? "Overdue · " : "Due "}${fmtDate(t.due_date)}`));
    }

    return node("article", { class: `task task--${t.priority} task--${t.status}` },
      node("div", { class: "task__bar" }),
      node("div", {},
        node("h3", { class: "task__title" }, t.title),
        t.description ? node("p", { class: "task__desc" }, t.description) : "",
        meta),
      node("div", { class: "task__actions" },
        statusSel,
        node("div", { class: "row" },
          node("button", { class: "btn btn--ghost", type: "button", onclick: () => openDialog(t) }, "Edit"),
          node("button", { class: "btn btn--ghost", type: "button", onclick: () => askDelete(t) }, "Delete"))));
  }

  /* ---------- actions ---------- */
  async function updateStatus(id, status) {
    try {
      await api(`/tasks/${id}`, { method: "PUT", body: JSON.stringify({ status }) });
      showToast(`Marked as ${STATUS_LABEL[status].toLowerCase()}`);
    } catch (e) { showToast(e.message, true); }
    refresh();
  }

  function askDelete(t) {
    el.confirmText.textContent = `“${t.title}” will be permanently removed.`;
    el.confirm.returnValue = "";
    el.confirm.onclose = async () => {
      if (el.confirm.returnValue !== "ok") return;
      try {
        await api(`/tasks/${t.id}`, { method: "DELETE" });
        showToast("Task deleted");
      } catch (e) { showToast(e.message, true); }
      refresh();
    };
    el.confirm.showModal();
  }

  function openDialog(task = null) {
    editingId = task ? task.id : null;
    el.dlgTitle.textContent = task ? "Edit task" : "New task";
    el.title.value = task ? task.title : "";
    el.desc.value = task ? task.description : "";
    el.prio.value = task ? task.priority : "medium";
    el.status.value = task ? task.status : "pending";
    el.due.value = task && task.due_date ? task.due_date : "";
    el.title.classList.remove("invalid");
    el.titleErr.hidden = true;
    el.dlg.showModal();
    el.title.focus();
  }

  el.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = el.title.value.trim();
    if (!title) {
      el.title.classList.add("invalid");
      el.titleErr.hidden = false;
      el.title.focus();
      return;
    }
    const body = {
      title,
      description: el.desc.value.trim(),
      priority: el.prio.value,
      status: el.status.value,
      due_date: el.due.value || null,
    };
    el.save.disabled = true;
    try {
      await api(editingId ? `/tasks/${editingId}` : "/tasks", {
        method: editingId ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      el.dlg.close();
      showToast(editingId ? "Task updated" : "Task created");
      refresh();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      el.save.disabled = false;
    }
  });

  /* ---------- wiring ---------- */
  $("newTaskBtn").addEventListener("click", () => openDialog());
  $("closeDialog").addEventListener("click", () => el.dlg.close());
  $("cancelBtn").addEventListener("click", () => el.dlg.close());
  el.dlg.addEventListener("click", (e) => { if (e.target === el.dlg) el.dlg.close(); });  // backdrop click
  el.title.addEventListener("input", () => { el.title.classList.remove("invalid"); el.titleErr.hidden = true; });
  el.fStatus.addEventListener("change", refresh);
  el.fPriority.addEventListener("change", refresh);
  el.clear.addEventListener("click", () => { el.fStatus.value = ""; el.fPriority.value = ""; refresh(); });

  el.list.replaceChildren(...[1, 2, 3].map(() => node("div", { class: "skeleton" })));
  refresh();
})();
