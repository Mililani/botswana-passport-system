# Botswana Passport & Omang Booking System

Applicants book an appointment online for a **passport** or an **Omang** (national identity card). Both cover new applications, **renewals of expired or expiring documents**, and replacements. Officers review each booking on an administration dashboard and approve or decline it. The applicant receives an SMS at each step. The approval SMS states how many days they have to visit the office and complete their application.

Built with Node.js and its built-in modules only (`node:http`, `node:sqlite`, `node:crypto`). There is nothing to `npm install`.

## Run it

Requires Node.js 22.13 or newer.

```bash
npm start                 # http://localhost:3000
npm run seed              # optional: add 18 fictitious demo bookings
```

On first start an `admin` account is created and its password is printed once in the console. To choose it yourself, set `ADMIN_PASSWORD` (and optionally `ADMIN_USERNAME`) before the first start.

| Page | URL |
|---|---|
| Welcome page: services, steps, requirements, FAQ, language choice | `/` |
| Book an appointment | `/book` (`/book?service=omang` preselects a service) |
| Check booking status | `/status` |
| Admin dashboard | `/admin` |

Add more officers:

```bash
npm run create-admin -- jdoe "Jane Doe" "a-strong-password" officer   # or: admin
```

`officer` accounts can review applications and view the SMS log. `admin` accounts can also view the audit log.

## Workflow

1. **Applicant books.** They enter personal details, contact details and an application type, then choose an office, a date and a time slot. The booking is saved as **Pending** and gets a reference such as `BWP-7KQ2-M9XD`. A "received" SMS is sent.
2. **Officer reviews** the booking in *Applications → Pending review*.
   - **Approve:** the officer sets the *days to complete the application* (default 14) and can move the appointment. The system calculates the deadline and sends an SMS like this:
     > Dumela Neo. Your passport booking BWP-7KQ2-M9XD has been ACCEPTED. Go to Gaborone office on Mon, 14 Dec 2026 at 09:00. You have 14 days (until Wed, 23 Dec 2026) to complete your application. Bring your Omang.
   - **Decline:** the officer gives a reason, which is sent to the applicant by SMS.
3. **Applicant attends.** The officer marks the booking **Completed**, and an SMS is sent.
4. If the deadline passes before the booking is completed, it shows as **Expired**. The applicant can then book again.

## Services

| Service | Application types | Reference prefix |
|---|---|---|
| Passport | New, Renewal, Replacement (lost/stolen, damaged, pages full) | `BWP-` |
| Omang | First Omang (age 16+), Renewal, Replacement (lost/stolen, damaged) | `BWO-` |

**Renewals.** The applicant enters the expiry date of their current document, plus the passport number for a passport renewal. Expired documents can always be renewed. A valid document can be renewed only within its renewal window before expiry: **12 months for a passport and 6 months for an Omang**. These are placeholder values. Confirm them against current departmental rules and set them in `src/config.js` (or `PASSPORT_RENEWAL_WINDOW_MONTHS` / `OMANG_RENEWAL_WINDOW_MONTHS`). The booking form shows "expires in N days" or "expired N days ago" as soon as the date is entered.

**Officers** see a *Renewals to prioritise* list on the Overview. It lists pending renewals whose document has expired or expires within 30 days, most urgent first. The Applications list can be filtered by service and application type.

**First Omang** applicants have no Omang number yet, so they give their birth certificate number instead. They use it with their reference to check their status.

The approval SMS lists what to bring for each service, for example "Bring your Omang and your current passport" for a passport renewal.

## Languages

The public site is available in **English** and **Setswana**. Applicants choose a language on the welcome page or with the switch at the top of every page. The choice is saved in the browser.

- Page text is in `public/js/i18n.js`. Server messages (validation errors and SMS wording) are in `src/i18n.js`.
- Each booking stores the applicant's language. Every SMS (received, approved, declined, completed) is sent in that language. Officers see the language in the application view, and the approval preview shows the exact SMS.
- Standard decline reasons are translated. A custom reason typed by an officer is sent as typed.
- The admin dashboard is English only.
- **The Setswana text is a first draft. Have a fluent speaker review it before go-live.**

## Booking rules

- One active booking per person per service. A person can have a passport booking and an Omang booking at the same time.
- Passport and Omang counters have separate slot capacity.
- Mobile numbers: Botswana mobiles (`7XXXXXXX`), stored as `+267XXXXXXXX`.
- Applicants under 18 must give a parent or guardian's name and Omang number.
- Appointments: weekdays only, from tomorrow up to 60 days ahead. Each office time slot takes 5 bookings.
- Public holidays are **not** blocked yet. Add them to `validateAppointment` in `src/validation.js`.

Offices, time slots, capacity, application types and decline reasons are set in `src/config.js`.

## SMS

| `SMS_PROVIDER` | Behaviour |
|---|---|
| `console` (default) | Prints each SMS to the server console. Use this for development. |
| `twilio` | Sends real SMS. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM`. |

Every message, whether sent or failed, is recorded in the SMS log. Officers can resend from the application view. A failed SMS never undoes a booking or a decision. To use a local bulk-SMS gateway, add a function to `providers` in `src/sms.js`. Message wording is in `src/i18n.js` (`sms.*` keys).

Also set `PUBLIC_URL` to the public site address, because the decline SMS includes it.

## Configuration (environment variables)

| Variable | Default | |
|---|---|---|
| `PORT` | `3000` | |
| `DB_FILE` | `data/passport.db` | SQLite database file |
| `NODE_ENV` | | Set to `production` to add `Secure` cookies and HSTS (requires HTTPS) |
| `TRUST_PROXY` | `false` | Set to `true` only behind a reverse proxy that sets `X-Forwarded-For` |
| `SLOT_CAPACITY` | `5` | Bookings per office per time slot |
| `BOOKING_WINDOW_DAYS` | `60` | How far ahead people can book |
| `DEFAULT_COMPLETION_DAYS` | `14` | Pre-filled "days to complete" on approval |
| `SESSION_HOURS` | `8` | Officer session length |

## Security and personal data

This system processes personal information: names, Omang numbers, dates of birth and phone numbers. Before handling real applicant data, confirm the lawful basis and retention rules with your data protection or compliance officer (for example under Botswana's Data Protection Act). What is in place now:

- Officer passwords hashed with scrypt. Sessions use random tokens, stored only as hashes, in `HttpOnly; SameSite=Strict` cookies.
- Officer endpoints require sign-in. The audit log is restricted to `admin` accounts.
- **Audit log** of every officer sign-in (including failures), record view, approval, decline, completion and SMS resend, with IP address.
- Omang numbers are masked in list views and shown in full only on the record, and each view is audited.
- Rate limits on booking, status lookup and sign-in. Status lookup requires both the reference and the Omang number.
- JSON-only API, which blocks cross-site form posts. Strict Content-Security-Policy, no inline scripts, `X-Frame-Options: DENY`, and HTML escaping throughout.
- Parameterised SQL everywhere.

Recommended before production:

- Serve over **HTTPS only**, with `NODE_ENV=production`.
- **Encrypt the database at rest** (disk or volume encryption, or SQLCipher) and restrict access to `data/`. Consider field-level encryption for Omang numbers.
- Define a **retention period**, and purge or anonymise old bookings and SMS logs.
- Back up the database regularly and test restores.
- Add MFA for officer accounts, and a password-change or account-disable screen (accounts can be disabled now by setting `admins.active = 0`).
- Move rate limiting and sessions to a shared store if you run more than one server instance.

## Copyright

Copyright (c) 2026 Mililani Rakhetsi. All rights reserved. See [LICENSE](LICENSE).
