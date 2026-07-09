const screens = [...document.querySelectorAll(".screen")];
const camera = document.getElementById("camera");
const templateTray = document.getElementById("templateTray");
const packageOptions = document.getElementById("packageOptions");
const selectionLabel = document.getElementById("selectionLabel");
const homeStartButton = document.getElementById("homeStartButton");
const paymentStartButton = document.getElementById("paymentStartButton");
const switchCameraButton = document.getElementById("switchCameraButton");
const cancelSessionButton = document.getElementById("cancelSessionButton");
const countdownBadge = document.getElementById("countdownBadge");
const captureProgress = document.getElementById("captureProgress");
const captureStatus = document.getElementById("captureStatus");
const sessionMeta = document.getElementById("sessionMeta");
const amountLabel = document.getElementById("amountLabel");
const paymentSummary = document.getElementById("paymentSummary");
const paymentStatusLabel = document.getElementById("paymentStatusLabel");
const qrImage = document.getElementById("qrImage");
const paymentLinkButton = document.getElementById("paymentLinkButton");
const shotPreviewGrid = document.getElementById("shotPreviewGrid");
const confirmPreviewButton = document.getElementById("confirmPreviewButton");
const retakeButton = document.getElementById("retakeButton");
const stripCanvas = document.getElementById("stripCanvas");
const downloadQrImage = document.getElementById("downloadQrImage");
const downloadLinkLabel = document.getElementById("downloadLinkLabel");
const downloadButton = document.getElementById("downloadButton");
const restartButton = document.getElementById("restartButton");
const cameraMessage = document.getElementById("cameraMessage");
const captureCanvas = document.getElementById("captureCanvas");
const cameraDeviceSelect = document.getElementById("cameraDeviceSelect");

const PHOTO_COUNT = 4;
const DEFAULT_IDLE_TIMEOUT_MS = 90000;
const CAMERA_STORAGE_KEY = "filmera-camera-device-id";
const themes = [
  { id: "colour", label: "COLOUR", filter: "none" },
  { id: "mono", label: "MONO", filter: "grayscale(1) contrast(1.05)" },
  { id: "sepia", label: "SEPIA", filter: "sepia(0.82) saturate(0.9) contrast(0.95)" }
];

const state = {
  stream: null,
  templates: [],
  packages: [],
  settings: {},
  selectedTemplateId: "",
  selectedPackageId: "",
  selectedThemeId: "colour",
  cameraDevices: [],
  selectedCameraId: window.localStorage.getItem(CAMERA_STORAGE_KEY) || "",
  previewLoopId: 0,
  isCapturing: false,
  capturedShots: [],
  currentSession: null,
  currentPayment: null,
  paymentPollId: 0,
  idleTimerId: 0,
  downloadUrl: ""
};

bootstrap();

homeStartButton.addEventListener("click", () => showScreen("setup"));
paymentStartButton.addEventListener("click", createSessionAndShowPayment);
switchCameraButton.addEventListener("click", startCamera);
cameraDeviceSelect.addEventListener("change", async () => {
  state.selectedCameraId = cameraDeviceSelect.value;
  if (state.selectedCameraId) {
    window.localStorage.setItem(CAMERA_STORAGE_KEY, state.selectedCameraId);
  } else {
    window.localStorage.removeItem(CAMERA_STORAGE_KEY);
  }
  await startCamera();
});
cancelSessionButton.addEventListener("click", resetExperience);
retakeButton.addEventListener("click", startCaptureSession);
confirmPreviewButton.addEventListener("click", finalizeSession);
restartButton.addEventListener("click", resetExperience);
downloadButton.addEventListener("click", downloadStrip);

["pointerdown", "pointermove", "keydown", "touchstart"].forEach((eventName) => {
  document.addEventListener(eventName, scheduleIdleReset, { passive: true });
});

async function bootstrap() {
  await Promise.all([loadConfig(), startCamera()]);
  scheduleIdleReset();
}

async function loadConfig() {
  const response = await fetch("/api/public/config");
  const data = await response.json();
  state.templates = data.templates || [];
  state.packages = buildPackageOptions(data.packages || []);
  state.settings = data.settings || {};

  state.selectedTemplateId = state.templates[0]?.id || "";
  state.selectedPackageId = state.packages[0]?.id || "";

  renderTemplates();
  renderPackages();
  renderSelection();
  applyLiveTheme();
}

