# Reference

The plugin's modules, made from the code and the comment at the head of each one. It is the
inside of a plugin, not a library: read it to find your way around the code.

| Piece | What it holds |
|---|---|
| `protocol` | The contract between the panel and the worker |
| `markdown/` | A note's text into what the panel draws. Pure: the panel loads it and the worker reads it too |
| `panel/` | The sidebar panel: its shell and state, `actions/` (the only modules that ask the worker), `views/` and `segments/` |
| `worker/` | The Node worker: the vaults, the notes, the cache, and the drawings it turns into PNG files |
