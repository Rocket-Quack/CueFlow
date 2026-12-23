<p align="center">
  <img src="public/cueflow.png" alt="CueFlow" width="280" />
</p>

<h1 align="center">CueFlow</h1>
<p align="center"><strong>Less reservation chaos. More time at the table.</strong><br />Self-hosted billiard table reservations for your venue.</p>
<p align="center">German &amp; English · Docker Compose · PostgreSQL · AGPL-3.0</p>
<p align="center">
  <a href="#docker-quickstart">Quickstart</a> ·
  <a href="#configure-your-venue">Configuration</a> ·
  <a href="#features">Features</a> ·
  <a href="#operations--backups">Operations</a> ·
  <a href="#development">Development</a> ·
  <a href="https://github.com/Rocket-Quack/CueFlow/releases">Releases</a>
</p>

Guests choose a time and a table. Your team manages the day's reservations. You keep the application and its data on your own infrastructure.

## Docker quickstart

### 1. Prepare your server

You need:

- **Docker Engine with the Docker Compose plugin**, plus Git.
- **A public domain** whose DNS A record points to your server. If you publish an AAAA record, IPv6 must also reach this deployment.
- **Inbound TCP ports 80 and 443**, available to CueFlow and reachable from the internet. UDP 443 is optional for HTTP/3; do not run another web server on these ports.
- **An SMTP service** with working credentials and an approved sender address. Guests must receive email to confirm online reservations.

Compose includes the application, PostgreSQL 17, initial database setup, scheduled database backups, and Caddy. Caddy redirects HTTP to HTTPS and automatically obtains and renews Let's Encrypt certificates. Certificate issuance requires the real public domain and reachable ports—not just a successful local configuration check.

### 2. Download and configure

```sh
git clone https://github.com/Rocket-Quack/CueFlow.git
cd CueFlow
cp .env.example .env
```

Edit `.env` before starting. Replace every example credential; never commit this file or share its contents.

| Variable | What to set |
| --- | --- |
| `DOMAIN` | Your public hostname only, such as `book.example.com`; no scheme, port, or path. |
| `POSTGRES_PASSWORD` | A long, random, URL-safe database password. Hexadecimal avoids URL-escaping problems. |
| `SESSION_SECRET` | A strong random secret of at least 32 characters. |
| `ALTCHA_SECRET` | A **different**, independently generated random secret of at least 32 characters. Never reuse `SESSION_SECRET`. |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Your own administrator username and a unique password of **at least 12 characters**. |
| `CASHIER_USERNAME`, `CASHIER_PASSWORD` | A different cashier username and a separate, unique password of **at least 12 characters**. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Your mail provider's host and TLS settings. Usually **587 + `false`** for STARTTLS, or **465 + `true`** for implicit TLS. |
| `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | SMTP credentials and an authorized sender, for example `Your Venue <reservations@example.com>`. |

Generate the two application secrets with **separate invocations**, then paste each result into its corresponding variable:

```sh
# SESSION_SECRET
openssl rand -hex 48

# ALTCHA_SECRET — generate a new value, not a copy of the first
openssl rand -hex 48
```

Compose derives `APP_URL=https://${DOMAIN}` and its own internal `DATABASE_URL`. The entries for those two variables in `.env.example` are for local development; changing them does not override the Compose values.

### 3. Start CueFlow

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
docker compose logs --tail=100 setup caddy web backup
```

`config --quiet` validates Compose configuration without printing the resolved secrets. The `setup` service should exit successfully; the other services should remain running.

Open **`https://your-domain.example`**. Go directly to **`https://your-domain.example/#team`** and sign in with your administrator credentials. The public website deliberately has no administration link.

## Configure your venue

Complete these steps in Administration before inviting guests:

