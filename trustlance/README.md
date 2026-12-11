# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

## Local IPFS node (Helia)

Milestone proof documents are uploaded to a local [Helia](https://github.com/ipfs/helia)
node instead of being referenced by an external link. Only the resulting CID is
stored in the escrow contract.

1. Install the new dependencies: `pnpm install`
2. Start the IPFS node in a second terminal (keep it running): `pnpm ipfs`
3. Start the app as usual: `pnpm dev`

The node listens on `http://127.0.0.1:8787` and keeps blocks in `.ipfs/blocks`.
It exposes:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/health` | node status |
| `POST` | `/api/v1/add?filename=<name>&type=<mime>` | add raw file bytes, returns the CID |
| `GET` | `/api/v1/info/:cid` | original file name/size/type |
| `GET` | `/api/v1/cat/:cid` | stream the stored file |

Optional environment variables (set them in `.env.local` or the shell):

- `VITE_IPFS_API_URL` — API URL used by the frontend (default `http://127.0.0.1:8787`)
- `IPFS_PORT` — node HTTP port (default `8787`)
- `IPFS_HOST` — bind address (default `127.0.0.1`)
- `IPFS_DATA_DIR` — block storage folder (default `trustlance/.ipfs`)
- `IPFS_MAX_UPLOAD_BYTES` — max upload size (default 25 MiB)
- `IPFS_ALLOWED_ORIGINS` — comma separated CORS origins (default: any `localhost`/`127.0.0.1` origin, on any port)

## AI writing assistant (Gemini)

Project descriptions, proposals, profile bios, experience sections, and
milestone deliverables have an **AI assist** button. It rewrites the current
text with Gemini and drops the result straight back into the field. Each field
offers canned actions (improve writing, more professional, shorten, expand,
turn into a list, fix grammar, ...) plus a free-form custom instruction, and an
Undo button restores the previous text.

The milestone proof-document editor uses the same assistant for text blocks.
Requests there also include the current project and milestone details, so
drafts and rewrites can refer to the real deliverable, budget, and status.

1. Add a Gemini API key to `.env.local`:

   ```bash
   VITE_GEMINI_API_KEY=your-key-here

   # Optional: override the model. Defaults to gemini-3.5-flash-lite.
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```

2. Start the app as usual with `pnpm dev` (or `pnpm preview`). No extra
   process is needed.

The key is read by the Vite dev/preview middleware in
`vite-plugins/ai-assistant.ts` and is never referenced in `src/`, so it is not
included in the browser bundle even though it uses the `VITE_` prefix. The app
sends requests to `POST /api/ai/transform`, which validates and rate limits the
input before calling the Gemini API. The endpoint exists only on the Vite
dev/preview server; a static production deploy would need an equivalent server
route.


