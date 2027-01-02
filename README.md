# Balaji Library

A role-protected library management web app built with React, TypeScript, Express, and MongoDB.

## Project structure

```text
frontend/
  index.html
  src/                 React UI and styles
  tsconfig.json
  vite.config.ts
backend/
  index.js             Express API and MongoDB models
  reminder-*.js        Reminder delivery and scheduling
  *.test.js            Backend tests
.env.example           Local/server environment template
package.json           Shared development and build scripts
```

## Run locally

1. Install Node.js 20+ and MongoDB.
2. Copy `.env.example` to `.env`. Set a long, unique `JWT_SECRET` and `MONGODB_URI`. To seed the first admin, set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` in this private file. The server hashes the password and creates the admin only when no admin exists. Remove the two initial-admin values after the account is created; keep `.env` private (it is ignored by Git).
3. Install dependencies with `npm install`.
4. Start the API and UI with `npm run dev`.
5. Open `http://localhost:5173` and choose Admin Login. The initial admin can create additional admin and student accounts from the dashboard.

For production, build the client with `npm run build`, set the environment values in the deployment platform, and run `npm start`. The API listens on port 4000 by default; serve the built root `dist` directory through a web server/reverse proxy and restrict `CLIENT_ORIGIN` to the actual site origin. Use HTTPS, managed MongoDB backups, and rotate secrets before production.

## Deploy the backend to Render

The root `render.yaml` is a Render Blueprint for the Express API. In Render, choose **New → Blueprint**, connect this repository, and apply the Blueprint. It installs with `npm ci`, starts with `npm start`, and checks `/api/health`. Node is pinned through `.node-version`.

Provide these values when Render requests them:

- `MONGODB_URI`: production MongoDB connection string. Confirm MongoDB Atlas permits connections from the Render service.
- `CLIENT_ORIGIN`: exact HTTPS origin of the Vercel frontend, for example `https://your-project.vercel.app` (no trailing slash).
- `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD`: one-time credentials for seeding the first admin. Once the first admin is created, remove both from Render and redeploy.

Render generates `JWT_SECRET` for the Blueprint. Do not copy any `.env` values into source control. Set EmailJS and optional WhatsApp credentials as private Render environment variables. After the first successful deployment, copy the Render service URL (for example `https://balaji-library-api.onrender.com`) into Vercel as `VITE_API_BASE_URL` and redeploy the frontend. The frontend variable is public and must contain only the backend origin.

The API runs scheduled fee checks inside the web service process. A plan that sleeps while idle cannot guarantee scheduled reminder timing; use an always-on service plan if automatic reminders must run reliably.

## Deploy the frontend to Vercel

The React/Vite frontend can deploy to Vercel independently from the Express API. Import the repository with the **repository root** as the Vercel project root; `vercel.json` selects the Vite build and root `dist` output and includes an SPA fallback for client-side routes.

1. Deploy the Express backend separately to a Node.js host and make its HTTPS origin reachable.
2. In Vercel project settings, add `VITE_API_BASE_URL` with only the backend origin, for example `https://api.example.com` (no trailing slash or `/api`).
3. In the backend host, set `CLIENT_ORIGIN` to the deployed Vercel site origin, such as `https://your-project.vercel.app`, then redeploy/restart the backend.
4. Redeploy the Vercel frontend after setting `VITE_API_BASE_URL`.

`VITE_API_BASE_URL` is compiled into public browser assets; it must contain only the API origin, never credentials or private keys. Leaving it blank preserves local development through the Vite `/api` proxy. Configure MongoDB, JWT, EmailJS, and Meta credentials only on the backend host.

## Included workflows

- One-time environment-seeded Super Admin account, JWT sessions, bcrypt password hashing, and server-side role checks.
- Admin-managed student and administrator accounts; student self-registration is not available.
- Student passwords set by admins are exactly 4 numeric digits; administrator passwords remain at least 12 characters. Four-digit student passwords are easier to guess.
- Membership package rates, settings, student records, seat assignment display, reservations, and seat capacity.
- Admin student directory CSV export and printable student-details PDF export; both respect the current search and membership-status filters.
- Monthly fee records, idempotent monthly fee generation, partial/full payment recording, payment ledger, and downloadable receipt text.
- Student read-only profile, private dashboard, membership fee history, and announcements. Students cannot edit account details or passwords.
- Admins can permanently delete student accounts and their linked fees, payments, receipts, and reminder attempts; delete individual fee/payment/delivery records and notices; and remove other administrator accounts, unused packages, and unassigned seat reservations. Permanent deletes require confirmation and cannot be undone. Deleting a reminder report row keeps only an internal idempotency marker so scheduled jobs cannot resend that same attempt.
- Optional automatic fee reminders by Meta WhatsApp Business template and EmailJS. Admins can choose a date and time for a cycle that repeats every three days until each fee is paid. If no cycle date is set, the built-in due-date schedule remains available.
- Dashboard stats sourced from MongoDB, collection chart, payment-date filtering, CSV exports, and responsive navigation.
- Public library welcome page with membership packages and a member-login entry point.

