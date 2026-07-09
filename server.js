const express = require("express");
const fs = require("fs/promises");
const path = require("path");
const multer = require("multer");
const { createStore } = require("./lib/store");
const { createAdminCookie, requireAdmin } = require("./lib/auth");
const { createPaymentForSession } = require("./lib/payments");
const { nowIso, uid, dataUrlToBuffer } = require("./lib/utils");

const app = express();
const store = createStore();
const upload = multer({ storage: multer.memoryStorage() });
const PORT = Number(process.env.PORT || 3000);
const APP_BASE_URL = process.env.APP_BASE_URL || `http://localhost:${PORT}`;

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));
app.use(express.static(process.cwd()));

app.get("/health", (req, res) => {
  res.json({ ok: true, now: nowIso() });
});

app.get("/api/public/config", async (req, res) => {
  const state = await store.getState();
  res.json({
    templates: state.templates,
    packages: state.packages,
    settings: {
      idleTimeoutSeconds: state.settings.idleTimeoutSeconds || 90,
      kioskMode: Boolean(state.settings.kioskMode),
      paymentProvider: process.env.PAYMENT_PROVIDER || state.settings.paymentProvider || "mock",
      downloadRetentionHours: state.settings.downloadRetentionHours || 24,
      autoPrintEnabled: resolveAutoPrintEnabled(state.settings),
      hotFolderConfigured: Boolean(resolveHotFolderPath(state.settings))
    }
  });
});

app.post("/api/public/sessions", async (req, res) => {
  const { templateId, packageId } = req.body;
  const state = await store.getState();
  const selectedTemplate = state.templates.find((item) => item.id === templateId);
  const selectedPackage = state.packages.find((item) => item.id === packageId);

  if (!selectedTemplate || !selectedPackage) {
    return res.status(400).json({ error: "Template and package are required." });
  }

  const session = {
    id: uid("session"),
    templateId: selectedTemplate.id,
    templateName: selectedTemplate.name,
    packageId: selectedPackage.id,
    packageName: selectedPackage.name,
    packagePrice: Number(selectedPackage.price),
    packageQuantity: Number(selectedPackage.quantity),
    status: "payment_pending",
    paymentStatus: "pending",
    photoCount: 4,
    capturedPhotos: [],
    finalStripUrl: "",
    downloadCode: uid("download"),
    createdAt: nowIso(),
    updatedAt: nowIso()
  };

  let payment;
  try {
    payment = await createPaymentForSession(session, state.settings);
  } catch (error) {
    console.error("Payment session creation failed:", error);
    return res.status(502).json({
      error: "We couldn't create the payment session right now. Please check the payment setup and try again."
    });
  }

  state.sessions.unshift(session);
  state.payments.unshift(payment);
  await store.saveState(state);

  if (payment.provider === "mock") {
    const delay = Number(process.env.MOCK_PAYMENT_DELAY_MS || 6000);
    setTimeout(async () => {
      const latest = await store.getState();
      const currentPayment = latest.payments.find((item) => item.id === payment.id);
      const currentSession = latest.sessions.find((item) => item.id === session.id);
      if (currentPayment && currentPayment.status === "pending" && currentSession) {
        currentPayment.status = "paid";
        currentPayment.updatedAt = nowIso();
        currentSession.status = "payment_verified";
        currentSession.paymentStatus = "paid";
        currentSession.updatedAt = nowIso();
        await store.saveState(latest);
      }
    }, delay);
  }

  return res.status(201).json({
    session: sanitizeSession(session),
    payment: sanitizePayment(payment),
    publicBaseUrl: APP_BASE_URL
  });
});

app.get("/api/public/sessions/:sessionId/status", async (req, res) => {
  const state = await store.getState();
  const session = state.sessions.find((item) => item.id === req.params.sessionId);
  const payment = state.payments.find((item) => item.sessionId === req.params.sessionId);
  if (!session) {
    return res.status(404).json({ error: "Session not found." });
  }

  res.json({
    session: sanitizeSession(session),
    payment: sanitizePayment(payment)
  });
});

