# Filmera Photobooth

Deployable photobooth app with:

- dynamic template selection
- configurable print packages
- payment-gated session flow
- admin dashboard
- local JSON storage or Supabase storage
- ToyyibPay, Billplz, DuitNow placeholder, and mock payment modes
- external camera device selection
- DNP hot-folder auto print support

## Project Structure

- `index.html`, `styles.css`, `script.js`: customer kiosk UI
- `admin.html`, `admin.js`: admin dashboard
- `server.js`: Express server and API
- `lib/`: auth, storage, payment helpers
- `data/app-data.json`: local JSON data for development
- `uploads/`: stored templates and captured exports
- `supabase-schema.sql`: production database schema

## Local Setup

1. Install dependencies:
   `npm install`
2. Copy env file:
   `cp .env.example .env`
3. Update `.env` values.
4. Start the app:
   `npm run dev`
5. Open:
   `http://localhost:3000`
6. Admin dashboard:
   `http://localhost:3000/admin`

## Required Environment Variables

- `PORT`: local or hosted server port
- `APP_BASE_URL`: public base URL, for example `https://your-app.vercel.app`
- `ADMIN_PASSWORD`: admin login password
- `SESSION_SECRET`: cookie signing secret
- `STORAGE_MODE`: `json` or `supabase`
- `PAYMENT_PROVIDER`: `mock`, `duitnow`, `toyyibpay`, or `billplz`
- `HOT_FOLDER_PATH`: local watched folder used by DNP Hot Folder Print
- `AUTO_PRINT_ENABLED`: `true` to copy finalized strips into the hot folder automatically

Optional payment variables:

- `MOCK_PAYMENT_DELAY_MS`
- `TOYYIBPAY_SECRET_KEY`
- `TOYYIBPAY_CATEGORY_CODE`
- `TOYYIBPAY_BASE_URL`
- `BILLPLZ_API_KEY`
- `BILLPLZ_COLLECTION_ID`
- `BILLPLZ_X_SIGNATURE`
- `DUITNOW_QR_PAYLOAD`
- `DUITNOW_LABEL`

Optional Supabase variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

## Payment Setup

### Mock

- Set `PAYMENT_PROVIDER=mock`
- The backend auto-marks payment as paid after `MOCK_PAYMENT_DELAY_MS`
- Best for local testing

### ToyyibPay

1. Set:
   - `PAYMENT_PROVIDER=toyyibpay`
   - `TOYYIBPAY_SECRET_KEY`
   - `TOYYIBPAY_CATEGORY_CODE`
   - `TOYYIBPAY_BASE_URL=https://toyyibpay.com`
2. For sandbox testing, set:
   - `TOYYIBPAY_BASE_URL=https://dev.toyyibpay.com`
3. Set callback URL in ToyyibPay to:
   `https://your-domain.com/api/payments/toyyibpay/webhook`
4. Set return URL to your public homepage:
   `https://your-domain.com/`
5. The booth will show both:
   - a scannable QR that opens the ToyyibPay bill page
   - an `open payment link` button for direct checkout

### Billplz

1. Set:
   - `PAYMENT_PROVIDER=billplz`
   - `BILLPLZ_API_KEY`
   - `BILLPLZ_COLLECTION_ID`
2. Set callback URL to:
   `/api/payments/billplz/webhook`
3. Set redirect URL to your public homepage

### DuitNow

1. Set `PAYMENT_PROVIDER=duitnow`
2. Put your static DuitNow QR payload in `DUITNOW_QR_PAYLOAD`
3. For real production verification, connect DuitNow settlement confirmation to a custom backend reconciler before marking sessions paid

## Admin Dashboard

Open `/admin` and log in with `ADMIN_PASSWORD`.

Admin features included:

- create/delete templates
- upload preview image and overlay PNG
- create/delete packages
- update provider and kiosk timeout settings
- review recent sessions
- review recent payments
- quick revenue/session metrics

## Customer Flow

1. Home screen
2. Template selection
3. Package selection
4. Payment session creation
5. QR payment wait state with polling
6. Camera session only after backend payment verification
7. Photo preview and retake
8. Final strip export
9. Auto-print queue to DNP Hot Folder when enabled
10. Download QR and download link
10. Idle reset back to home

## Option A Kiosk Setup

Recommended hardware flow:

1. Connect the booth camera to the kiosk computer.
2. If using a mirrorless or DSLR, expose it as a video input through:
   - HDMI capture card, or
   - camera vendor webcam utility
3. Open the booth app and choose the correct source from the camera selector at the top-right.
4. Install DNP printer drivers and DNP Hot Folder Print on the kiosk computer.
5. In Hot Folder Print, configure the watched folder for the print size you want.
6. Put that same local folder path into:
   - `.env` with `HOT_FOLDER_PATH=...`, or
   - Admin Dashboard > Settings
7. Enable auto print.
8. After final export, the server copies the strip image into the watched folder and DNP Hot Folder Print sends it to the printer.

Notes:

- This is intended for a kiosk machine where the Node server runs locally beside the printer.
- On a remote/public host, direct local DNP printing will not work unless the server is on the same kiosk computer.

## Security Notes

- Photo session is blocked until backend payment state is `paid`
- Session status is checked server-side before photo upload
- Admin routes require signed cookie auth
- Frontend no longer decides payment success on its own

## Supabase Setup

1. Create a new Supabase project.
2. Run the SQL in `supabase-schema.sql`.
3. Set:
   - `STORAGE_MODE=supabase`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. Redeploy the app.

## Vercel Deployment

1. Push this project to GitHub.
2. Import the repo into Vercel.
3. Add all environment variables from `.env.example`.
4. Set the production `APP_BASE_URL`.
5. Deploy.

Note:
- `vercel.json` routes requests to `server.js`
- File uploads stored on local disk are fine for development, but for long-term production you should move template/capture files to object storage

## Render Deployment

This repo includes `render.yaml` for a simple Render setup.

### Free demo setup

1. Push this project to GitHub.
2. In Render, create a new Blueprint from the repo.
3. Keep the default free web service plan.
4. Set:
   - `APP_BASE_URL` to your Render URL after the first deploy
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET`
5. For client demo mode, leave:
   - `PAYMENT_PROVIDER=mock`
6. Redeploy after updating `APP_BASE_URL`.

Notes:

- Render free web services are good for demo links.
- This app stores uploads on local disk.
- On Render free tier, local files are not durable across rebuilds/restarts unless you attach a paid disk.
- For a short client demo, free hosting is usually fine.
- For longer-term production booth usage, attach a disk or move uploads to object storage.

### Switch demo to ToyyibPay

After your free demo link works:

1. Change:
   - `PAYMENT_PROVIDER=toyyibpay`
   - `TOYYIBPAY_SECRET_KEY`
   - `TOYYIBPAY_CATEGORY_CODE`
   - `TOYYIBPAY_BASE_URL=https://toyyibpay.com`
2. In ToyyibPay, set:
   - callback URL to `https://your-render-domain/api/payments/toyyibpay/webhook`
   - return URL to `https://your-render-domain/`
3. Redeploy.

## Recommended Production Hardening

- move uploads to Supabase Storage or S3-compatible object storage
- verify Billplz signatures with `BILLPLZ_X_SIGNATURE`
- add CSRF protection for admin forms
- add admin user accounts instead of one password
- add print queue integration if connected to a booth printer