The shared/flexible package is named **Balaji Library**, per the name supplied during setup; its price and displayed name can be changed in Settings. Payment is never marked paid without a recorded payment transaction.

## Automatic fee reminder setup

Automatic reminders are opt-in under Admin → Settings. Select a cycle start date and time (India Standard Time) to send on that date and then every three days until each fee is paid. The cycle remains active for future monthly fees until the admin clears or changes its start date. If the server is offline at the scheduled time, the next run catches up. With no selected date, the built-in schedule sends three days before and on the due date, then weekly while overdue. The separate **Send reminder now** action sends a new email/WhatsApp reminder and in-app notice on every click, independent of the cycle, to currently due unpaid/partial fees. Each click has a unique idempotency key so a retry of the same request cannot create duplicate sends. Failed scheduled sends can retry after 12 hours.

WhatsApp recipients are selected from active student records in MongoDB; numbers are normalized to international digits at send time. Fee reminders require recorded fee-reminder consent. Announcements require a separate announcement-consent confirmation in the student registration/edit form; existing fee-reminder consent is not reused for announcements. Both consent flags default to off. Delivery attempts are stored per fee and channel with `pending`, `sent`, or `failed` status and Meta error details. Admin → **Reminder deliveries** shows the latest attempts. `sent` means the provider accepted the request; it does not represent a delivery receipt. Test sender numbers may only message verified test recipients; that allowlist is not a production contact list.

Admins can edit fee-reminder email subject/body and the fee WhatsApp draft, template name, language, and parameter format in Settings. These fee templates are separate from announcements. For an announcement, the app always publishes in the student portal, then uses a dedicated EmailJS template and a dedicated approved WhatsApp template when configured. WhatsApp announcement messages go only to active students with a saved number and recorded WhatsApp consent. Set the announcement EmailJS template ID separately; it uses the same service and credentials as fee email. The EmailJS announcement template can use `to_email`, `student_name`, `announcement_title`, `announcement_message`, and `library_name`. The WhatsApp template must have four body parameters, ordered as student name, announcement title, announcement message, and library name; named format uses `student_name`, `announcement_title`, `announcement_message`, and `library_name`. The app shows sent, failed, and skipped counts when publishing. Announcement templates do not alter fee-reminder template configuration.

Enter the exact approved fee template name and language code from WhatsApp Manager; language codes may be language-only (such as `en`) or include a region (such as `en_US`). Supported WhatsApp fee-reminder placeholders include `{{name}}` / `{{student_name}}`, `{{studentId}}` / `{{student_id}}`, `{{period}}` / `{{fee_period}}`, `{{amount}}` / `{{fee_amount}}`, `{{balance}}` / `{{due_amount}}`, `{{dueDate}}` / `{{due_date}}`, `{{membershipEnd}}` / `{{membership_end}}`, and `{{libraryName}}` / `{{library_name}}`. For production, use the registered business phone-number ID and valid opt-in consent; never treat the test sender allowlist as the student contact list. Configure credentials only in Render's private environment settings or the private `.env` file (never in the frontend):

- WhatsApp Business Cloud API: `META_WA_ACCESS_TOKEN`, `META_WA_PHONE_NUMBER_ID`, and `META_WA_TEMPLATE_NAME`; optionally set `META_WA_TEMPLATE_LANGUAGE`, `META_WA_API_VERSION`, and `META_WA_DEFAULT_COUNTRY_CODE`. For announcements, configure a separate approved template name/language in Admin → Settings or `META_WA_ANNOUNCEMENT_TEMPLATE_NAME` / `META_WA_ANNOUNCEMENT_TEMPLATE_LANGUAGE`. Fee template settings are not reused for announcements.
- EmailJS: set `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_ANNOUNCEMENT_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, and `EMAILJS_PRIVATE_KEY` on the backend/Render service. Keep the private key out of frontend code and Git. Fee reminders continue to use `EMAILJS_TEMPLATE_ID`; announcements use only `EMAILJS_ANNOUNCEMENT_TEMPLATE_ID`. The official send REST API is HTTPS and allows one send request per second, which the backend serializes.
- Legacy SMTP environment values are currently kept in `.env.example` until EmailJS is verified; they are not used by the active email sender.

Restart the API after changing `.env`, then enable the reminder channels in Settings. The status there indicates whether required environment values are present; it does not verify provider credentials or guarantee delivery. Keep the API process running for scheduled reminders.

Use **Test provider connections** in Admin → Settings to check Meta token/phone-number access and EmailJS host reachability without sending a message. For EmailJS, the check confirms only that required fee-reminder environment values are present and the API host responds; it cannot validate credentials, service/template IDs, or actual delivery. These are confirmed only by a real send. Announcement delivery also requires its separate template configuration. Check Admin → **Reminder deliveries** for reminder outcomes. Announcement records and reminder delivery history are automatically removed after five days; manually clearing reminder history preserves hidden deduplication markers so old requests cannot be resent. Announcements can be cleared with **Delete all announcements**; deleting a portal announcement cannot recall messages already delivered externally.