app.post("/api/public/sessions/:sessionId/photos", async (req, res) => {
  const { photos } = req.body;
  const state = await store.getState();
  const session = state.sessions.find((item) => item.id === req.params.sessionId);
  if (!session) {
    return res.status(404).json({ error: "Session not found." });
  }
  if (session.paymentStatus !== "paid") {
    return res.status(403).json({ error: "Payment has not been verified yet." });
  }
  if (!Array.isArray(photos) || !photos.length) {
    return res.status(400).json({ error: "At least one photo is required." });
  }

  await fs.mkdir(path.join(process.cwd(), "uploads", "captures"), { recursive: true });

  const storedPhotos = [];
  for (const photo of photos) {
    const { buffer, mimeType } = dataUrlToBuffer(photo);
    const extension = mimeType.includes("png") ? "png" : "jpg";
    const fileName = `${uid("capture")}.${extension}`;
    await fs.writeFile(path.join(process.cwd(), "uploads", "captures", fileName), buffer);
    storedPhotos.push(`/uploads/captures/${fileName}`);
  }

  session.capturedPhotos = storedPhotos;
  session.status = "photos_captured";
  session.updatedAt = nowIso();
  await store.saveState(state);
  res.json({ session: sanitizeSession(session) });
});

app.post("/api/public/sessions/:sessionId/finalize", async (req, res) => {
  const { stripImage } = req.body;
  const state = await store.getState();
  const session = state.sessions.find((item) => item.id === req.params.sessionId);
  if (!session) {
    return res.status(404).json({ error: "Session not found." });
  }

  if (stripImage) {
    await fs.mkdir(path.join(process.cwd(), "uploads", "captures"), { recursive: true });
    const { buffer, mimeType } = dataUrlToBuffer(stripImage);
    const extension = mimeType.includes("png") ? "png" : "jpg";
    const fileName = `${uid("strip")}.${extension}`;
    await fs.writeFile(path.join(process.cwd(), "uploads", "captures", fileName), buffer);
    session.finalStripUrl = `/uploads/captures/${fileName}`;
  }

  session.status = "completed";
  session.updatedAt = nowIso();
  session.printStatus = "not_requested";
  session.printFileName = "";

  if (session.finalStripUrl && resolveAutoPrintEnabled(state.settings)) {
    const printResult = await queuePrintJob(session.finalStripUrl, session.id, session.packageQuantity);
    session.printStatus = printResult.status;
    session.printFileName = printResult.fileName || "";
  }

  await store.saveState(state);

  res.json({
    session: sanitizeSession(session),
    downloadUrl: `${APP_BASE_URL}/download/${session.downloadCode}`
  });
});

