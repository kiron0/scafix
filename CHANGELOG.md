# Changelog

## 2.0.0

### Breaking

- Scafix needs Node.js 22.22, 24.15, or 26 and newer.
- Expo's `default` template uses the latest SDK. Use `--template default@sdk-55` to stay on SDK 55.
- Tailwind CSS v3 can no longer be combined with shadcn, because shadcn needs v4. Scafix now stops before it creates anything.
- Names and folders that a shell could misread, such as `--help`, `~` or `a&b`, are rejected.

### New

- The Express and NPM package templates look up the newest versions that work together, run on your Node.js, and have been out for at least a week.
- Config files are TypeScript in TypeScript projects.
- Express projects come with error handling, a README and `.env.example`.
- T3 projects come with their local database.
- Yarn 2 and newer work with every stack.
- Questions you already answered with a flag are skipped, and `--yes` works without `--name`.
- Ctrl+C removes the unfinished project.

### Fixed

- Express, Fastify, NPM package, Vite with shadcn, Angular with zard/ui, Nuxt `ui` and `content`, Astro `docs`, and T3 with pnpm or Yarn did not work.
- Astro projects were left without dependencies on slow connections.
- A folder that appeared while you answered questions could be deleted if the scaffold failed.
- Generated Express APIs let clients overwrite record ids.