async function startCamera() {
  try {
    if (state.stream) {
      state.stream.getTracks().forEach((track) => track.stop());
    }

    state.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: state.selectedCameraId ? { exact: state.selectedCameraId } : undefined,
        facingMode: state.selectedCameraId ? undefined : "user",
        width: { ideal: 1080 },
        height: { ideal: 1440 }
      },
      audio: false
    });

    camera.srcObject = state.stream;
    cameraMessage.hidden = true;
    await camera.play();
    await refreshCameraDevices();
    startTemplatePreviewLoop();
  } catch (error) {
    cameraMessage.hidden = false;
    console.error("Camera access failed:", error);
  }
}

function renderTemplates() {
  templateTray.innerHTML = "";
  themes.forEach((theme) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "filter-card template-card";
    button.dataset.themeId = theme.id;
    button.classList.toggle("is-selected", theme.id === state.selectedThemeId);

    const canvas = document.createElement("canvas");
    canvas.className = "filter-preview";
    canvas.width = 180;
    canvas.height = 240;
    canvas.dataset.themeFilter = theme.filter;

    const label = document.createElement("strong");
    label.textContent = theme.label;

    const hint = document.createElement("span");
    hint.textContent = theme.label;

    button.append(canvas, label, hint);
    button.addEventListener("click", () => {
      state.selectedThemeId = theme.id;
      renderTemplates();
      renderSelection();
      applyLiveTheme();
    });

    templateTray.appendChild(button);
  });
}

function renderPackages() {
  packageOptions.innerHTML = "";

  const packageLabels = ["2PCS", "4PCS", "6PCS", "8PCS"];

  state.packages.forEach((pkg, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "shot-pill";
    button.classList.toggle("is-selected", pkg.id === state.selectedPackageId);
    button.textContent = packageLabels[index] || `${pkg.quantity}PCS`;
    button.addEventListener("click", () => {
      state.selectedPackageId = pkg.id;
      renderPackages();
      renderSelection();
    });
    packageOptions.appendChild(button);
  });
}

function renderSelection() {
  const theme = getSelectedTheme();
  const pkg = getSelectedPackage();
  selectionLabel.textContent = `${theme?.label || "COLOUR"} · ${pkg?.name || "Package"}`;
  amountLabel.textContent = `RM ${pkg?.price || 0}`;
  paymentSummary.textContent = `${theme?.label || "COLOUR"} · ${pkg?.name || "Package"}`;
}

async function createSessionAndShowPayment() {
  const template = getSelectedTemplate() || state.templates[0];
  const pkg = getSelectedPackage();
  if (!template || !pkg) {
    return;
  }

  paymentStartButton.disabled = true;
  paymentStatusLabel.textContent = "Creating secure payment session.";
  try {
    const response = await fetch("/api/public/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateId: template.id,
        packageId: pkg.id
      })
    });

    paymentStartButton.disabled = false;

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      paymentStatusLabel.textContent =
        errorData.error || "We couldn’t create the payment session. Please try again.";
      showScreen("payment");
      return;
    }

    const data = await response.json();
    state.currentSession = data.session;
    state.currentPayment = data.payment;
    qrImage.src = data.payment.qrImage;
    if (data.payment.checkoutUrl) {
      paymentLinkButton.href = data.payment.checkoutUrl;
      paymentLinkButton.hidden = false;
    } else {
      paymentLinkButton.href = "#";
      paymentLinkButton.hidden = true;
    }
    amountLabel.textContent = `RM ${data.payment.amount}`;
    paymentSummary.textContent = `${getSelectedTheme()?.label || "COLOUR"} · ${pkg.name}`;
    paymentStatusLabel.textContent = "Listening for payment confirmation.";

    showScreen("payment");
    startPaymentPolling();
  } catch (error) {
    paymentStartButton.disabled = false;
    paymentStatusLabel.textContent = "Connection problem while creating the payment session.";
    showScreen("payment");
    console.error("Payment session request failed:", error);
  }
}