app.get("/download/:downloadCode", async (req, res) => {
  const state = await store.getState();
  const session = state.sessions.find((item) => item.downloadCode === req.params.downloadCode);
  if (!session || !session.finalStripUrl) {
    return res.status(404).send("Download not found.");
  }

  res.send(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Filmera Download</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: #120a09; color: #fff8ef; }
          .card { width: min(420px, calc(100% - 32px)); padding: 24px; border-radius: 24px; background: rgba(30,16,16,.92); text-align: center; }
          img { width: 100%; border-radius: 18px; display: block; margin: 16px 0; }
          a { display: inline-block; padding: 12px 18px; border-radius: 999px; background: #ffe4ae; color: #241513; text-decoration: none; font-weight: 700; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Filmera Download</h1>
          <p>Your photostrip is ready.</p>
          <img src="${session.finalStripUrl}" alt="Filmera photostrip" />
          <a href="${session.finalStripUrl}" download>Save image</a>
        </div>
      </body>
    </html>
  `);
});

app.post("/api/admin/login", async (req, res) => {
  if (!process.env.ADMIN_PASSWORD || req.body.password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Invalid admin password." });
  }

  res.setHeader(
    "Set-Cookie",
    `filmera_admin=${encodeURIComponent(createAdminCookie(process.env.SESSION_SECRET || "dev-secret"))}; HttpOnly; Path=/; SameSite=Lax`
  );
  return res.json({ ok: true });
});

app.post("/api/admin/logout", (req, res) => {
  res.setHeader("Set-Cookie", "filmera_admin=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax");
  res.json({ ok: true });
});

app.get("/api/admin/bootstrap", requireAdmin, async (req, res) => {
  const state = await store.getState();
  res.json({
    templates: state.templates,
    packages: state.packages,
    settings: state.settings,
    payments: state.payments.slice(0, 50),
    sessions: state.sessions.slice(0, 50),
    analytics: {
      totalSessions: state.sessions.length,
      completedSessions: state.sessions.filter((item) => item.status === "completed").length,
      paidSessions: state.sessions.filter((item) => item.paymentStatus === "paid").length,
      revenue: state.payments.filter((item) => item.status === "paid").reduce((sum, item) => sum + Number(item.amount || 0), 0)
    }
  });
});

app.post(
  "/api/admin/templates",
  requireAdmin,
  upload.fields([
    { name: "previewImage", maxCount: 1 },
    { name: "overlayImage", maxCount: 1 }
  ]),
  async (req, res) => {
    const state = await store.getState();
    await fs.mkdir(path.join(process.cwd(), "uploads", "templates"), { recursive: true });

    const template = {
      id: uid("template"),
      name: req.body.name || "Untitled Template",
      description: req.body.description || "",
      eventTitle: req.body.eventTitle || "",
      logoText: req.body.logoText || "FILMERA",
      showDate: req.body.showDate !== "false",
      previewImage: "",
      overlayImage: "",
      createdAt: nowIso(),
      updatedAt: nowIso()
    };

    for (const fieldName of ["previewImage", "overlayImage"]) {
      const file = req.files?.[fieldName]?.[0];
      if (!file) {
        continue;
      }

      const extension = path.extname(file.originalname || ".png") || ".png";
      const fileName = `${template.id}-${fieldName}${extension}`;
      await fs.writeFile(path.join(process.cwd(), "uploads", "templates", fileName), file.buffer);
      template[fieldName] = `/uploads/templates/${fileName}`;
    }

    state.templates.unshift(template);
    await store.saveState(state);
    res.status(201).json({ template });
  }
);

app.put("/api/admin/templates/:templateId", requireAdmin, async (req, res) => {
  const state = await store.getState();
  const template = state.templates.find((item) => item.id === req.params.templateId);
  if (!template) {
    return res.status(404).json({ error: "Template not found." });
  }

  Object.assign(template, {
    name: req.body.name ?? template.name,
    description: req.body.description ?? template.description,
    eventTitle: req.body.eventTitle ?? template.eventTitle,
    logoText: req.body.logoText ?? template.logoText,
    showDate: typeof req.body.showDate === "boolean" ? req.body.showDate : template.showDate,
    updatedAt: nowIso()
  });

  await store.saveState(state);
  res.json({ template });
});

app.delete("/api/admin/templates/:templateId", requireAdmin, async (req, res) => {
  const state = await store.getState();
  state.templates = state.templates.filter((item) => item.id !== req.params.templateId);
  await store.saveState(state);
  res.json({ ok: true });
});

app.post("/api/admin/packages", requireAdmin, async (req, res) => {
  const state = await store.getState();
  const pkg = {
    id: uid("package"),
    name: req.body.name || "New Package",
    quantity: Number(req.body.quantity || 1),
    price: Number(req.body.price || 0),
    description: req.body.description || "",
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  state.packages.unshift(pkg);
  await store.saveState(state);
  res.status(201).json({ package: pkg });
});

app.put("/api/admin/packages/:packageId", requireAdmin, async (req, res) => {
  const state = await store.getState();
  const pkg = state.packages.find((item) => item.id === req.params.packageId);
  if (!pkg) {
    return res.status(404).json({ error: "Package not found." });
  }

  Object.assign(pkg, {
    name: req.body.name ?? pkg.name,
    quantity: Number(req.body.quantity ?? pkg.quantity),
    price: Number(req.body.price ?? pkg.price),
    description: req.body.description ?? pkg.description,
    updatedAt: nowIso()
  });

  await store.saveState(state);
  res.json({ package: pkg });
});

app.delete("/api/admin/packages/:packageId", requireAdmin, async (req, res) => {
  const state = await store.getState();
  state.packages = state.packages.filter((item) => item.id !== req.params.packageId);
  await store.saveState(state);
  res.json({ ok: true });
});

app.put("/api/admin/settings", requireAdmin, async (req, res) => {
  const state = await store.getState();
  state.settings = {
    ...state.settings,
    ...req.body,
    paymentProvider: req.body.paymentProvider || state.settings.paymentProvider || "mock"
  };
  await store.saveState(state);
  res.json({ settings: state.settings });
});

app.post("/api/payments/toyyibpay/webhook", express.urlencoded({ extended: true }), async (req, res) => {
  const state = await store.getState();
  const payment = state.payments.find((item) => item.provider === "toyyibpay" && item.providerRef === req.body.billcode);
  if (payment) {
    payment.status = req.body.status_id === "1" ? "paid" : "failed";
    payment.updatedAt = nowIso();
    const session = state.sessions.find((item) => item.id === payment.sessionId);
    if (session && payment.status === "paid") {
      session.status = "payment_verified";
      session.paymentStatus = "paid";
      session.updatedAt = nowIso();
    }
    await store.saveState(state);
  }
  res.status(200).send("ok");
});

app.post("/api/payments/billplz/webhook", async (req, res) => {
  const state = await store.getState();
  const payment = state.payments.find((item) => item.provider === "billplz" && item.providerRef === req.body.id);
  if (payment) {
    payment.status = req.body.paid ? "paid" : "failed";
    payment.updatedAt = nowIso();
    const session = state.sessions.find((item) => item.id === payment.sessionId);
    if (session && payment.status === "paid") {
      session.status = "payment_verified";
      session.paymentStatus = "paid";
      session.updatedAt = nowIso();
    }
    await store.saveState(state);
  }
  res.status(200).send("ok");
});

app.get("/admin", (req, res) => {
  res.sendFile(path.join(process.cwd(), "admin.html"));
});

app.get("*", (req, res) => {
  res.sendFile(path.join(process.cwd(), "index.html"));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Filmera listening on ${APP_BASE_URL}`);
  });
}

