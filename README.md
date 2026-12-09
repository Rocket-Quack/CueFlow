<p align="center">
  <img src="public/cueflow.png" alt="CueFlow" width="280" />
</p>

<h1 align="center">CueFlow</h1>
<p align="center"><strong>Weniger Reservierungschaos. Mehr Zeit fürs Spiel.</strong><br />Die selbst gehostete Online-Tischreservierung für dein Billardlokal.</p>
<p align="center">Version 1.1.0 · Deutsch & Englisch · Docker Compose · AGPL-3.0</p>

## Dein Lokal. Deine Tische. Dein Überblick.

Gäste wählen ihren Wunschtermin und reservieren direkt im interaktiven Raumplan. Dein Team behält den Spielbetrieb in der Tagesübersicht im Blick – auf deiner eigenen Infrastruktur.

- **Einfach buchen:** freie Termine, flexible Spieldauer und automatische Tischzuweisung oder gezielte Tischauswahl.
- **Raumplan nach Maß:** Tische, Wände und Fenster gestalten; Raumgröße anpassen und kleine Räume kompakt anzeigen.
- **Verbindlich bestätigen:** E-Mail-Bestätigung mit einstellbarer Frist von 15–30 Minuten. Unbestätigte Anfragen geben den Tisch danach wieder frei.
- **Termin mitnehmen:** Google Kalender, Outlook und ICS für Apple Kalender & Co.; nach Bestätigung kommt der bestätigte Termin als E-Mail-Anhang.
- **Teamarbeit ohne Chaos:** Administration zum Verschieben, Stornieren und Löschen; separate Kassenansicht mit Leserechten.
- **Dein Auftritt:** eigenes PNG-Logo, Datenschutz und Impressum als Markdown mit Vorschau, SMTP-Einstellungen mit Testmail.
- **Selbst gehostet:** PostgreSQL schützt vor parallelen Doppelbuchungen. Caddy übernimmt HTTPS und die Erneuerung der Let’s-Encrypt-Zertifikate.

## In wenigen Schritten starten

**Du brauchst:** einen Server mit Docker Compose, eine öffentliche Domain und einen SMTP-Mailserver. Die Domain muss per DNS auf den Server zeigen. TCP-Ports **80 und 443** müssen frei und erreichbar sein; UDP 443 ist optional für HTTP/3. Ein vorhandener AAAA-Eintrag muss ebenfalls auf den erreichbaren Server zeigen.

### 1. Projekt herunterladen

```sh
git clone https://github.com/Rocket-Quack/CueFlow.git
cd CueFlow
cp .env.example .env
```

### 2. `.env` ausfüllen

| Einstellung | Was eintragen? |
| --- | --- |
| `DOMAIN` | Deine Domain ohne `https://`, z. B. `billard.example.com` |
| `POSTGRES_PASSWORD` | Langes, zufälliges, URL-sicheres Datenbankpasswort |
| `SESSION_SECRET` | Zufälliges Geheimnis mit mindestens 32 Zeichen |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Eigene Admin-Zugangsdaten; Passwort mindestens 12 Zeichen |
| `CASHIER_USERNAME`, `CASHIER_PASSWORD` | Separate Kassen-Zugangsdaten; Passwort mindestens 12 Zeichen |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Zugangsdaten und erlaubter Absender deines Mailservers |

Für Port **587** normalerweise `SMTP_SECURE=false` (STARTTLS), für **465** `true` (direktes TLS). `APP_URL` und `DATABASE_URL` erzeugt Compose automatisch; die entsprechenden Beispiele in `.env` dienen nur der lokalen Entwicklung. Keine echten Zugangsdaten ins Repository übernehmen.

Ein sicheres Sitzungsgeheimnis erzeugen:

```sh
openssl rand -hex 48
```

### 3. Starten und einrichten

```sh
docker compose up --build -d
```

Öffne **`https://deine-domain.de`**. Den Teambereich erreichst du unter **`https://deine-domain.de/#team`** mit den Zugangsdaten aus `.env`.

Im Admin zuerst Öffnungszeiten, Spieldauern und Raumplan einrichten. Danach Logo, SMTP sowie Datenschutz und Impressum vervollständigen. Gespeicherte SMTP-Werte im Admin haben Vorrang vor `.env`; der Testmail-Button prüft die gespeicherte Konfiguration. Die Rechtstexte sind Vorlagen und müssen zu deinem Betrieb passen und geprüft werden.

## Gut zu wissen

- **Datensparsam:** Buchungen werden nach ihrem Ende automatisch aus der aktiven Datenbank gelöscht – bei störungsfreiem Betrieb innerhalb einer Minute, nach Ausfällen beim Neustart. E-Mails, Protokolle und Backups benötigen eigene Löschfristen.
- **Kalenderimport ist optional:** Er bestätigt keine Reservierung und wird bei späteren Änderungen nicht automatisch aktualisiert. Es gibt keine Zahlungsabwicklung.
- **Zugangsdaten schützen:** SMTP-Passwörter liegen serverseitig in einer privaten Datenbanktabelle. Datenbankzugriffe und Backups entsprechend absichern.
- **Daten erhalten:** Datenbank und Zertifikate liegen in Docker-Volumes. Regelmäßig sichern; **`docker compose down -v` löscht diese Daten**. Webserver und Datenbank sind nicht direkt öffentlich erreichbar.

## Automatische Backups

Compose sichert die gesamte PostgreSQL-Datenbank beim Start des Backup-Dienstes und anschließend täglich um **00:00 UTC**. Die Dumps liegen im separaten Docker-Volume **`backups`** (standardmäßig `<Projektname>_backups`). Bei jedem Lauf werden Sicherungen gelöscht, die mindestens **sieben Tage** alt sind. Der Datenbankinhalt bleibt während der Sicherung nutzbar.

```sh
docker compose logs --tail=50 backup
docker compose exec backup ls -lh /backups
docker compose exec backup /bin/sh /usr/local/bin/backup-db.sh once
```

Die Dumps enthalten auch Kontaktdaten und gespeicherte SMTP-Zugangsdaten. Das Volume ist nicht verschlüsselt: Host und Sicherungen entsprechend schützen und zusätzlich eine Kopie außerhalb dieses Servers aufbewahren. Die `.env` und Caddy-Zertifikate sind nicht Teil des Datenbank-Backups. **`docker compose down -v` löscht auch das Backup-Volume.** Nach einer Wiederherstellung vor dem öffentlichen Start `docker compose run --rm setup` ausführen, damit vergangene Buchungen erneut gelöscht werden.

Logs ansehen oder nach einem Update neu bauen:

```sh
docker compose logs --tail=100 caddy web setup
git pull
docker compose up --build -d
```

## Mitentwickeln

Node.js 22, PostgreSQL 17 und einen SMTP-Testserver bereitstellen, `.env` konfigurieren und die Datenbankverbindung für das Setup exportieren:

```sh
npm ci
node --env-file=.env --import tsx scripts/init-db.ts
npm run dev
```

Prüfungen: `npm run typecheck` und `npm test`. Datenbank-Integrationstests benötigen zusätzlich `TEST_DATABASE_URL`.

## Offen für dein nächstes Spiel

Fragen, Ideen oder Fehler? [Erstelle ein GitHub-Issue](https://github.com/Rocket-Quack/CueFlow/issues).

CueFlow ist freie Software unter der **GNU Affero General Public License v3.0**. Bei einem veränderten Netzwerkangebot gelten die Bereitstellungspflichten für den Quellcode. Siehe [LICENSE](LICENSE).
