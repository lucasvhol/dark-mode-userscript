// ==UserScript==
// @name         Dark Mode Userscript
// @namespace    https://github.com/lucasvhol/dark-mode-userscript
// @version      {{VERSION}}
// @author       lucasvhol
// @description  Dims, warms or darkens every website, and leaves the ones that are already dark alone.
// @license      GPL-3.0
// @homepageURL  https://github.com/lucasvhol/dark-mode-userscript
// @supportURL   https://github.com/lucasvhol/dark-mode-userscript/issues
// @updateURL    https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/dist/dark-mode.user.js
// @downloadURL  https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/dist/dark-mode.user.js
// @icon         https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/assets/icon-64.png
// @match        *://*/*
// @exclude      https://live.bilibili.com/*
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @sandbox      JavaScript
// @run-at       document-start
// @noframes
// ==/UserScript==

// Inspired by X.I.U's Dark Mode (护眼模式, https://github.com/XIU2/UserScript, GPL-3.0) and started from its
// code in December 2026, with a new interface and new theme and element detection.
// Sampling the page to find its theme is an idea from Dark Reader; processing visible elements first is
// one from Midnight Lizard (both MIT). No code was copied from those two.
