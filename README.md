# OpenUnity

Open AI workspace: organize your projects and build them with a Claude Code-style coding agent.
Built on the [`ngx-default`](https://github.com/WebArtWork/ngx-default) template (Angular 22, Tailwind, SSR prerender).

## Pages

| Route               | Page                                      | Rendering   |
| ------------------- | ----------------------------------------- | ----------- |
| `/`                 | Door: signed in -> projects, else sign-in | Prerendered |
| `/auth`             | Sign in / Sign up (animated 3D room)      | Prerendered |
| `/welcome`          | Landing page (website only)               | Prerendered |
| `/features`, `/how-it-works`, `/open-source` | Website pages (also under `/app`) | Prerendered |
| `/app/projects`     | Projects list, search, create, edit, pin  | Browser     |
| `/app/projects/:id` | Agent chat (tool steps, diffs, plan/edit) | Browser     |
| `/app/settings`     | Profile, appearance, account              | Browser     |

`/app/**` is protected by `authGuard`. Layouts: `layouts/site` (topbar + footer) and
`layouts/workspace` (sidebar). Languages: Ukrainian and English.

## Firebase

OpenUnity is a **web app inside the shared Firebase project `vroom-8ef42`**, next to VRoom and
Assetra, so the same people can sign in everywhere. The config is in
`src/environments/environment.prod.ts` (public values).

- **Auth** (`feature/auth/auth.service.ts`): Firebase Authentication with email and password.
  Enable "Email/Password" in the console and add the site domain to _Authentication -> Settings ->
  Authorized domains_.
- **Data** (`feature/projects`, `feature/chat`): Firestore collections `openunity_users`,
  `openunity_projects` and `openunity_projects/{id}/messages`. Everything starts with `openunity_`.
- **Rules**: all apps share one rules file. `firebase/firestore.rules` holds the **complete**
  merged set (VRoom + Assetra + OpenUnity); paste it whole into _Firestore Database -> Rules_ and
  publish. Until then OpenUnity cannot read or write data.
- **Agent**: two interchangeable `AsyncGenerator<AgentEvent>` sources, chosen in _Settings -> Agent_.
  `feature/chat/ollama-agent.ts` streams a real model from Ollama (default `qwen3.5:4b` for everything; a second, stronger
  model can be set for code and longer requests) and `feature/chat/mock-agent.ts`
  is the scripted demo. A developer on `localhost` gets Ollama by default, visitors of the public site
  get the demo. It cannot touch files or the Unity Editor yet (that is for `ai-core` / `ai-unity`).
- **Ollama access**: the browser talks to Ollama directly. `http://localhost:*` is allowed by default; for
  another site set `OLLAMA_ORIGINS=<site origin>` on the Ollama host and restart it. Keep Ollama on
  `127.0.0.1` unless it is behind something that checks who is calling.
- `tools/ollama-benchmark.mjs` compares models (speed, GPU fit, Ukrainian, C#, tool calls); run it on
  the machine that hosts Ollama.
- Deleting an account asks for the password again (Firebase requires a fresh sign-in).

## Commands

```powershell
npm install
npm start          # http://localhost:4200
npm run build      # prerendered site in dist/app/browser
```

Deploys to GitHub Pages through `.github/workflows` (domain in `CNAME`). Deep links such as
`/app/projects/:id` work through the prerendered `404.html` fallback.

## Desktop (Electron)

The desktop app uses [`@capawesome/capacitor-electron`](https://capawesome.io/docs/sdks/capacitor/electron/);
the platform project lives in `electron/`.

```powershell
npm run electron:install     # once, installs electron/ dependencies
npm run electron:dev         # ng serve + Electron with live reload
npm run electron:run         # production build in Electron
npm run electron:pack        # installer for the current OS in electron/dist
npm run electron:pack:win    # also :mac and :linux (mac builds need macOS)
```

Releases and auto-update: bump `version` in `electron/package.json`, commit, then push a matching
tag (`git tag v1.0.1`, `git push origin v1.0.1`). `.github/workflows/electron-release.yml` builds
Windows (NSIS), macOS (dmg + zip) and Linux (AppImage + deb) and uploads them to the GitHub release.
Installed apps check that release on start and every 4 hours, download the update and install it on
quit. macOS auto-update only works for signed builds (see the secrets in the workflow).
