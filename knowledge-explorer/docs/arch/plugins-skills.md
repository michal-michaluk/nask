# Plugins & skills

Package plugins and skills are managed through pi's own settings so installs, enables, and
disables survive restarts and match the TUI.

## Plugins (`/api/plugins`)

- Uses pi's `SettingsManager` + `DefaultPackageManager` for global/project package install,
  remove, update, enable, disable.
- Disabling writes empty `extensions/skills/prompts/themes` arrays for that package entry.

## Skills (`/api/skills`)

- `GET /api/skills` uses `DefaultResourceLoader` so settings paths, package skills, and project
  `.agents/skills` are listed the same way the runtime sees them.
- `PATCH` toggles only the `disable-model-invocation` frontmatter key on the target `SKILL.md` —
  keep that surgical so user formatting survives.
- `POST /api/skills/install` shells through `npx skills add ... --agent pi`; project installs run
  with the selected cwd (`lib/npx.ts`).
- `GET/POST /api/skills/search` — skills.sh search.

## Skill lifecycle helpers in lib/

| Module | Purpose |
|--------|---------|
| `skills-service.ts` | Service facade over list/patch/install |
| `skill-lock.ts` | Per-skill locks against concurrent edits |
| `skill-updates.ts` | Detect and surface skill updates |
| `frontmatter.ts` | Surgical frontmatter edit for `disable-model-invocation` |
