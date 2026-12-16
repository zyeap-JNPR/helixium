# Helixium

Minimal Manifest V3 Chrome/Edge extension for Vimium-style browser control with Helix keybindings.

## Install (Unpacked)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this folder.

## Keybindings

| Key | Action |
| --- | --- |
| `j` / `k` / `h` / `l` | Scroll down / up / left / right (supports count, e.g. `5j`) |
| `d` / `Ctrl+d`, `u` / `Ctrl+u` | Half-page down / up |
| `Ctrl+f` / `Ctrl+b` | Full-page down / up |
| `g g` / `g e` | Top / bottom of page |
| `g h` / `g l` | Far left / right |
| `g w` | Jump to element (2-char label, scroll + focus) |
| `z z` | Center focused element in viewport |
| `f` / `F` | Link hints (current tab / new background tab) |
| `o` / `O` | Open URL / history / bookmark (current / new tab) |
| `H` / `L` | History back / forward |
| `g n` / `g p` | Next / previous tab (`g t` / `g T` also work) |
| `t` / `x` / `X` | New / close / restore closed tab |
| `Space b` | Fuzzy tab picker |
| `Space t` | Theme picker (`helix`, `catppuccin-mocha`, `catppuccin-latte`, `gruvbox`, `tokyonight`, `dracula`, `nord`, `kanagawa`, `rose-pine`) |
| `Space s` | Toggle smooth scrolling (persisted) |
| `Space d` | Pause Helixium on current hostname (click toolbar icon to toggle) |
| `Space q` / `Space y` | Close tab / smart yank |
| `v` | Visual select mode (`h/j/k/l/w/b/e`, `0`/`$`, `y` yank, `Esc` exit) |
| `y y` / `y f` | Yank selection (or URL) / yank link URL via hint |
| `r` | Reload page |
| `/` , `n` / `N` | Find in page / next / previous match |
| `i` / `Esc` | Focus first input / exit mode |
| `?` | Toggle help overlay |
