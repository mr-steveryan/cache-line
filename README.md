# cache-line

A Claude Code mod that replaces the status line with one line:

```
󰝦 Opus 5.5 (󰫄 medium)  󰫄 context: 34%                cache: warm (58m)
```

- **Model and effort**, in orange. The effort is the level your last request used, shown as a hexagon slice (low 1/6 to max 6/6). A change made with `/effort` shows from your next message.
- **Context**, as a hexagon that fills in sixths. Off-white below 70%, yellow from 70%, red from 85%.
- **Prompt cache**, at the right: `warm (Nm)` in orange with the minutes left, or `cold` in cyan. The lifetime (5 minutes or 1 hour) comes from what the API reports for each request. The countdown continues after a resume and resets after `/clear` or a compaction.

It reads Claude Code's own figures and makes no model calls. In the Claude desktop app, which has no status line, the same row draws above the prompt.

## Install

Type this at the prompt of a Claude Code terminal session:

```
/plugin install cache-line --marketplace mr-steveryan/cache-line
```

Answer `y` to add the marketplace, then pick a scope (user scope installs it for all your sessions).

## Requirements

- Claude Code with mods (tested on 2.1.332).
- A [Nerd Font](https://www.nerdfonts.com/) with the Material Design icons (for example, one patched with the full Nerd Fonts set). Without one, the icons show as empty boxes.

## License

MIT
