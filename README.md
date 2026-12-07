# Newsletter

Backend-only newsletter and email marketing platform, controlled through a
REST API and an MCP server. Runs on AWS (Lambda, SQS, EventBridge Scheduler,
SES) with MongoDB Atlas, in the EU.

Built so far, in a development and a production stage: an API with
subscribers, the consent log and the suppression list, behind API keys.

## Development

It needs Node.js 26 and pnpm.

```sh
pnpm install
pnpm verify   # Biome, knip, the type check, the tests, and the infrastructure synthesized
```

The tests run against a real MongoDB on your machine, which the first run
downloads.

- [docs/roadmap.md](docs/roadmap.md): the order of the work, and what is
  still to decide.
- [docs/design.md](docs/design.md): how it works.
- [docs/decisions.md](docs/decisions.md): the choices behind the roadmap.
- [AGENTS.md](AGENTS.md): how coding agents work in this repo.

## License

[MIT](LICENSE).
