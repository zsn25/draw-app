# DrawSync

A real-time collaborative whiteboard. Everyone in a room draws on the same board, sees each change instantly, and finds the board exactly as they left it after a refresh.

![A DrawSync board with a launch plan drawn on it, and the drawing tools below](docs/screenshot-board.png)

## Features

- **Real-time collaboration**: shapes, edits and erases are broadcast to everyone in the room over WebSockets, with a live participant count.
- **Live cursors**: see where everyone else is pointing, with the name on their account. Positions are passed on, never saved.
- **Saved automatically**: every change is stored in PostgreSQL *before* it is broadcast, so a refresh or a late joiner always sees the full board.
- **Drawing tools**: rectangles, diamonds, circles, arrows, lines, freehand pencil and text. Choose colors, line styles, corners and opacity. Move, resize, duplicate, reorder and erase them, several at once if you like. Undo and redo.
- **Files and pictures**: save a board to a file and open it on another, open Excalidraw files, and export a drawing as PNG or SVG.
- **Light and dark theme**, and a page color and pattern for each board.
- **Infinite canvas**: pan and zoom. Shapes are stored in world coordinates, so they keep their place at any screen size.
- **Accounts and rooms**: sign up, sign in with JWT, create a room or join one by its ID.
- **Share links**: the Share button copies the board's link. Someone new can sign up from it and land on that board. Boards aren't private: anyone with an account can open one by its ID.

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
tests/                   Playwright API and browser tests
docker-compose.yml       Local PostgreSQL
```

## Running it locally

### Prerequisites

- **Node.js 22.9 or later** (CI runs Node 22 and 26). The backends load their `.env` with `--env-file-if-exists`, which needs 22.9+.
- **pnpm 9**: `npm install -g pnpm@9`
- **PostgreSQL**: the easiest way is Docker (`docker compose up -d --wait` in the repository root starts PostgreSQL 17 with the settings below). Any local or hosted PostgreSQL also works.

### 1. Install dependencies

```bash
pnpm install
```

### 2. Set up the database

Copy `packages/db/.env.example` to `packages/db/.env`. Its `DATABASE_URL` matches the Docker database; change it if you use your own.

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

`apps/ml-backend` is a separate FastAPI service on port 3003 that powers the AI tools. Use **Python 3.11**: its pinned packages, such as numpy 1.24, don't install on much newer versions. See [apps/ml-backend/README.md](apps/ml-backend/README.md).

The AI features are hidden unless the frontend knows where the service is. To turn them on, create `apps/excelidraw-frontend/.env.local` with `NEXT_PUBLIC_ML_URL=http://localhost:3003` and restart the frontend. The whiteboard works without it.

## Deploying

The three servers are configured only through environment variables, so they can run on any host that runs Node.js.

| Service | Build | Start | Environment variables |
|---|---|---|---|
| HTTP API (`apps/http-backend`) | `pnpm install && pnpm --filter http-backend build` | `pnpm --filter http-backend start` | `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN` (the frontend's address), `PORT` (usually set by the host) |
| WebSocket server (`apps/ws-backend`) | `pnpm install && pnpm --filter ws-backend build` | `pnpm --filter ws-backend start` | `DATABASE_URL`, `JWT_SECRET` (**the same as the API's**), `PORT` |
| Frontend (`apps/excelidraw-frontend`) | `pnpm install && pnpm --filter excelidraw-frontend build` | `pnpm --filter excelidraw-frontend start`, or a Next.js host | `NEXT_PUBLIC_HTTP_URL` (the API's `https://` address), `NEXT_PUBLIC_WS_URL` (the WebSocket server's `wss://` address), optionally `NEXT_PUBLIC_ML_URL` |

- The `NEXT_PUBLIC_*` variables are built into the frontend, so set them **before** building, and rebuild after changing them.
- Create the database tables once with `pnpm exec prisma migrate deploy` in `packages/db`, with `DATABASE_URL` pointing at the hosted database. Run it again after pulling new migrations.
- Both backends answer `GET /health` for the host's health checks.
- On [Render](https://render.com), [`render.yaml`](render.yaml) creates both backends at once: in the dashboard choose **New → Blueprint** and pick this repository. It generates one shared `JWT_SECRET` and asks for `DATABASE_URL` and `CORS_ORIGIN`. Free Render services sleep when idle, so the first request after a pause can take up to a minute.
- To run the test suite against a deployment, set `PW_BASE_URL` to the frontend, `TEST_HTTP_URL` to the API and `TEST_WS_URL` to the WebSocket server, then run `pnpm test`. No local servers are started then. The tests create accounts and rooms.

## Tests

The tests use [Playwright](https://playwright.dev) and need the database running (steps 2 and 3 above). They start the three servers themselves, or reuse the ones you already have running.

```bash
pnpm exec playwright install chromium   # once, downloads the test browser
pnpm test                               # everything
pnpm test:api                           # API and WebSocket tests only (no browser)
pnpm test:browser                       # the end-to-end browser test only
```

To use a browser you already have instead of downloading one, set `PW_CHANNEL=msedge` or `PW_CHANNEL=chrome`.

- **API tests** (`tests/api.spec.ts`) cover:
  - sign-up and sign-in, including 400s with a message for invalid input, 409 for a taken email or room name, and one 401 for a wrong password or an unknown email;
  - clean 401s for missing, forged or old-secret tokens;
  - health checks, and a clean 500 instead of a crash when the database can't be reached;
  - the WebSocket server refusing bad tokens, writes before joining a room, and nonexistent rooms;
  - a shape reaching another client and being saved;
  - a cursor reaching the others in the room under the account's name, and not being saved;
  - the backends refusing a weak `JWT_SECRET`.
- **Browser tests** (`tests/board.spec.ts`):
  - sign in, create a room, draw a rectangle, check it appears live in a second tab, then reload and check it is drawn again in the same place;
  - with a login the server rejects, check the board sends the user to sign in, even if the server's close signal is lost, and back to the board afterwards;
  - copy a board's link with the Share button, including when the browser blocks copying, and follow one as someone new through sign-up to the board;
  - see another person's cursor at the right spot at any zoom, and see it go when they leave or stop moving;
  - shapes land under the pointer, the people counter follows others joining and leaving, and the board opens without sliding;
  - the background grid covers the whole board and moves with the drawing;
  - Export image saves a picture of the whole drawing, without the grid, and says so when there is nothing to save;
  - boards save to files and open again, Excalidraw files open, and the theme, page and shape styles work;
  - Undo and Redo change only what you did yourself, for everyone, and leave alone what someone else has changed since.

Every push to `main` and every pull request runs the build and all tests on Node 22 and 26 in [GitHub Actions](.github/workflows/ci.yml), against PostgreSQL started from `docker-compose.yml`.

## Roadmap

- Token expiry and sign-out
- Live deployment

## Author

Built by [Zeeshan Anjum](https://github.com/zsn25).
