const state = {
  requests: [],
  vehicles: [],
  logs: [],
  overview: {},
  vehicleStats: [],
  status: "",
};

const statusText = {
  pending: "待审批",
  approved: "已审批",
  dispatched: "已派车",
  completed: "已完成",
  rejected: "已驳回",
};

const vehicleStatusText = {
  available: "可用",
  busy: "占用",
  maintenance: "维保",
};

const actionText = {
  created: "提交",
  approved: "审批通过",
  rejected: "驳回",
  dispatched: "派车",
  completed: "归还",
};

const metricsConfig = [
  ["totalRequests", "申请总数"],
  ["pending", "待审批"],
  ["approved", "待派车"],
  ["dispatched", "已派车"],
  ["completed", "已完成"],
  ["availableCars", "可用车辆"],
];

const requestForm = document.querySelector("#requestForm");
const requestList = document.querySelector("#requestList");
const vehicleList = document.querySelector("#vehicleList");
const vehicleStatsEl = document.querySelector("#vehicleStats");
const vehicleAvailability = document.querySelector("#vehicleAvailability");
const auditList = document.querySelector("#auditList");
const metrics = document.querySelector("#metrics");
const statusFilter = document.querySelector("#statusFilter");
const toast = document.querySelector("#toast");

function safeSetHTML(el, html) {
  if (el && el.innerHTML !== undefined) {
    el.innerHTML = html;
  }
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

initDefaults();
bindEvents();
loadAll();

function initDefaults() {
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
  if (requestForm && requestForm.elements) {
    requestForm.elements.startAt.value = toInputTime(start);
    requestForm.elements.endAt.value = toInputTime(end);
  }
  updateAvailabilityHint();
}

function bindEvents() {
  const refreshBtn = document.querySelector("#refreshBtn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", loadAll);
  }
  if (statusFilter) {
    statusFilter.addEventListener("change", () => {
      state.status = statusFilter.value;
      loadRequests();
    });
  }
  if (requestForm && requestForm.elements && requestForm.elements.vehicleType) {
    requestForm.elements.vehicleType.addEventListener("change", updateAvailabilityHint);
  }
  if (requestForm) {
    requestForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const payload = Object.fromEntries(new FormData(requestForm).entries());
      await api("/api/requests", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      showToast("申请已提交");
      requestForm.reset();
      initDefaults();
      await loadAll();
    });
  }
}

async function loadAll() {
  await Promise.all([loadOverview(), loadRequests(), loadVehicles()]);
  updateAvailabilityHint();
}

async function loadOverview() {
  try {
    state.overview = await api("/api/overview") || {};
    state.vehicleStats = asArray(state.overview.vehicleStats);
    renderMetrics();
    renderVehicleStats();
  } catch (e) {
    console.warn("loadOverview failed:", e);
  }
}

async function loadRequests() {
  try {
    const suffix = state.status ? `?status=${encodeURIComponent(state.status)}` : "";
    const data = await api(`/api/requests${suffix}`) || {};
    state.requests = asArray(data.requests);
    state.logs = asArray(data.logs);
    renderRequests();
    renderAudit();
  } catch (e) {
    console.warn("loadRequests failed:", e);
  }
}

async function loadVehicles() {
  try {
    const data = await api("/api/vehicles") || {};
    state.vehicles = asArray(data.vehicles);
    if (data.stats && Array.isArray(data.stats)) {
      state.vehicleStats = data.stats;
      renderVehicleStats();
    }
    renderVehicles();
    renderRequests();
  } catch (e) {
    console.warn("loadVehicles failed:", e);
  }
}

function renderMetrics() {
  if (!metrics) return;
  metrics.innerHTML = metricsConfig
    .map(([key, label]) => {
      const value = state.overview?.[key] ?? 0;
      return `<article class="metric"><span>${label}</span><strong>${value}</strong></article>`;
    })
    .join("");
}

