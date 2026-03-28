# jano-plugin-json

JSON syntax highlighting, formatting and validation plugin for [jano editor](https://janoeditor.dev).

## Features

- Syntax highlighting (keys, strings, numbers, booleans, comments for jsonc)
- Auto-indent after `{` and `[`, auto-dedent on `}` and `]`
- Auto-format (F3): pretty-print with `JSON.stringify`, fallback bracket-formatter for invalid JSON
- Validation: JSON parse errors shown as red lines, trailing comma warnings

## Install

```bash
jano plugin install json
```

## Supported Files

- `.json`
- `.jsonc`

## License

MIT
