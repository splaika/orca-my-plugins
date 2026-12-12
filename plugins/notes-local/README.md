<div align="center">

# <img src="assets/icon.png" alt="" width="40" align="absmiddle"> Obsidian Notes for Orca

**Your Obsidian vault in Orca's sidebar, with the open note filling the whole panel**

[![Orca plugin](https://img.shields.io/badge/Orca-plugin-7C5CDC?style=for-the-badge)](https://github.com/stablyai/orca)
[![No build step](https://img.shields.io/badge/TypeScript-no%20build%20step-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](#-how-it-works)
[![Obsidian](https://img.shields.io/badge/Reads-Obsidian%20vaults-7C3AED?style=for-the-badge&logo=obsidian&logoColor=white)](https://obsidian.md/)

<img src="assets/cover.png" alt="The plugin's name next to a side panel showing a note: its tags, sections with color bands, an image and the notes linking to it" width="820">

</div>

---

## ✨ What this is

An Orca plugin that reads the notes of an Obsidian vault in the sidebar, without leaving Orca.

| | Feature | What it does |
|---|---|---|
| 📖 | **Full-panel reading** | The open note fills the panel; the tree and the search are a segment away, with back and forward like a browser |
| 🧾 | **Orca's Markdown** | Nested lists, links, tables and code |
| 🪨 | **Speaks Obsidian** | Shows the properties, draws callouts and tasks, hides `%% comments %%`, and turns `[[links]]` to notes and files into buttons that open them, where they are in the text |
| 🖼️ | **Images and READMEs** | Images show in the note, and a README keeps its centered blocks, its sizes and its badges |
| 🧩 | **Mermaid flowcharts** | Drawn in the note, in Orca's light or dark colors |
| 📎 | **Files** | A linked or attached file (`[[hours.json]]`, `attachments`) opens in its app; never one that could run code |
| 🔗 | **Backlinks** | Under each note, the notes linking to it; a link to a note that does not exist shows, but cannot be pressed |
| 🎨 | **Sections that stand apart** | Each `##` gets a color no other section of the note has, which its subheadings carry too; a switch on the vaults page turns the lines off |
| 🗂️ | **Several vaults** | Added with the folder picker or by pasting the path, and switched from the panel's head |
| 🔄 | **Up to date** | When a note changes on disk, the tree and the open note follow |
| 🔎 | **Search** | By name and by content as you type, grouped by folder, or by `#tag` from the vault's tags |
| ↗️ | **Open in Obsidian** | Opens the note in the app, even when the added folder is a subfolder of the vault |
| 🌍 | **In Orca's language** | English, Spanish, Korean or Japanese |

---

## 📦 What it includes

| Part | What it holds |
|---|---|
| `orca-plugin.json` | The manifest: the Obsidian panel, the worker, the icon and cover, and the `trusted-worker` access with its own storage |
| `src/protocol.ts` | The contract between the panel and the worker |
| `src/markdown/` | The Markdown reading: a note's text into the segments the panel draws (`segments.ts`) |
| `src/panel/` | The panel (`panel.tsx`), the texts in English, Spanish, Korean and Japanese (`i18n.ts`) and the scenarios of `orca plugin check` (`panel.check.ts`) |
| `src/worker/` | The worker (`worker.ts`): vaults, search, backlinks and file watching, plus path handling, the folder picker and the drawing of Mermaid flowcharts and badges |
| `assets/` | The icon, the cover and the social preview, and the script that draws them (`draw-images.ps1`) |
| `site/` | The [project's page](https://moilolon.github.io/orca-obsidian-notes/): a cover and the code reference, made with TypeDoc |
| `.github/` | The `checks.yml` and `pages.yml` workflows, the labeler, Dependabot and `CODEOWNERS` |
| `*.test.ts`, `*.test.tsx` | The tests, next to each module |

---

## 🧭 How it works

- **Two parts.** The panel runs inside Orca, with no access to the disk; the worker runs in
  Node and is the only part that reads the vaults. They talk through a contract in
  `src/protocol.ts`.
- **No build step.** Orca loads the `.ts` and `.tsx` files as they are; `node_modules` only
  brings the development types.
- **Read-only.** It never writes to a vault. It keeps the list of vaults and, when it runs
  from a development folder, a copy of the images it shows and the pictures it draws in its
  `cache/` folder (up to 200 MB). Installed, it writes nothing: images, badges and diagrams
  show as text until Orca can show pictures a plugin makes.
- **Only the added vaults.** The worker refuses any path that leaves one, symbolic links
  included. It makes no network calls: nothing leaves the machine.

---

## ⚙️ Configuration

| Name | What it is |
|---|---|
| Orca `>=1.4.246` | The version the plugin needs (`engines.orca` in the manifest) |
| Access | `trusted-worker`, and `storage:own` for the list of vaults; Orca asks for the approval on install |
| Vaults | Added in the panel's settings with the folder picker or by pasting the path; no environment variables |
| Limits | Notes up to 1 MiB, 4000 entries in the tree (2000 of them open at once), 50 search results, 50 backlinks, images up to 10 MiB and a 200 MB image cache |

---

## 🚀 Getting started

```bash
orca plugin install moilolon/orca-obsidian-notes
```

Orca shows the access the plugin asks for and the command to approve it. Then open the
**Obsidian** panel in the right sidebar and pick the vault's folder in its settings. To work on
the plugin, install it from a clone with `orca plugin install .` (with `node_modules` left
out), and again after each change: Orca installs a copy of the folder.

---

<div align="center">
<sub><a href="https://moilolon.com">moilolon.com</a> · <a href="https://github.com/moilolon">@moilolon</a></sub>
</div>