1. **Set your venue name and optional slogan.** The name appears in the shared header, browser title, and emails. The slogan also appears in emails; CueFlow remains project attribution rather than your venue's brand.
2. **Set the time zone and booking rules.** Configure weekly opening hours, including sessions that cross midnight, playing durations, start-time intervals, booking horizon, and the email-confirmation deadline of 15–30 minutes. Add closure dates or ranges and their public notices. Affected existing reservations are shown before saving a closure and are not automatically canceled.
3. **Build your room plan.** Set room dimensions, position and name your tables, and add walls and windows. Guests can select a table or let CueFlow assign one.
4. **Upload your logo.** PNG, JPG/JPEG, and SVG originals up to **20 MiB** are accepted. JPG and SVG are converted locally in the browser to PNG; larger images are resized to a stored PNG of **at most 512 KiB and 2048 × 2048 pixels**. Raster originals are limited to 40 megapixels and 16,384 pixels per side. SVG is rendered as an inert image, not inserted as page markup; external resources are not loaded. Only the processed PNG is saved. Resetting the logo restores the original bundled CueFlow logo.
5. **Save and test SMTP settings.** Saved settings take precedence over `.env`; the test-email button checks the saved configuration. Choose a fixed venue-wide **German or English email language**, independent of the guest's website language. It applies to verification emails, confirmed reservations, calendar attachments, and SMTP test emails. Existing installations default to German until changed.
6. **Complete and review the privacy and legal notices.** Replace every operator placeholder and describe your actual hosting, SMTP provider, temporary confirmation cookie, retention, and backups. Markdown previews help with presentation, not legal compliance. Existing customized legal notices are **not overwritten by upgrades**; review them when your practices change.
7. **Make a real test reservation.** Use the public HTTPS address, receive the verification email, follow its link, and check the confirmed reservation and final email. Also check the HTTP-to-HTTPS redirect and a backup before sharing your booking link.

## Features

### A straightforward guest experience

- **German and English booking pages** with a calendar, available start times, configurable playing duration, and an interactive table map.
- **Email-confirmed reservations.** Unconfirmed requests hold a table only until the configured deadline, then release it. PostgreSQL prevents overlapping reservations from claiming the same table.
- **A private confirmation receipt.** After verification, guests see their reservation reference, table, full start/end dates, time zone, status, and contact details. Access uses a separate signed, HttpOnly cookie valid for **30 minutes**; guest details and reservation lookup tokens are not placed in the receipt URL. Refreshing does not confirm again or resend email.
- **Useful calendar options.** Google Calendar, Outlook, and ICS exports help guests add a booking; the confirmed email includes a calendar attachment. These are imports, **not live synchronization**: they neither confirm a reservation nor automatically reflect later changes.
- **Readable email without remote assets.** Messages include HTML and equivalent plain text, the venue name and optional slogan, and links to the venue's privacy notice and this repository. No email logos, external fonts, images, or tracking pixels are loaded.

### Tools for your team

- **Administrator and cashier roles.** Administrators manage configuration and reservations; cashiers use the daily reservation overview. Both can create manual reservations with a guest's first and last name: these are immediately confirmed and do not require an email address.
- **Daily operations and exceptions.** Review the day's bookings; administrators can move, cancel, or delete reservations. Configure holidays and exceptional closures without silently deleting existing bookings.
- **Local staff-login protection.** Administrator and cashier sign-in use bundled ALTCHA proof of work, generated and verified on your server. No CAPTCHA account, CDN, cloud API, or extra Compose service is needed. It protects **staff sign-in only** and complements rate limits and strong passwords; it is not proof of identity or a replacement for multi-factor authentication. Reservation email still goes through your configured SMTP provider.

CueFlow does not process payments.

## Operations & backups

### Persistence and updates

PostgreSQL data, Caddy certificate state, and backups use persistent Docker volumes. Only Caddy publishes ports; the application and database are not directly exposed by the supplied Compose configuration.

**Do not run `docker compose down -v` on a deployment you want to keep. It deletes the database, certificate state, and backup volumes.** A normal rebuild does not require removing volumes.

```sh
# Inspect application, setup, HTTPS, and backup logs
docker compose logs --tail=100 web setup caddy backup

# Update from the repository after reviewing the release notes
git pull
docker compose config --quiet
docker compose up --build -d
```

