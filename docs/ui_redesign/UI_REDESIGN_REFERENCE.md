# NEXUS UI Redesign & Grok-Style Background Blob Reference

## 1. Main Desktop UI Reference
![NEXUS Main Desktop UI Reference](./nexus_main_ui_ref.jpg)

## 2. Grok-Style Liquid Cosmic Blob & Mini Dynamic Island
![NEXUS Grok-Style Blob & Mini Dynamic Island Reference](./nexus_grok_blob_ref.jpg)

---

## Core Behavior Rules
1. **Zero-CMD One-Click Launch**: Opens straight into the NEXUS desktop app via silent launcher (`NEXUS.vbs`) with `windowsHide: true` / `CREATE_NO_WINDOW` — no visible `cmd.exe` terminal window.
2. **Never Show Both Main App & Floating Blob Together**:
   - Inside Main App: no floating blob window, no duplicate header pill.
   - Floating Mini Dynamic Island with Grok Blob appears **only** when you enter **Mini Mode** / minimize-to-background / press `Alt+Space`, or when a **background PC task** is actively running (e.g., `"Opening Antigravity · New project..."`).
3. **Persistent Chat History + SQLite FTS5 Search**: Sidebar `Ctrl+K` instant search across saved conversations (`Today`, `Previous 7 Days`), wired to `conversations` & `messages_fts`.
4. **Spacious Center Workspace**: Clean `Gemma 3:1B · Embedded Local` badge, `Mini Mode` toggle, collapsible right drawer closed by default, and floating glassmorphic composer.
