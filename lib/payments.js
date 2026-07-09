const { nowIso, uid } = require("./utils");

async function createPaymentForSession(session, settings) {
  const provider = process.env.PAYMENT_PROVIDER || settings.paymentProvider || "mock";

  if (provider === "toyyibpay") {
    return createToyyibPayPayment(session);
  }

  if (provider === "billplz") {
    return createBillplzPayment(session);
  }

  if (provider === "duitnow") {
    return createDuitNowPayment(session);
  }

  return createMockPayment(session);
}

async function createMockPayment(session) {
  return {
    id: uid("pay"),
    sessionId: session.id,
    provider: "mock",
    providerRef: uid("mock"),
    qrImage: buildInlineQr(`FILMERA MOCK ${session.id} RM ${session.packagePrice}`),
    checkoutUrl: "",
    status: "pending",
    amount: session.packagePrice,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
}

async function createDuitNowPayment(session) {
  const payload = process.env.DUITNOW_QR_PAYLOAD || `DUITNOW ${session.id} RM ${session.packagePrice}`;
  return {
    id: uid("pay"),
    sessionId: session.id,
    provider: "duitnow",
    providerRef: uid("duitnow"),
    qrImage: buildInlineQr(payload),
    checkoutUrl: "",
    status: "pending",
    amount: session.packagePrice,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
}

async function createToyyibPayPayment(session) {
  const secretKey = process.env.TOYYIBPAY_SECRET_KEY;
  const categoryCode = process.env.TOYYIBPAY_CATEGORY_CODE;
  const baseUrl = resolveToyyibPayBaseUrl();
  if (!secretKey || !categoryCode) {
    return createMockPayment(session);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  let response;
  try {
    response = await fetch(`${baseUrl}/index.php/api/createBill`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        userSecretKey: secretKey,
        categoryCode,
        billName: `Filmera ${session.templateName}`.slice(0, 30),
        billDescription: `${session.packageName} x${session.packageQuantity}`.slice(0, 100),
        billPriceSetting: 1,
        billPayorInfo: 1,
        billAmount: String(Math.round(session.packagePrice * 100)),
        billReturnUrl: `${process.env.APP_BASE_URL}/?session=${session.id}`,
        billCallbackUrl: `${process.env.APP_BASE_URL}/api/payments/toyyibpay/webhook`,
        billExternalReferenceNo: session.id,
        billTo: "Filmera Guest",
        billEmail: "guest@example.com",
        billPhone: "0000000000"
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`ToyyibPay createBill failed: ${response.status} ${errorText.slice(0, 300)}`);
  }

  const payload = await response.json();
  const billCode = payload?.[0]?.BillCode;
  if (!billCode) {
    throw new Error(`ToyyibPay did not return a BillCode: ${JSON.stringify(payload).slice(0, 300)}`);
  }

  const checkoutUrl = `${baseUrl}/${billCode}`;

  return {
    id: uid("pay"),
    sessionId: session.id,
    provider: "toyyibpay",
    providerRef: billCode,
    qrImage: buildRemoteQr(checkoutUrl),
    checkoutUrl,
    status: "pending",
    amount: session.packagePrice,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
}

async function createBillplzPayment(session) {
  const apiKey = process.env.BILLPLZ_API_KEY;
  const collectionId = process.env.BILLPLZ_COLLECTION_ID;
  if (!apiKey || !collectionId) {
    return createMockPayment(session);
  }

  const authorization = Buffer.from(`${apiKey}:`).toString("base64");
  const response = await fetch("https://www.billplz-sandbox.com/api/v3/bills", {
    method: "POST",
    headers: {
      Authorization: `Basic ${authorization}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      collection_id: collectionId,
      email: "guest@example.com",
      name: "Filmera Guest",
      amount: Math.round(session.packagePrice * 100),
      callback_url: `${process.env.APP_BASE_URL}/api/payments/billplz/webhook`,
      redirect_url: `${process.env.APP_BASE_URL}/?session=${session.id}`,
      description: `${session.packageName} x${session.packageQuantity}`,
      reference_1_label: "session",
      reference_1: session.id
    })
  });

  const payload = await response.json();
  if (!payload?.id) {
    return createMockPayment(session);
  }

  return {
    id: uid("pay"),
    sessionId: session.id,
    provider: "billplz",
    providerRef: payload.id,
    qrImage: buildInlineQr(payload.url || payload.id),
    checkoutUrl: payload.url || "",
    status: "pending",
    amount: session.packagePrice,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
}

function buildInlineQr(label) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
      <rect width="300" height="300" rx="32" fill="#fffaf1"/>
      <rect x="28" y="28" width="244" height="244" rx="22" fill="#17100f"/>
      <rect x="44" y="44" width="70" height="70" rx="12" fill="#fffaf1"/>
      <rect x="186" y="44" width="70" height="70" rx="12" fill="#fffaf1"/>
      <rect x="44" y="186" width="70" height="70" rx="12" fill="#fffaf1"/>
      <rect x="58" y="58" width="42" height="42" rx="8" fill="#17100f"/>
      <rect x="200" y="58" width="42" height="42" rx="8" fill="#17100f"/>
      <rect x="58" y="200" width="42" height="42" rx="8" fill="#17100f"/>
      <g fill="#fffaf1">
        <rect x="130" y="126" width="14" height="14" rx="4"/>
        <rect x="152" y="126" width="14" height="14" rx="4"/>
        <rect x="174" y="126" width="14" height="14" rx="4"/>
        <rect x="130" y="148" width="14" height="14" rx="4"/>
        <rect x="152" y="148" width="14" height="14" rx="4"/>
        <rect x="196" y="148" width="14" height="14" rx="4"/>
        <rect x="108" y="170" width="14" height="14" rx="4"/>
        <rect x="130" y="170" width="14" height="14" rx="4"/>
        <rect x="174" y="170" width="14" height="14" rx="4"/>
        <rect x="196" y="170" width="14" height="14" rx="4"/>
        <rect x="108" y="192" width="14" height="14" rx="4"/>
        <rect x="152" y="192" width="14" height="14" rx="4"/>
        <rect x="174" y="192" width="14" height="14" rx="4"/>
        <rect x="196" y="192" width="14" height="14" rx="4"/>
      </g>
      <text x="150" y="286" text-anchor="middle" font-size="14" font-family="Arial, sans-serif" fill="#17100f">${String(label).slice(0, 46)}</text>
    </svg>
  `;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildRemoteQr(value) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(value)}`;
}

function resolveToyyibPayBaseUrl() {
  return process.env.TOYYIBPAY_BASE_URL || "https://toyyibpay.com";
}

module.exports = {
  createPaymentForSession
};
