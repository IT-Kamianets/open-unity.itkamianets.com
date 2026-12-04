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
- **Agent** (`feature/chat/mock-agent.ts`): still a scripted `AsyncGenerator<AgentEvent>`. Write
  another generator with the same signature to connect a real agent.
- Deleting an account asks for the password again (Firebase requires a fresh sign-in).

## Commands

```powershell
npm install
npm start          # http://localhost:4200
npm run build      # prerendered site in dist/app/browser
```

Deploys to GitHub Pages through `.github/workflows` (domain in `CNAME`). Deep links such as
`/app/projects/:id` work through the prerendered `404.html` fallback.