module.exports = app;

async function queuePrintJob(stripUrl, sessionId, quantity) {
  const hotFolderPath = resolveHotFolderPath();
  if (!hotFolderPath) {
    return { status: "not_configured" };
  }

  const sourcePath = path.join(process.cwd(), stripUrl.replace(/^\//, ""));
  const extension = path.extname(sourcePath) || ".png";
  const copies = Math.max(1, Number(quantity || 1));

  try {
    await fs.mkdir(hotFolderPath, { recursive: true });
    let lastFileName = "";
    for (let copyIndex = 0; copyIndex < copies; copyIndex += 1) {
      const fileName = `filmera-${sessionId}-${copyIndex + 1}${extension}`;
      await fs.copyFile(sourcePath, path.join(hotFolderPath, fileName));
      lastFileName = fileName;
    }
    return { status: "queued", fileName: lastFileName };
  } catch (error) {
    console.error("Hot folder print queue failed:", error);
    return { status: "error" };
  }
}

function resolveHotFolderPath(settings = {}) {
  return process.env.HOT_FOLDER_PATH || settings.hotFolderPath || "";
}

function resolveAutoPrintEnabled(settings = {}) {
  const envValue = process.env.AUTO_PRINT_ENABLED;
  if (typeof envValue === "string" && envValue.length > 0) {
    return envValue === "true";
  }
  return Boolean(settings.autoPrintEnabled);
}

function sanitizeSession(session) {
  return session
    ? {
        id: session.id,
        templateId: session.templateId,
        templateName: session.templateName,
        packageId: session.packageId,
        packageName: session.packageName,
        packagePrice: session.packagePrice,
        packageQuantity: session.packageQuantity,
        status: session.status,
        paymentStatus: session.paymentStatus,
        capturedPhotos: session.capturedPhotos,
        finalStripUrl: session.finalStripUrl,
        downloadCode: session.downloadCode,
        printStatus: session.printStatus || "not_requested",
        printFileName: session.printFileName || ""
      }
    : null;
}

function sanitizePayment(payment) {
  return payment
    ? {
        id: payment.id,
        provider: payment.provider,
        status: payment.status,
        amount: payment.amount,
        qrImage: payment.qrImage,
        checkoutUrl: payment.checkoutUrl
      }
    : null;
}
