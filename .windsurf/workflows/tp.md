---
description: Deploy do GoTP - Teleprompter Service
---

## Deploy completo do GoTP

### 1. Upload dos arquivos estáticos para R2
// turbo
```bash
npx wrangler r2 object put gotp/admin.html --file=./public/admin.html --content-type=text/html && npx wrangler r2 object put gotp/tp.html --file=./public/tp.html --content-type=text/html
```

### 2. Deploy do Worker
```bash
npx wrangler deploy --config wrangler.toml
```

### 3. Rodar migrations D1 (apenas quando schema.sql mudar)
```bash
npx wrangler d1 execute gotp --file=./schema.sql --remote
```

## URLs
- **Admin:** https://gotp.goinnovation.ai/admin
- **Teleprompter:** https://gotp.goinnovation.ai/tp

## Estrutura
- `src/worker.js` — Worker principal (API + roteamento)
- `src/durable-object.js` — WebSocket sync (Durable Objects)
- `public/admin.html` — Painel de controle
- `public/tp.html` — Display teleprompter (iPad)
- `schema.sql` — Schema D1
- `wrangler.toml` — Config Cloudflare
