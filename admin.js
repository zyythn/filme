const adminLoginCard = document.getElementById("adminLoginCard");
const adminDashboard = document.getElementById("adminDashboard");
const adminLoginForm = document.getElementById("adminLoginForm");
const adminLoginMessage = document.getElementById("adminLoginMessage");
const adminLogoutButton = document.getElementById("adminLogoutButton");
const templateForm = document.getElementById("templateForm");
const packageForm = document.getElementById("packageForm");
const settingsForm = document.getElementById("settingsForm");
const templateList = document.getElementById("templateList");
const packageList = document.getElementById("packageList");
const sessionHistoryList = document.getElementById("sessionHistoryList");
const paymentHistoryList = document.getElementById("paymentHistoryList");
const adminStats = document.getElementById("adminStats");

let adminState = null;

adminLoginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(adminLoginForm);
  const response = await fetch("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: formData.get("password") })
  });

  if (!response.ok) {
    adminLoginMessage.textContent = "Login failed. Check the admin password and try again.";
    return;
  }

  adminLoginMessage.textContent = "";
  await loadDashboard();
});

adminLogoutButton.addEventListener("click", async () => {
  await fetch("/api/admin/logout", { method: "POST" });
  adminDashboard.hidden = true;
  adminLoginCard.hidden = false;
});

templateForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const response = await fetch("/api/admin/templates", {
    method: "POST",
    body: new FormData(templateForm)
  });
  if (response.ok) {
    templateForm.reset();
    await loadDashboard();
  }
});

packageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(packageForm);
  const response = await fetch("/api/admin/packages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: formData.get("name"),
      quantity: Number(formData.get("quantity")),
      price: Number(formData.get("price")),
      description: formData.get("description")
    })
  });
  if (response.ok) {
    packageForm.reset();
    await loadDashboard();
  }
});

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(settingsForm);
  const response = await fetch("/api/admin/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      paymentProvider: formData.get("paymentProvider"),
      idleTimeoutSeconds: Number(formData.get("idleTimeoutSeconds")),
      downloadRetentionHours: Number(formData.get("downloadRetentionHours")),
      hotFolderPath: formData.get("hotFolderPath"),
      autoPrintEnabled: formData.get("autoPrintEnabled") === "on"
    })
  });
  if (response.ok) {
    await loadDashboard();
  }
});

document.addEventListener("click", async (event) => {
  const templateDelete = event.target.closest("[data-delete-template]");
  if (templateDelete) {
    await fetch(`/api/admin/templates/${templateDelete.dataset.deleteTemplate}`, { method: "DELETE" });
    await loadDashboard();
    return;
  }

  const packageDelete = event.target.closest("[data-delete-package]");
  if (packageDelete) {
    await fetch(`/api/admin/packages/${packageDelete.dataset.deletePackage}`, { method: "DELETE" });
    await loadDashboard();
  }
});

bootstrap();

async function bootstrap() {
  const loaded = await loadDashboard();
  if (!loaded) {
    adminLoginCard.hidden = false;
    adminDashboard.hidden = true;
  }
}

async function loadDashboard() {
  const response = await fetch("/api/admin/bootstrap");
  if (!response.ok) {
    return false;
  }

  adminState = await response.json();
  adminLoginCard.hidden = true;
  adminDashboard.hidden = false;
  renderDashboard();
  return true;
}

function renderDashboard() {
  adminStats.innerHTML = `
    <div class="admin-stat"><strong>${adminState.analytics.totalSessions}</strong><span>Total sessions</span></div>
    <div class="admin-stat"><strong>${adminState.analytics.completedSessions}</strong><span>Completed</span></div>
    <div class="admin-stat"><strong>${adminState.analytics.paidSessions}</strong><span>Paid</span></div>
    <div class="admin-stat"><strong>RM ${adminState.analytics.revenue}</strong><span>Revenue</span></div>
  `;

  templateList.innerHTML = adminState.templates
    .map(
      (template) => `
        <article class="admin-item">
          <div>
            <strong>${template.name}</strong>
            <p>${template.description || template.eventTitle || "No description"}</p>
          </div>
          <button class="ghost-button" type="button" data-delete-template="${template.id}">delete</button>
        </article>
      `
    )
    .join("");

  packageList.innerHTML = adminState.packages
    .map(
      (pkg) => `
        <article class="admin-item">
          <div>
            <strong>${pkg.name}</strong>
            <p>${pkg.quantity} piece · RM ${pkg.price}</p>
          </div>
          <button class="ghost-button" type="button" data-delete-package="${pkg.id}">delete</button>
        </article>
      `
    )
    .join("");

  sessionHistoryList.innerHTML = adminState.sessions
    .map(
      (session) => `
        <article class="admin-item">
          <div>
            <strong>${session.templateName}</strong>
            <p>${session.packageName} · ${session.status} · ${session.paymentStatus}</p>
          </div>
        </article>
      `
    )
    .join("");

  paymentHistoryList.innerHTML = adminState.payments
    .map(
      (payment) => `
        <article class="admin-item">
          <div>
            <strong>${payment.provider}</strong>
            <p>${payment.status} · RM ${payment.amount}</p>
          </div>
        </article>
      `
    )
    .join("");

  settingsForm.paymentProvider.value = adminState.settings.paymentProvider || "mock";
  settingsForm.idleTimeoutSeconds.value = adminState.settings.idleTimeoutSeconds || 90;
  settingsForm.downloadRetentionHours.value = adminState.settings.downloadRetentionHours || 24;
  settingsForm.hotFolderPath.value = adminState.settings.hotFolderPath || "";
  settingsForm.autoPrintEnabled.checked = Boolean(adminState.settings.autoPrintEnabled);
}