Take a current backup and preserve `.env` before updating. Review [releases](https://github.com/Rocket-Quack/CueFlow/releases) for migration or deployment changes. Changing `POSTGRES_PASSWORD` in `.env` alone does not rotate a password in an already initialized PostgreSQL volume; coordinate database credential changes separately.

### Database backups

The backup service creates a PostgreSQL custom-format dump **when it starts**, then daily at **00:00 UTC**. Dumps live in the separate `backups` volume (normally `cueflow_backups`). Each run removes dumps that are **at least seven days old**; the live database remains usable during a backup.

```sh
# Check scheduled backups and list available dumps
docker compose logs --tail=50 backup
docker compose exec backup ls -lh /backups

# Create a backup immediately
docker compose exec backup /bin/sh /usr/local/bin/backup-db.sh once
```

The backup directory is restricted to its owner (`0700`), and dumps are created with owner-only permissions (`0600`). **These files are not encrypted.** They include guest contact details and any stored SMTP credentials. Secure the host and volume, encrypt copies as appropriate, and maintain an **off-server copy**. A backup on the same server is not disaster recovery.

Database dumps cover **the database only**—not `.env`, Caddy certificates, or other host files. Back those up separately with suitable secret protection.

Before restoring, stop public access and application writes, preserve the current database, and verify your chosen dump in an isolated PostgreSQL 17 instance. A restore can replace current data and reintroduce old bookings and credentials. After restoring, run:

```sh
docker compose run --rm setup
```

Do this **before reopening public access**, so initialization and overdue booking cleanup complete. Recheck configuration, SMTP, and a real booking afterward.

### Privacy and retention

Reservations are automatically deleted from the **active database after their end time**, normally within about a minute while the application is running; overdue cleanup also runs at startup. This does **not** remove copies in delivered emails, logs, calendar imports, or existing backups. Set and enforce retention for those separately.

Saved SMTP credentials reside server-side in a private database table; they are sensitive stored data, not a substitute for a secrets vault. Restrict database and backup access, account for your SMTP provider in the privacy notice, and protect `.env`. The short-lived receipt cookie and local CAPTCHA do not make a deployment automatically compliant with privacy law.

## Development

Use **Node.js 22+**, **PostgreSQL 17**, and an SMTP test service. Copy `.env.example` to `.env`, configure a local `DATABASE_URL`, set `APP_URL` to your local address, and replace the example credentials and secrets.

```sh
npm ci
node --env-file=.env --import tsx scripts/init-db.ts
npm run dev
```

The development server is available at `http://localhost:3000`. To check your changes:

```sh
npm run typecheck
npm test
npm run build
```

Database integration tests require **`TEST_DATABASE_URL`** pointing to a dedicated PostgreSQL 17 test database. Never point it at production or a database containing data you need to keep.

### CI and dependency security

The [CI workflow](https://github.com/Rocket-Quack/CueFlow/actions/workflows/ci.yml) runs type checking, tests with isolated PostgreSQL schemas and a local Mailpit SMTP service, and a production build. Check the actual workflow results rather than treating configuration as a guarantee of a passing build.

Dependabot is configured to propose updates for **npm, Docker images, and GitHub Actions**. Updates remain reviewable pull requests; **automatic merging is not enabled by this configuration**.

Repository administrators should enable **Dependabot alerts and Dependabot security updates** under **Settings → Advanced Security** (or **Code security and analysis**, depending on GitHub's interface). Those repository settings control vulnerability alerts and security-update PRs; a Dependabot configuration file alone does not enable them. Review security alerts and update deployed installations promptly.

## Contributing

Bug reports, deployment feedback, and focused pull requests are welcome.

- [Open an issue](https://github.com/Rocket-Quack/CueFlow/issues) with reproduction steps and relevant, redacted logs. Never include passwords, `.env`, guest details, or private database dumps.
- [Submit a pull request](https://github.com/Rocket-Quack/CueFlow/pulls) describing the change and how you checked it. Keep code and documentation in English and preserve the German and English application experience.

## License

CueFlow is free software licensed under the **GNU Affero General Public License v3.0**. If you modify the program and let users interact with it remotely over a network, the AGPL requires a prominent opportunity for those users to obtain the corresponding source of your modified version. Distribution can carry additional source and license obligations.

Read [LICENSE](LICENSE) for the binding terms. This summary is not legal advice.
