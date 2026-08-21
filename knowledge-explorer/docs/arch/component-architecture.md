# Component architecture

The UI is a shell with tabs and a sidebar, wrapping a chat workspace. All state that crosses
components lives in hooks; components stay presentation-focused.

## Shell

| Component | Role |
|-----------|------|
| `AppShell.tsx` | Layout + URL state + tab management (owns the tab bar and panel layout) |
| `TabBar.tsx` | Chat tab + open file tabs |
| `SessionSidebar.tsx` | Session tree (grouped by project) + FileExplorer |
| `FileExplorer.tsx` | File tree inside the sidebar |
| `FileViewer.tsx` | File content shown in a tab |

## Chat

| Component | Role |
|-----------|------|
| `ChatWindow.tsx` | Chat composition, event dispatch to hooks, completion sound wrapper |
| `ChatInput.tsx` | Input bar + model / thinking / tools / compact controls |
| `MessageView.tsx` | Renders one message (user / assistant / toolCall / toolResult) |
| `MarkdownBody.tsx` | Markdown renderer (GFM, math, mermaid, syntax highlighting) |
| `ChatMinimap.tsx` | Scroll minimap alongside the message list |
| `BranchNavigator.tsx` | In-session branch switcher |
| `TurnWrittenFiles.tsx` | Files the agent wrote in the current turn |

## Configuration modals (opened from the sidebar)

- `ModelsConfig.tsx` — edit `models.json` (models + provider auth status)
- `PluginsConfig.tsx` — installed package plugins
- `SkillsConfig.tsx` — loaded / searchable / installable skills

## Hooks own the state

| Hook | State |
|------|-------|
| `useAgentSession.ts` | messages + streaming + SSE + fork/navigate/reconciliation |
| `useAudio.ts` | completion sound + browser AudioContext unlock |
| `useDragDrop.ts` | shared drag/drop state |
| `useIsMobile.ts` | responsive breakpoint |
| `useTheme.ts` | theme state |

## Rules

- **Components don't fetch** — routes do; hooks orchestrate; components render.
- **ChatWindow is the only component that talks to `useAgentSession`** for agent events; it maps
  raw events into display state.
- **Completion sound is a user-gesture unlock**: browser autoplay policy requires an
  `AudioContext` unlock from a click/keypress (`ChatInput` calls the unlock hook; `ChatWindow`
  plays the tone on `onAgentEnd`). The toggle persists as `pi-sound-enabled` in `localStorage`.
- **File viewer is passive**: content comes from `/api/files` (allow-list) and refreshes
  automatically when the agent writes files.
