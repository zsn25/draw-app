# DrawSync

A real-time collaborative whiteboard. Everyone in a room draws on the same board, sees each change instantly, and finds the board exactly as they left it after a refresh.

![A DrawSync board: two rectangles labelled You and Teammate, connected to a circle labelled Live sync](docs/screenshot-board.png)

## Features

- **Real-time collaboration**: shapes, edits and erases are broadcast to everyone in the room over WebSockets, with a live participant count.
- **Saved automatically**: every change is stored in PostgreSQL *before* it is broadcast, so a refresh or a late joiner always sees the full board.
- **Drawing tools**: rectangles, circles, freehand pencil and text. Move, resize, erase, undo and redo.
- **Infinite canvas**: pan and zoom. Shapes are stored in world coordinates, so they keep their place at any screen size.
- **Accounts and rooms**: sign up, sign in with JWT, create a room or join one by its ID.

## How it works

```mermaid
flowchart LR
    Browser["Next.js frontend<br/>(canvas engine)"] -- "sign up / sign in,<br/>create room, load shapes" --> HTTP["HTTP API<br/>Express + JWT"]
    Browser <-- "draw / edit / erase<br/>(WebSocket)" --> WS["Real-time server<br/>ws"]
    HTTP --> DB[("PostgreSQL<br/>via Prisma")]
    WS -- "save first,<br/>then broadcast" --> DB
```

1. The user signs in through the **HTTP API**, which returns a JWT.
2. The frontend opens a **WebSocket** with that token. The server verifies it and joins the user to the room.
3. When someone draws, the canvas sends the shape as a message. The WebSocket server **saves it to PostgreSQL first, then sends it to everyone else in the room**.
4. When a board opens, the frontend loads all saved shapes from the HTTP API and draws them in place.

## Tech stack

| Area | Technology |
|---|---|
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS, HTML Canvas |
| HTTP API | Node.js, Express, JSON Web Tokens, bcrypt, Zod |
| Real-time | Node.js, `ws` WebSocket server |
| Database | PostgreSQL, Prisma ORM |
| Monorepo | Turborepo, pnpm workspaces |
| AI service (optional) | Python, FastAPI |

## Project structure

```
apps/
  excelidraw-frontend/   Next.js app; the canvas engine is in draw/Game.ts
  http-backend/          Express API: auth, rooms, saved shapes (port 3002)
  ws-backend/            WebSocket server for real-time sync (port 8081)
  ml-backend/            Optional Python AI service (port 3003)
packages/
  db/                    Prisma schema, migrations and client
  common/                Shared Zod schemas for request validation
  backend-common/        Shared backend config (JWT secret)
  ui/, eslint-config/, typescript-config/
```

## Running it locally

### Prerequisites

- **Node.js 22.9 or later** (tested on Node 26). The backends load their `.env` with `--env-file-if-exists`, which needs 22.9+.
- **pnpm 9**: `npm install -g pnpm@9`
- **PostgreSQL**, running locally or hosted.

### 1. Install dependencies

```bash
pnpm install
```

### 2. Set up the database

Create `packages/db/.env`:

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/drawsync"
```

Then create the tables and generate the Prisma client:

```bash
cd packages/db
pnpm exec prisma migrate deploy
pnpm exec prisma generate
```

### 3. Configure the backends

Copy `.env.example` to `.env` in both `apps/http-backend` and `apps/ws-backend`, then set:

- `DATABASE_URL`: the same database as above.
- `JWT_SECRET`: a random value, **the same in both files**. Generate one with:

  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```

The backends refuse to start if `JWT_SECRET` is missing, shorter than 16 characters, or left as the example placeholder.

### 4. Start the servers

Run each one in its own terminal, from the repository root:

```bash
cd apps/http-backend && pnpm dev          # HTTP API on http://localhost:3002
cd apps/ws-backend && pnpm dev            # WebSocket server on ws://localhost:8081
cd apps/excelidraw-frontend && pnpm dev   # Frontend on http://localhost:3001
```

Open **http://localhost:3001**, create an account and start a room. To see real-time sync, open the same room in a second browser window.

### Optional: AI service

`apps/ml-backend` is a separate FastAPI service on port 3003 that powers the AI tools page. Use **Python 3.11**: its pinned packages, such as numpy 1.24, don't install on much newer versions. See [apps/ml-backend/README.md](apps/ml-backend/README.md). The whiteboard works without it.

## Roadmap

- Token expiry and sign-out
- API tests and an end-to-end test for draw → refresh → shape still in place
- Continuous integration with GitHub Actions
- Live deployment
- Live cursors and shareable room links

## Author

Built by [Zeeshan Anjum](https://github.com/zsn25).