function startPaymentPolling() {
  window.clearInterval(state.paymentPollId);
  state.paymentPollId = window.setInterval(async () => {
    if (!state.currentSession) {
      return;
    }

    const response = await fetch(`/api/public/sessions/${state.currentSession.id}/status`);
    if (!response.ok) {
      return;
    }

    const data = await response.json();
    state.currentSession = data.session;
    state.currentPayment = data.payment;
    paymentStatusLabel.textContent =
      data.payment?.status === "paid" ? "Payment verified. Opening the camera..." : "Listening for payment confirmation.";

    if (data.session?.paymentStatus === "paid") {
      window.clearInterval(state.paymentPollId);
      showScreen("success");
      window.setTimeout(() => {
        startCaptureSession();
      }, 1600);
    }
  }, 2500);
}

function clearActivePaymentUi() {
  paymentLinkButton.href = "#";
  paymentLinkButton.hidden = true;
}

async function startCaptureSession() {
  if (!state.currentSession || state.currentSession.paymentStatus !== "paid") {
    return;
  }

  state.isCapturing = true;
  state.capturedShots = [];
  renderCaptureProgress();
  showScreen("capture");

  for (let index = 0; index < PHOTO_COUNT; index += 1) {
    if (!state.isCapturing) {
      return;
    }

    captureStatus.textContent = `Shot ${index + 1} is up next. Smile for the camera.`;
    await playCountdown();
    if (!state.isCapturing) {
      return;
    }
    state.capturedShots.push(captureShot());
    renderCaptureProgress();
    await wait(400);
  }

  state.isCapturing = false;
  await savePhotos();
  renderShotPreview();
  showScreen("preview");
}

function renderCaptureProgress() {
  captureProgress.innerHTML = "";
  for (let index = 0; index < PHOTO_COUNT; index += 1) {
    const dot = document.createElement("div");
    dot.className = "progress-dot";
    if (index < state.capturedShots.length) {
      dot.classList.add("is-filled");
    }
    captureProgress.appendChild(dot);
  }
  sessionMeta.textContent = `${state.capturedShots.length} / ${PHOTO_COUNT} captured`;
}

async function playCountdown() {
  countdownBadge.hidden = false;
  for (let count = 3; count >= 1; count -= 1) {
    countdownBadge.textContent = count;
    await wait(700);
  }
  countdownBadge.textContent = "📸";
  await wait(300);
  countdownBadge.hidden = true;
}

function captureShot() {
  const width = camera.videoWidth || 720;
  const height = camera.videoHeight || 960;
  captureCanvas.width = width;
  captureCanvas.height = height;

  const context = captureCanvas.getContext("2d");
  drawVideoFrameWithTheme(context, width, height, getSelectedTheme()?.id || "colour");

  return captureCanvas.toDataURL("image/jpeg", 0.92);
}

async function savePhotos() {
  if (!state.currentSession) {
    return;
  }

  const response = await fetch(`/api/public/sessions/${state.currentSession.id}/photos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ photos: state.capturedShots })
  });

  if (response.ok) {
    const data = await response.json();
    state.currentSession = data.session;
  }
}

function renderShotPreview() {
  shotPreviewGrid.innerHTML = "";

  state.capturedShots.forEach((shot, index) => {
    const card = document.createElement("div");
    card.className = "preview-shot";

    const image = document.createElement("img");
    image.src = shot;
    image.alt = `Shot ${index + 1}`;

    const label = document.createElement("span");
    label.textContent = `shot ${index + 1}`;

    card.append(image, label);
    shotPreviewGrid.appendChild(card);
  });
}

async function finalizeSession() {
  drawStrip();

  const response = await fetch(`/api/public/sessions/${state.currentSession.id}/finalize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      stripImage: stripCanvas.toDataURL("image/png")
    })
  });

  if (!response.ok) {
    return;
  }

  const data = await response.json();
  state.currentSession = data.session;
  state.downloadUrl = data.downloadUrl;
  downloadLinkLabel.textContent = data.downloadUrl;
  downloadQrImage.src = buildInlineQr(data.downloadUrl);
  if (data.session?.printStatus === "queued") {
    downloadLinkLabel.textContent = `${data.downloadUrl} · print queued`;
  } else if (data.session?.printStatus === "not_configured") {
    downloadLinkLabel.textContent = `${data.downloadUrl} · hot folder not configured`;
  } else if (data.session?.printStatus === "error") {
    downloadLinkLabel.textContent = `${data.downloadUrl} · print queue error`;
  }
  showScreen("printing");
}