function renderVehicleStats() {
  if (!vehicleStatsEl) return;
  const stats = asArray(state.vehicleStats);
  if (!stats.length) {
    safeSetHTML(vehicleStatsEl, "");
    return;
  }
  const rows = stats
    .map((item) => {
      const type = item?.type ?? "未知";
      const available = Number(item?.available ?? 0);
      const busy = Number(item?.busy ?? 0);
      const maintenance = Number(item?.maintenance ?? 0);
      return `
        <div class="vehicle-stats-row">
          <span class="vtype">${escapeHTML(type)}</span>
          <span class="num available-num">${available}</span>
          <span class="num busy-num">${busy}</span>
          <span class="num maintenance-num">${maintenance}</span>
        </div>
      `;
    })
    .join("");
  safeSetHTML(vehicleStatsEl, `
    <div class="vehicle-stats-head">
      <span>车型</span>
      <span class="num available-num">可用</span>
      <span class="num busy-num">占用</span>
      <span class="num maintenance-num">维保</span>
    </div>
    ${rows}
  `);
}

function updateAvailabilityHint() {
  if (!vehicleAvailability || !requestForm?.elements?.vehicleType) return;
  const selectedType = requestForm.elements.vehicleType.value;
  if (!selectedType) {
    safeSetHTML(vehicleAvailability, "");
    return;
  }
  const stats = asArray(state.vehicleStats);
  const stat = stats.find((item) => item && item.type === selectedType);
  const available = stat ? Number(stat.available ?? 0) : 0;
  if (available === 0) {
    safeSetHTML(
      vehicleAvailability,
      `<div class="availability empty">当前所选「${escapeHTML(selectedType)}」可用车辆为 0，提交后需等待调度安排</div>`
    );
  } else {
    safeSetHTML(
      vehicleAvailability,
      `<div class="availability ok">当前「${escapeHTML(selectedType)}」可用 ${available} 辆</div>`
    );
  }
}

function renderRequests() {
  if (!requestList) return;
  const requests = asArray(state.requests);
  if (!requests.length) {
    safeSetHTML(requestList, `<div class="empty">当前没有申请</div>`);
    return;
  }

  requestList.innerHTML = requests
    .map((request) => {
      const vehicle = asArray(state.vehicles).find((item) => item && item.id === request.vehicleId);
      return `
        <article class="request-card">
          <div class="request-head">
            <div class="request-title">
              <strong>${escapeHTML(request.destination)}</strong>
              <span>${escapeHTML(request.requester)} · ${escapeHTML(request.department)} · ${escapeHTML(request.phone)}</span>
            </div>
            <span class="status ${escapeHTML(request.status)}">${statusText[request.status] || request.status}</span>
          </div>
          <div class="request-meta">
            <span class="meta">车型：${escapeHTML(request.vehicleType)}</span>
            <span class="meta">事由：${escapeHTML(request.purpose)}</span>
            <span class="meta">开始：${formatTime(request.startAt)}</span>
            <span class="meta">结束：${formatTime(request.endAt)}</span>
            <span class="meta">车辆：${vehicle ? `${escapeHTML(vehicle.plateNo)} ${escapeHTML(vehicle.driver)}` : "未派车"}</span>
            <span class="meta">编号：${escapeHTML(request.id)}</span>
            ${request.rejectReason ? `<span class="meta">驳回原因：${escapeHTML(request.rejectReason)}</span>` : ""}
          </div>
          <div class="request-actions">
            ${request.status === "pending" ? actionButton(request.id, "approve", "通过", "approve") : ""}
            ${request.status === "pending" || request.status === "approved" ? actionButton(request.id, "reject", "驳回", "reject") : ""}
            ${request.status === "approved" ? dispatchControl(request) : ""}
            ${request.status === "dispatched" ? actionButton(request.id, "return", "归还", "complete") : ""}
          </div>
        </article>
      `;
    })
    .join("");

  requestList.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => runAction(button.dataset.requestId, button.dataset.action));
  });
}

function actionButton(id, action, label, className) {
  return `<button class="action-btn ${className}" data-request-id="${id}" data-action="${action}">${label}</button>`;
}

function dispatchControl(request) {
  const options = asArray(state.vehicles)
    .filter((vehicle) => vehicle && vehicle.status === "available" && vehicle.type === request.vehicleType)
    .map((vehicle) => `<option value="${vehicle.id}">${escapeHTML(vehicle.plateNo)} · ${escapeHTML(vehicle.name)} · ${escapeHTML(vehicle.driver)}</option>`)
    .join("");
  if (!options) {
    return `<button class="action-btn" disabled>无可用${escapeHTML(request.vehicleType)}</button>`;
  }
  return `
    <select data-dispatch-for="${request.id}" aria-label="选择派车车辆">${options}</select>
    ${actionButton(request.id, "dispatch", "派车", "dispatch")}
  `;
}

