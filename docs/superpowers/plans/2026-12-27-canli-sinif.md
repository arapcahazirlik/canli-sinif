# Canlı Sınıf Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A single-teacher live classroom for up to 100 students, hosted on one rented server.

**Architecture:** An Express server owns every permission and all shared state. LiveKit carries audio and video. Browsers never publish LiveKit data: chat, raised hands, the open file and its page all go through the server, which relays them with the LiveKit server API. Caddy terminates HTTPS and routes `/rtc*` to LiveKit and everything else to the app.

**Tech Stack:** Node 22 (`node:sqlite`, `node:test`), Express 5, livekit-server-sdk, livekit-client, pdfjs-dist (legacy build), Vite, Playwright, Docker Compose, Caddy.

**Spec:** `docs/superpowers/specs/2026-12-27-canli-sinif-design.md`

## Global Constraints
- At most 100 students plus one teacher per lesson.
- Uploads: PDF, PNG, JPEG, WebP; 50 MB; type verified from content.
- Student tokens carry no publish permission. Every user-facing string is Turkish.

## Review Focus
1. Teacher's page reloads mid-lesson: lesson, shared file and page survive.
2. A student joins late: sees the current file, page and earlier chat.
3. Many students join at once: capacity holds under concurrent requests.
4. A removed student reuses an old token: is removed again.
5. Camera permission is denied: teacher gets a clear message and stays in the lesson.

### Task 1: Server
Files: `server/{config,store,auth,files,media,app,index}.js`, `test/app.test.js`
Produces `createApp({ config, store, media })`, with `media` as an injectable wrapper over LiveKit.
- [ ] Write failing API tests: login, lesson CRUD, entry code, token grants, capacity under concurrency, kick, mic grant/revoke, share state, upload type check, file access, chat.
- [ ] Implement until `npm test` passes; commit.

### Task 2: Web client
Files: `web/{index,ders,sinif}.html`, `web/src/{api,panel,student,teacher,stage,chat}.js`, `web/src/style.css`
Consumes the HTTP API of Task 1.
- [ ] Build the three pages; `npm run build` succeeds; commit.

### Task 3: End-to-end test
Files: `e2e/lesson.spec.js`
- [ ] Against a real LiveKit server with fake media: teacher starts, student waits then watches, file paging, late join, chat, hand, mic grant, kick, reload, end. Commit.

### Task 4: Deployment and load
Files: `Dockerfile`, `compose.yaml`, `Caddyfile`, `livekit.yaml`, `kur.sh`, `README.md`
- [ ] Image builds and the stack starts; load test with 100 subscribers for one hour shows no meaningful packet loss. Commit.
