# Architecture

Students, the projector and the teacher each open a web page. All of them
connect to one server, which runs every game. For diagrams, see
[How the pieces connect](INTERACTIONS.md).

## How an action works

1. A student taps a button, and the page sends a request to the server.
2. The server checks that the student may do it, and the rules engine works
   out the result.
3. The server saves the result to the database.
4. The server sends every screen its new view of the game.

The page never changes the game itself. This stops cheating and keeps every
screen the same.

## Who sees what

The server sends each screen only what its viewer may see. For example, a
secret bid goes only to its own team and the teacher until the auction ends.

## Signing in

- **Students** join with a room code and a username. They get a PIN to come
  back with on any device.
- **Teachers** sign up with an invite code.
- **The projector** opens from a private link in the teacher's console.

## The code

| Folder            | What it holds                                       |
| ----------------- | --------------------------------------------------- |
| `apps/web`        | The web pages (React)                               |
| `apps/server`     | The server (Express, Socket.IO)                     |
| `packages/engine` | The game rules, with no network or database code    |
| `packages/shared` | Types and checks that the pages and server both use |
| `packages/idle`   | The rules of the separate idle-builder sandbox      |
| `scenarios`       | Game data                                           |

The database is Postgres. On your computer it is PGlite, which needs no setup.

## Where it runs

The live site runs on a DigitalOcean droplet, with its database on Neon. A
push to `main` updates it after the checks pass. Pull requests get a preview
on Vercel. See the [droplet runbook](../deploy/droplet/README.md).
