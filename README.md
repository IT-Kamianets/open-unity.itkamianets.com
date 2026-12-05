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
- **Agent**: the chat talks to the openUnity agent ([open-unity-cli](https://github.com/IT-Kamianets/open-unity-cli),
  `open-unity --serve`) through `@wawjs/ai-client`: `feature/agent/agent-link.service.ts` keeps one agent session
  per project, turns the agent's events into chat steps and shows its approval requests (Allow / Deny).
  The agent holds the model (Ollama, `qwen3.5:4b`) and the Unity, Assetra and Firebase tools. Set its address and
  token in _Settings -> Agent_ (the token is the file `~/.open-unity/token`). Start the agent with a `--cors`
  origin of this site, for example `open-unity --serve --cors http://localhost:4300`.
- **Remote control** (`feature/remote`): the computer with the Unity project (for example VRoom) is a *host*.
  In the desktop app, _Settings -> Agent -> This computer as a host_ registers it in Firestore
  (`openunity_hosts/{id}`, with `turns`, `events` and `approvals` below it) and keeps a heartbeat. On any other
  device choose _Agent on another device_ and pick the host. A message becomes a `turn`, the host gives it to its local
  agent (`@wawjs/ai-client`) and writes the answer as `events`; both sides listen with `onSnapshot`. The agent's
  approval questions (Allow / Deny) travel back the same way, and the last scene the agent read is shown in the chat.
  Only the owner can read or write any of it (`firebase/firestore.rules`; publish the whole file again). Needs on the
  host: the agent running (`OPEN_UNITY_PROJECT=<VRoom folder> open-unity --serve`) and the app open and signed in.
  Pure protocol logic: `node --test tools/remote-protocol.test.mjs`.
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