function drawStrip() {
  const context = stripCanvas.getContext("2d");
  const template = getSelectedTemplate();
  const theme = getSelectedTheme();
  const width = stripCanvas.width;
  const height = stripCanvas.height;
  const padding = 24;
  const gap = 18;
  const headerHeight = 120;
  const footerHeight = 90;
  const shotHeight = (height - headerHeight - footerHeight - padding * 2 - gap * (PHOTO_COUNT - 1)) / PHOTO_COUNT;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#fff9f1";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#231512";
  context.font = "700 22px Outfit";
  context.fillText(template?.logoText || "FILMERA", padding, 40);
  context.font = "18px Gaegu";
  context.fillText(template?.eventTitle || template?.name || "Filmera Event", padding, 72);
  if (template?.showDate) {
    context.fillText(new Date().toLocaleDateString(), padding, 98);
  }

  let y = padding + headerHeight;
  state.capturedShots.forEach((shot, index) => {
    const image = new Image();
    image.src = shot;
    const slotY = y;
    image.onload = () => {
      context.fillStyle = "#f0e1cf";
      context.fillRect(padding, slotY, width - padding * 2, shotHeight);
      context.save();
      context.filter = theme?.filter || "none";
      drawImageCover(context, image, padding, slotY, width - padding * 2, shotHeight);
      context.restore();

      if (template?.overlayImage) {
        const overlay = new Image();
        overlay.src = template.overlayImage;
        overlay.onload = () => {
          context.drawImage(overlay, padding, slotY, width - padding * 2, shotHeight);
        };
      }
    };

    context.fillStyle = "#241513";
    context.font = "14px Outfit";
    context.fillText(`shot ${index + 1}`, width - 86, slotY + shotHeight - 14);
    y += shotHeight + gap;
  });
}

function startTemplatePreviewLoop() {
  cancelAnimationFrame(state.previewLoopId);

  const loop = () => {
    if (camera.readyState >= 2) {
      document.querySelectorAll(".template-card canvas").forEach((canvas) => {
        drawTemplatePreview(canvas, canvas.dataset.themeFilter || "none");
      });
    }
    state.previewLoopId = requestAnimationFrame(loop);
  };

  state.previewLoopId = requestAnimationFrame(loop);
}

function drawTemplatePreview(canvas, filterValue) {
  const context = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const theme = themes.find((item) => item.filter === filterValue)?.id || "colour";
  drawVideoFrameWithTheme(context, width, height, theme);
}

