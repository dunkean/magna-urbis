# Legacy desktop launcher

The legacy Tauri shell opens V2 with a native engine on a free loopback port. It passes the selected port to the local profile and stops its engine on exit. The optional `MAGNA_LOCAL_BIN` override selects the engine executable.

For the supported browser and desktop workflows, use the [V2 launch guide](../desktop-v2/README.md). From `web/`, `npm run dev:v2` serves the browser preview at `http://127.0.0.1:5174/v2.html`, `npm run dev:v2:local` starts the local engine with the browser preview, and `npm run app:v2:dev` starts the V2 desktop app.
