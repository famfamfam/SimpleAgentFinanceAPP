The React build is generated in `dist/` by `npm run build` and embedded alongside
legacy assets. This tracked file keeps Go builds working before Node is installed.
Generated assets are not committed. Select `WEB_UI=react` only after building them.