function buildInlineQr(label) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 260">
      <rect width="260" height="260" rx="28" fill="#fffaf1"/>
      <rect x="22" y="22" width="216" height="216" rx="20" fill="#17100f"/>
      <rect x="36" y="36" width="60" height="60" rx="10" fill="#fffaf1"/>
      <rect x="164" y="36" width="60" height="60" rx="10" fill="#fffaf1"/>
      <rect x="36" y="164" width="60" height="60" rx="10" fill="#fffaf1"/>
      <rect x="48" y="48" width="36" height="36" rx="8" fill="#17100f"/>
      <rect x="176" y="48" width="36" height="36" rx="8" fill="#17100f"/>
      <rect x="48" y="176" width="36" height="36" rx="8" fill="#17100f"/>
      <g fill="#fffaf1">
        <rect x="112" y="110" width="12" height="12" rx="4"/>
        <rect x="132" y="110" width="12" height="12" rx="4"/>
        <rect x="152" y="110" width="12" height="12" rx="4"/>
        <rect x="112" y="130" width="12" height="12" rx="4"/>
        <rect x="132" y="130" width="12" height="12" rx="4"/>
        <rect x="172" y="130" width="12" height="12" rx="4"/>
        <rect x="92" y="150" width="12" height="12" rx="4"/>
        <rect x="112" y="150" width="12" height="12" rx="4"/>
        <rect x="152" y="150" width="12" height="12" rx="4"/>
        <rect x="172" y="150" width="12" height="12" rx="4"/>
        <rect x="92" y="170" width="12" height="12" rx="4"/>
        <rect x="132" y="170" width="12" height="12" rx="4"/>
        <rect x="152" y="170" width="12" height="12" rx="4"/>
        <rect x="172" y="170" width="12" height="12" rx="4"/>
      </g>
      <text x="130" y="248" text-anchor="middle" font-size="12" font-family="Arial, sans-serif" fill="#17100f">${String(label).slice(0, 30)}</text>
    </svg>
  `;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function downloadStrip() {
  const link = document.createElement("a");
  link.download = "filmera-photostrip.png";
  link.href = stripCanvas.toDataURL("image/png");
  link.click();
}

function resetExperience() {
  state.isCapturing = false;
  state.capturedShots = [];
  state.currentSession = null;
  state.currentPayment = null;
  clearActivePaymentUi();
  state.downloadUrl = "";
  window.clearInterval(state.paymentPollId);
  renderCaptureProgress();
  showScreen("home");
  scheduleIdleReset();
}

function scheduleIdleReset() {
  window.clearTimeout(state.idleTimerId);
  const timeout = Number(state.settings.idleTimeoutSeconds || DEFAULT_IDLE_TIMEOUT_MS / 1000) * 1000;
  state.idleTimerId = window.setTimeout(() => {
    if (state.settings.kioskMode !== false) {
      resetExperience();
    }
  }, timeout);
}

function showScreen(name) {
  screens.forEach((screen) => {
    screen.classList.toggle("is-active", screen.dataset.screen === name);
  });
}

function getSelectedTemplate() {
  return state.templates.find((item) => item.id === state.selectedTemplateId) || null;
}

function getSelectedPackage() {
  return state.packages.find((item) => item.id === state.selectedPackageId) || null;
}

function getSelectedTheme() {
  return themes.find((item) => item.id === state.selectedThemeId) || themes[0];
}

function applyLiveTheme() {
  camera.style.filter = getSelectedTheme()?.filter || "none";
}

function buildPackageOptions(packages) {
  const defaults = [
    { id: "pkg-2", name: "Solo Strip", quantity: 2, price: 15, description: "2 piece print" },
    { id: "pkg-4", name: "Twin Strip", quantity: 4, price: 20, description: "4 piece print" },
    { id: "pkg-6", name: "Party Strip", quantity: 6, price: 25, description: "6 piece print" },
    { id: "pkg-8", name: "Full Strip", quantity: 8, price: 30, description: "8 piece print" }
  ];

  return defaults.map((fallback) => {
    const existing = packages.find((item) => Number(item.quantity) === fallback.quantity);
    return existing || fallback;
  });
}

async function refreshCameraDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return;
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  state.cameraDevices = devices.filter((device) => device.kind === "videoinput");

  if (!state.cameraDevices.some((device) => device.deviceId === state.selectedCameraId)) {
    state.selectedCameraId = state.cameraDevices[0]?.deviceId || "";
    if (state.selectedCameraId) {
      window.localStorage.setItem(CAMERA_STORAGE_KEY, state.selectedCameraId);
    }
  }

  renderCameraDeviceOptions();
}

function renderCameraDeviceOptions() {
  cameraDeviceSelect.innerHTML = "";

  if (!state.cameraDevices.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "camera source";
    cameraDeviceSelect.appendChild(option);
    return;
  }

  state.cameraDevices.forEach((device, index) => {
    const option = document.createElement("option");
    option.value = device.deviceId;
    option.textContent = device.label || `camera ${index + 1}`;
    option.selected = device.deviceId === state.selectedCameraId;
    cameraDeviceSelect.appendChild(option);
  });
}

function drawVideoFrameWithTheme(context, width, height, themeId) {
  context.clearRect(0, 0, width, height);
  context.save();
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(camera, 0, 0, width, height);
  context.restore();

  if (themeId === "colour") {
    return;
  }

  const frame = context.getImageData(0, 0, width, height);
  const { data } = frame;

  for (let index = 0; index < data.length; index += 4) {
    const red = data[index];
    const green = data[index + 1];
    const blue = data[index + 2];

    if (themeId === "mono") {
      const gray = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      data[index] = gray;
      data[index + 1] = gray;
      data[index + 2] = gray;
      continue;
    }

    if (themeId === "sepia") {
      data[index] = clampColor(red * 0.393 + green * 0.769 + blue * 0.189);
      data[index + 1] = clampColor(red * 0.349 + green * 0.686 + blue * 0.168);
      data[index + 2] = clampColor(red * 0.272 + green * 0.534 + blue * 0.131);
    }
  }

  context.putImageData(frame, 0, 0);
}

function clampColor(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function drawImageCover(context, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  const drawX = x + (width - drawWidth) / 2;
  const drawY = y + (height - drawHeight) / 2;
  context.drawImage(image, drawX, drawY, drawWidth, drawHeight);
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