async function runAction(requestId, action) {
  try {
    const payload = { actor: actorForAction(action), note: noteForAction(action) };
    if (action === "reject") {
      const reason = window.prompt("填写驳回原因", "时间或车辆资源暂不满足");
      if (!reason) return;
      payload.note = reason;
    }
    if (action === "dispatch") {
      const select = document.querySelector(`[data-dispatch-for="${requestId}"]`);
      payload.vehicleId = select?.value || "";
      payload.note = "按车型和时间完成派车";
    }

    await api(`/api/requests/${requestId}/${action}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    showToast(actionDoneText(action));
    await loadAll();
  } catch (e) {
    console.warn("runAction failed:", e);
  }
}

function renderVehicles() {
  if (!vehicleList) return;
  const vehicles = asArray(state.vehicles);
  if (!vehicles.length) {
    safeSetHTML(vehicleList, `<div class="empty">暂无车辆</div>`);
    return;
  }

  vehicleList.innerHTML = vehicles
    .map((vehicle) => `
      <article class="vehicle-card">
        <div class="vehicle-row">
          <strong>${escapeHTML(vehicle.plateNo)}</strong>
          <span class="vehicle-state ${escapeHTML(vehicle.status)}">${vehicleStatusText[vehicle.status] || vehicle.status}</span>
        </div>
        <span>${escapeHTML(vehicle.name)} · ${escapeHTML(vehicle.type)} · ${vehicle.seats}座</span>
        <span>司机：${escapeHTML(vehicle.driver)} · 里程：${Number(vehicle.mileage || 0).toLocaleString()} km</span>
        <div class="vehicle-actions">
          ${vehicle.status === "available" ? `<button class="action-btn" data-vehicle-id="${vehicle.id}" data-vehicle-action="maintenance">维保</button>` : ""}
          ${vehicle.status === "maintenance" ? `<button class="action-btn approve" data-vehicle-id="${vehicle.id}" data-vehicle-action="restore">解除维保</button>` : ""}
        </div>
      </article>
    `)
    .join("");

  vehicleList.querySelectorAll("[data-vehicle-action]").forEach((button) => {
    button.addEventListener("click", () => runVehicleAction(button.dataset.vehicleId, button.dataset.vehicleAction));
  });
}

async function runVehicleAction(vehicleId, action) {
  try {
    await api(`/api/vehicles/${vehicleId}/${action}`, {
      method: "POST",
      body: JSON.stringify({ actor: "调度员", note: action === "maintenance" ? "车辆进入维保" : "车辆解除维保" }),
    });
    showToast(action === "maintenance" ? "已标记为维保" : "已解除维保");
    await loadAll();
  } catch (e) {
    console.warn("runVehicleAction failed:", e);
  }
}

function renderAudit() {
  if (!auditList) return;
  const logs = [...asArray(state.logs)].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 18);
  if (!logs.length) {
    safeSetHTML(auditList, `<div class="empty">暂无记录</div>`);
    return;
  }

  auditList.innerHTML = logs
    .map((log) => `
      <article class="audit-item">
        <strong>${escapeHTML(actionText[log.action] || log.action)} · ${escapeHTML(log.actor)}</strong>
        <span>${escapeHTML(log.requestId)} · ${formatDateTime(log.createdAt)}</span>
        <span>${escapeHTML(log.note)}</span>
      </article>
    `)
    .join("");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    showToast(data.error || "请求失败");
    throw new Error(data.error || "request failed");
  }
  return data;
}

function actorForAction(action) {
  return {
    approve: "车队主管",
    reject: "审批人",
    dispatch: "调度员",
    return: "调度员",
  }[action] || "系统";
}

function noteForAction(action) {
  return {
    approve: "确认申请信息后通过",
    reject: "申请不符合当前调度安排",
    dispatch: "完成车辆调度",
    return: "车辆已归还并释放",
  }[action] || "";
}

function actionDoneText(action) {
  return {
    approve: "已审批通过",
    reject: "已驳回",
    dispatch: "已派车",
    return: "已归还",
  }[action] || "操作完成";
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function toInputTime(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatTime(value) {
  return value.replace("T", " ");
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
