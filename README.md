<div align="center">

<img src="assets/icon.svg" alt="Dark Mode Userscript icon" width="112" height="112">

# Dark Mode Userscript

**Dim, warm or darken every website, and leave the ones that are already dark alone.**

[![CI](https://github.com/lucasvhol/dark-mode-userscript/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lucasvhol/dark-mode-userscript/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/package-json/v/lucasvhol/dark-mode-userscript?label=version&color=f5a524)](package.json)
[![License](https://img.shields.io/github/license/lucasvhol/dark-mode-userscript?color=f5a524)](LICENSE)
[![Userscript](https://img.shields.io/badge/userscript-install-f5a524)](https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/dist/dark-mode.user.js)

[Install](#install) · [Features](#features) · [Settings](#settings) · [How it works](#how-it-works) · [Compatibility](#compatibility) · [Known limitations](#known-limitations) · [FAQ](#faq) · [Development](#development)

</div>

---

Dark Mode Userscript puts one light filter over the whole page instead of rewriting its colors, so it works on any site and costs very little. Before it does, it looks at what the page really shows: a site that is already dark, or that you switch to its own dark theme, is left as it is.

Everything is set in a small panel with a live preview. Nothing leaves your browser: the script makes no network requests and keeps its settings in your userscript manager.

## Install

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. On Chrome or Edge, turn on **Allow user scripts** for the manager in `chrome://extensions` → **Details**.
3. Open this link and confirm:

   **[Install Dark Mode Userscript](https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/dist/dark-mode.user.js)**

4. Reload the tabs you already have open.

Your manager checks this repository for updates on its own.

> [!IMPORTANT]
> Use one dark mode at a time. Turn off Dark Reader, [Dark Background and Light Text](https://github.com/lucasvhol/Dark-Background-and-Light-Text-for-Chrome) or X.I.U's original script first, or pages get darkened twice.

## Features

| Area | What you get |
| :--- | :--- |
| **Theme detection** | Finds dark pages by looking at them, not by guessing from class names. Notices when a site changes its theme later, and remembers the answer so the next visit starts without a flash. |
| **Pictures** | Photos and videos keep their colors in Invert, including CSS backgrounds, `::before` and `::after` pictures, and pictures inside web components. Icons and dark see-through logos are inverted, so they stay visible. |
| **Dark areas** | Code blocks, dark headers and dark sections stay dark instead of turning into bright boxes. |
| **Text over pictures** | Captions and hero titles stay readable. |
| **Dialogs** | Modal dialogs and popovers are filtered too. Videos in fullscreen are shown as they are. |
| **Day and night** | Separate strengths for day and night, your own hours, and a different mode at night if you want one. |
| **Per site** | Auto, On or Off for each site, from the panel or the manager's menu. |

### Modes

| Mode | What it does | Good for |
| :--- | :--- | :--- |
| **Dim** | Lowers the brightness | Keeping every color as the site made it |
| **Warm** | Lowers the brightness and adds a warm tint. The default | Reading in the evening |
| **Invert** | Turns light pages dark, and keeps photos, videos and hues as they were | A real dark theme on sites without one |

## Settings

Open your userscript manager's menu and choose **Settings**. The same menu turns the current site on or off and switches the mode. Changes apply at once, without a reload.

| Section | Contains |
| :--- | :--- |
| **This site** | **Auto** skips the site if it is dark, **On** always filters it, **Off** never does |
| **Mode** | Dim, Warm or Invert, with sliders for the chosen one. Invert also has **Keep original hues** and a list of elements to leave alone, as CSS selectors |
| **Day and night** | When day and night start, whether to stay on during the day, and a different mode for the night |
| **All sites** | **Skip sites that are already dark**, **Only when the browser is in dark mode**, and the list of saved sites |
| **Experimental** | **Hide pages until they are ready**, **Use Dark Reader's fixes for single sites**, **Photo brightness** (all three Invert only) and **Contrast**. Off or neutral by default |

## How it works

- **Is the page dark?** The script looks at 16 points of the window, finds the background behind each one and goes with the majority. A dark header, hero image or dialog backdrop doesn't count as the page. It checks right before a frame is painted, and again when the page's theme, style sheets or address change.
- **What shouldn't be inverted?** In Invert mode only, it goes through the page's elements in idle time, in slices of about 5 ms. On a Wikipedia article with 10,000 elements that took 25 ms in total, and frame times didn't change. Dim and Warm skip this step.
- **What does "Hide pages until they are ready" do?** It shows a plain dark layer until the page's style sheets are in, its theme is known and the pictures in view have been checked, then fades it out. It never stays longer than the limit you set, 2 seconds by default. The script can't change what the browser shows before the page's first frame, so a blank tab can still be white for a moment.
- **What are the fixes for single sites?** Dark Reader keeps a list of about 250 sites with elements that its own invert filter gets wrong. The same list can be used here. Many entries are several years old, so on a site that has been redesigned since they can also make things worse.
- **What does it store?** Settings, in your userscript manager. For sites that turned out to be dark, also a one-letter note in that site's own storage, which goes away when you clear the site's data.

## Compatibility

| Platform | Support |
| :--- | :--- |
| Chrome with Violentmonkey | Tested |
| Edge, Brave and other Chromium browsers | Not tested, should work like Chrome |
| Tampermonkey | Not tested, should work |
| Firefox | Theme detection tested, but not inside a userscript manager |
| Safari | Not tested |

## Known limitations

- **Some dark headers turn light in Invert.** Keeping an area dark takes a filter of its own, which would misplace fixed elements inside it, such as a menu's backdrop. GitHub's header is one of those, so it is left to invert with the page.
- **Dark logos from another domain.** The browser doesn't let the script read those pictures, so they stay dark on the dark page.
- **Photos with dark text on them** are inverted together with the text. Otherwise the text would be lost.
- **Embedded frames** are filtered with the page, but the script doesn't look inside. Photos in them look like negatives in Invert. Video players are recognized and left alone.
- **Browser pages**, such as `chrome://` and the extension stores, are off limits to userscripts.

## FAQ

<details>
<summary><b>Nothing changes after installing</b></summary>

Reload the page: tabs that were open before, and sometimes the first page right after, don't have the script yet. On Chrome or Edge, check that **Allow user scripts** is on for your manager in `chrome://extensions` → **Details**.

</details>

<details>
<summary><b>A site is filtered although it is dark, or the other way around</b></summary>

Open the settings and set the site to **Off** or **On**. Then please [open an issue](https://github.com/lucasvhol/dark-mode-userscript/issues) with the address, so the detection can be improved.

</details>

<details>
<summary><b>A picture or area looks wrong in Invert</b></summary>

Add a CSS selector for it under **Mode** → **Elements to leave alone**. Clearing that box brings back the default list.

</details>

<details>
<summary><b>Start over with the default settings</b></summary>

Open the settings and press **Reset settings** at the bottom. Your saved sites are kept.

</details>

## Development

`scripts/build.py` joins the files in `src/` into `dist/`. Edit `src/`, never `dist/`: the build overwrites it. The built files are committed so they can be installed straight from GitHub, and CI fails when they are out of date.

Tests run it at document start in your installed Chrome, because theme detection needs a browser that really lays out the page.

```bash
npm install
python scripts/build.py          # rebuild dist/
python scripts/build.py --check  # verify the built file is current (CI)
npm test                         # syntax check plus browser tests
```

### Project structure

| Path | Purpose |
| :--- | :--- |
| `src/modules.json` | Module list and order; add new files here |
| `src/header.js` | Metadata block and credits |
| `src/settings.js` | Defaults, storage and validation, rules per site |
| `src/time-of-day.js` | Day and night: which mode and values apply now |
| `src/colors.js` | Colour parsing |
| `src/page-theme.js` | Decides whether the page is already dark |
| `src/page-style.js` | The page filter and its stylesheet |
| `src/elements.js` | Scans elements in Invert mode |
| `src/site-fixes.js` | Experimental: applies Dark Reader's fixes for single sites |
| `src/cover.js` | Experimental: hides the page while it loads |
| `src/watcher.js` | When to look at the page again |
| `src/menu.js`, `src/settings-panel.js` | Userscript menu and settings panel |
| `src/main.js` | Entry point |
| `dist/dark-mode.user.js` | The built userscript, also the install and update URL |
| `scripts/build.py` | Joins `src/` into `dist/` |
| `scripts/site_fixes.py` | Converts Dark Reader's list for the build |
| `vendor/darkreader/` | Dark Reader's `inversion-fixes.config` and license, unchanged. To update, copy [the current file](https://github.com/darkreader/darkreader/blob/main/src/config/inversion-fixes.config) over it and rebuild |
| `tests/dark-mode.test.js` | Small pages with one hard case each: theme detection, elements in Invert, the settings panel |
| `assets/` | Project icon, SVG source and PNGs |
| `.github/workflows/ci.yml` | Checks that `dist/` is current and runs the tests on every push and pull request |

All modules share one function scope, so a name declared in one is visible in the others.

### Contributing

- Read styles and sizes in idle time or right before a frame, never in a loop that also writes to the page.
- Don't put a filter on an element without `canFilter()`. Filters move fixed elements and trap menus.
- Add a page to the tests for every site that was judged wrong.
- Bump `version` in `package.json`; the build copies it to the header.

## Credits

Inspired by [Dark Mode (护眼模式)](https://github.com/XIU2/UserScript) by [X.I.U](https://github.com/XIU2), and started from its code. The three modes, the day and night settings and a few site fixes come from there; the interface and the detection are new.

Ideas from [Dark Reader](https://github.com/darkreader/darkreader) (sampling the page to find its theme, a dark layer while a page loads) and [Midnight Lizard](https://github.com/Midnight-Lizard/Midnight-Lizard) (processing visible elements first, image brightness). No code from either is included, but the experimental fixes for single sites are Dark Reader's list, © Dark Reader Ltd., [MIT](vendor/darkreader/LICENSE).

## License

[GPL-3.0](LICENSE), the same as the original. © 2026 lucasvhol
