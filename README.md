<div align="center">

<img src="https://raw.githubusercontent.com/kiron0/scafix/main/images/icon.png" alt="" width="96" height="96">

# Scafix

Set up any of 16 stacks with one command. Answer a few questions, and Scafix runs the stack's own CLI, installs the dependencies and sets up Git.

[Website](https://scafix.js.org) · [Stacks](https://scafix.js.org/stacks/) · [CLI reference](https://scafix.js.org/cli-reference)

</div>

## Pick a stack, not a generator

Run one command and choose from the list. You do not have to remember which `create-*` package a framework uses, or what its flags are called.

<img src="https://raw.githubusercontent.com/kiron0/scafix/main/images/pick.png" alt="Scafix lists 16 stacks in the terminal, with Next.js selected" width="800">

## Answer the same questions every time

Name, folder, package manager and Git come first for every stack. The questions after that belong to the stack you picked.

<img src="https://raw.githubusercontent.com/kiron0/scafix/main/images/ask.png" alt="Scafix asks for the project name, directory, package manager, Git, TypeScript and Tailwind CSS" width="800">

## Quick start

You need Node.js 22.22, 24.15 or 26 and newer. There is nothing to install.

```bash
npx scafix
```

Know what you want already? Say so, and Scafix only asks for the rest.

```bash
npx scafix create vite
npx scafix create nuxt --name content-site --package-manager pnpm
npx scafix create next --name dashboard --yes
```

`--yes` accepts every default, which makes it right for scripts and CI.

## Stacks

| Kind          | Stacks                                                  |
| ------------- | ------------------------------------------------------- |
| **Frontend**  | `vite`, `next`, `astro`, `sveltekit`, `nuxt`, `angular` |
| **Fullstack** | `remix`, `t3`                                           |
| **Backend**   | `nest`, `hono`, `express`, `fastify`, `elysia`          |
| **Mobile**    | `expo`                                                  |
| **Desktop**   | `tauri`                                                 |
| **Library**   | `npm`                                                   |

Express and npm packages have no official generator, so those two come from Scafix templates. Everything else is made by the framework's own CLI.

## Commands

| Command                 | What it does                                      |
| ----------------------- | ------------------------------------------------- |
| `scafix`                | Shows the list of stacks, then asks the questions |
| `scafix init`           | The same, without the introduction                |
| `scafix create <stack>` | Creates that stack                                |

## Options

These work with every stack. Each stack also has its own, listed in the [stack guides](https://scafix.js.org/stacks/).

| Option                     | Default               | Purpose                                     |
| -------------------------- | --------------------- | ------------------------------------------- |
| `-n`, `--name <name>`      | `my-project`          | Project name                                |
| `-d`, `--directory <dir>`  | The project name      | A new folder inside the current one         |
| `--package-manager <name>` | Detected, or `npm`    | `npm`, `pnpm`, `yarn` or `bun`              |
| `--git`, `--no-git`        | Asks. On with `--yes` | Create a Git repository                     |
| `-y`, `--yes`              | Off                   | Accept every default                        |
| `--debug`                  | Off                   | Show the commands that run, and full errors |

## Good to know

- Scafix never writes into a folder that already exists, or outside the current one.
- If a step fails, or you press Ctrl+C while it works, the unfinished project is removed.
- The official CLIs are downloaded when you run them, so you need a network connection.
- Elysia needs Bun, and running a Tauri app needs Rust. Scafix does not install either.
- Scafix collects nothing. The CLIs it runs may have their own telemetry.

## Links

[Website](https://scafix.js.org) · [Changelog](https://github.com/kiron0/scafix/blob/main/CHANGELOG.md) · [Report a bug](https://github.com/kiron0/scafix/issues) · [Contribute](https://github.com/kiron0/scafix/blob/main/CONTRIBUTING.md) · [MIT license](https://github.com/kiron0/scafix/blob/main/LICENSE)
