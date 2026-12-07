# Newsletter

Backend-only newsletter and email marketing platform, controlled through a
REST API and an MCP server. Runs on AWS (Lambda, SQS, EventBridge Scheduler,
SES) with MongoDB Atlas, in the EU.

Built so far is the scaffold: an empty system with a health check, in a
development and a production stage.

## Development

It needs Node.js 26 and pnpm.

```sh
pnpm install
pnpm verify   # Biome, knip, the type check, the tests, and the infrastructure synthesized
```

- [docs/roadmap.md](docs/roadmap.md): the order of the work, and what is
  still to decide.
- [docs/design.md](docs/design.md): how it works.
- [docs/decisions.md](docs/decisions.md): the choices behind the roadmap.
- [AGENTS.md](AGENTS.md): how coding agents work in this repo.

## License

[MIT](LICENSE).
