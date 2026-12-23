# TVFS — TomasekValla Filestream System

Self-hosted, open source file sharing: upload a file, get a link. No cloud, no recompression, no company in between.

[![Vibecoded with Claude](https://img.shields.io/badge/vibecoded%20with-Claude-D97757?style=flat-square)](https://claude.ai) [![Vibecoded with Antigravity](https://img.shields.io/badge/vibecoded%20with-Antigravity-4285F4?style=flat-square)](https://antigravity.google/)

Most file sharing services recompress what you upload and keep it long after you are done with it. TVFS stores files
byte for byte as uploaded, streams them at full quality and deletes them when you say so, on hardware you own. The long
version is in the [whitepaper](web/whitepaper.pdf).

- **Uploads** in parallel chunks that resume after a dropped connection; whole batches with one page and a ZIP download
- **Links that expire**, from five minutes to weeks
- **Players and readers**: audio, video, text and Markdown, right behind the link
- **Users Only** shares that open only after a login
- **Accounts** in three tiers, hashed passwords, rate limits
- **Your own name** in pages and links; every setting is in one `.env` file
- **Desktop app and command line**: [naTiVeFS](https://github.com/TomasekValla/naTiVeFS) works with your server too

This repository is generated from the code of the original instance and holds everything you need to run your own.

## What you need

- A Linux server (or any machine) with Docker and the Docker Compose plugin
- A domain pointing at it, and HTTPS in front of TVFS (see [HTTPS](#https)). For a quick test on your own network an
  IP address and plain http work too.
- Disk space for the uploads

## Start

```bash
git clone https://github.com/TomasekValla/TVFS.git && cd TVFS
cp .env.example .env
nano .env                      # at least TVFS_PUBLIC_URL, TVFS_BRAND and TVFS_NAME
docker compose up -d --build
```

TVFS now listens on port 8080 (`TVFS_HTTP_PORT`). Open `TVFS_PUBLIC_URL` in a browser: you see the upload page.

### Add an account

```bash
docker compose run --rm backend node scripts/add-user.js Alice 3
```

It asks for a username and a password (not shown while typing) and prints a line. Paste that line into `.env`, between
the single quotes of `TIER3_USERS=''` (several accounts comma separated; the quotes must stay), then `docker compose up -d`. Tiers: 1 = user, 2 = more space and
longer links, 3 = admin. The name (`Alice`) is only a label; people log in with the username and password.

## Settings

Everything is in `.env`; `.env.example` explains each line. The most important:

| Setting | What it does |
| --- | --- |
| `TVFS_PUBLIC_URL` | The address of TVFS. Every link starts with it, so set it before the first upload. |
| `TVFS_CONTENT_URL` | Optional second domain only for the uploaded files. Recommended for a public instance: an uploaded HTML or SVG file then never runs as a page of TVFS. |
| `TVFS_BRAND`, `TVFS_NAME` | Your name in the title, in shared links and on batch pages. |
| `TVFS_PRIVACY_URL` | Your privacy page. The included `web/privacy.html` has placeholders: fill them in. |
| `TVFS_BEHIND_CLOUDFLARE`, `TVFS_TRUSTED_PROXY` | Where the visitor's real address comes from (rate limits and the log need it). |
| `HOST_DISABLED` | The shared guest account (username `host`, password = today's date) is off by default. |

After changing `.env`: `docker compose up -d`.

## HTTPS

TVFS itself speaks plain http on `TVFS_HTTP_PORT`; put something in front of it that does HTTPS:

- **Cloudflare tunnel**: point the tunnel at `http://localhost:8080` and set `TVFS_BEHIND_CLOUDFLARE=1`.
- **A reverse proxy** (Caddy, Nginx Proxy Manager, Traefik, nginx with certbot): proxy your domain to port 8080, allow
  large request bodies (at least 100 MB; uploads are sent in chunks) and long timeouts, and put the proxy's address in
  `TVFS_TRUSTED_PROXY`. If the proxy runs on the same machine, set `TVFS_BIND=127.0.0.1` so port 8080 is not open to
  everyone.

Logins need HTTPS: the login cookie is `Secure`. Only when `TVFS_PUBLIC_URL` starts with `http://` does TVFS use a
plain cookie, which is fine for a test at home but sends passwords unencrypted.

## Where things are

| Path | What |
| --- | --- |
| `data/web/files/` | The uploaded files and generated pages (players, readers, batch pages) |
| `data/state/` | The file registry, upload history, logs |
| `data/protected/` | Files of "Users Only" shares |
| `data/chunks/` | Uploads in progress |
| `web/` | The pages (upload page, admin page, privacy page) |
| `backend/` | The server (Node.js) |

**Back up `data/` and `.env`.** Expired files are removed automatically.

## Updating

`git pull`, then `docker compose up -d --build`. `.env` and `data/` are never part of the repository. If you edited a page such
as `web/privacy.html`, keep your copy: `git stash` before the pull, `git stash pop` after it.

## naTiVeFS

The naTiVeFS app and its command line client can use your instance: choose it in the app's settings or log in with
`nativecli login --instance https://files.example.com`.

## Adding your own routes

Do not edit `backend/index.js`: put a `backend/extensions.js` next to it and TVFS loads it. It exports `corsPaths` (a
RegExp of your paths other websites may call), `corsOrigins` and `ownParsers` (arrays, may be empty), `mount(app)` for
Express routes and `attach(app, server)` for sockets. Run `docker compose up -d --build` afterwards.

## Changes and issues

The code is replaced by an automatic nightly build whenever the original changes, so pull requests cannot be merged
directly; open an issue instead, or fork it.

## Licence and credits

Open source: fork it, host it, do what you want with it. TVFS is made by [TomasekValla](https://github.com/TomasekValla). The fonts in `web/fonts/` and `web/vendor/fonts/`
are under the SIL Open Font License; the scripts in `web/vendor/` keep their own licences (see `web/vendor/VERSIONS.txt`).
