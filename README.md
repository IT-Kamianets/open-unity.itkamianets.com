# OpenUnity

Open AI workspace: organize your projects and build them with a Claude Code-style coding agent.
Built on the [`ngx-default`](https://github.com/WebArtWork/ngx-default) template (Angular 22, Tailwind, SSR prerender).

## Pages

| Route               | Page                                      | Rendering   |
| ------------------- | ----------------------------------------- | ----------- |
| `/`                 | Landing page (website only)               | Prerendered |
| `/auth`             | Sign in / Sign up                         | Prerendered |
| `/app/projects`     | Projects list, search, create, delete     | Browser     |
| `/app/projects/:id` | Agent chat (tool steps, diffs, plan/edit) | Browser     |
| `/app/settings`     | Profile, appearance, account              | Browser     |

`/app/**` is protected by `authGuard`. Layouts: `layouts/site` (topbar + footer) and
`layouts/workspace` (sidebar).

## Demo mode (no backend yet)

- **Auth** (`feature/auth/auth.service.ts`): accounts are profiles in `localStorage`; passwords are
  validated but never stored. Replace `signIn` / `signUp` with API calls.
- **Projects** (`feature/projects/projects.service.ts`) and **chats** (`feature/chat/chat.service.ts`)
  are stored in `localStorage` per user.
- **Agent** (`feature/chat/mock-agent.ts`): a scripted `AsyncGenerator<AgentEvent>`. Write another
  generator with the same signature to connect a real agent.

## Commands

```powershell
npm install
npm start          # http://localhost:4200
npm run build      # prerendered site in dist/app/browser
```

Deploys to GitHub Pages through `.github/workflows` (domain in `CNAME`). Deep links such as
`/app/projects/:id` work through the prerendered `404.html` fallback.
