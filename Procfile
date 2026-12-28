# Crystalith v2 — Overmind process file (bun run dev)
# Start with -N so Overmind does not inject $PORT; `-c slidev` lets the
# optional preview die without killing server/web.

server: bun --watch apps/server/src/server.ts
web: cd apps/web && bun run dev
slidev: cd packages/crystalith-slidev && bun run dev
