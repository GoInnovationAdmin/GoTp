# GoTP - Teleprompter Service

Serviço de teleprompter para gravação de vídeos, rodando 100% na Cloudflare (Workers, D1, R2, Durable Objects).

## Arquitetura

- **Worker** — API REST + roteamento de arquivos estáticos + WebSocket via Durable Objects
- **Durable Objects** — Sincronização em tempo real entre admin e teleprompter
- **D1** — Banco de dados para scripts salvos e sessões
- **R2** — Armazenamento dos arquivos estáticos (HTML/CSS/JS)

## Páginas

| Página | URL | Descrição |
|--------|-----|-----------|
| Admin | `/` ou `/admin.html` | Painel de controle completo |
| Teleprompter | `/tp.html` | Display para iPad (texto espelhado, branco/preto) |

## Funcionalidades

- **Texto espelhado** — O texto no TP é invertido horizontalmente para uso com vidro refletor
- **Controle em tempo real** — Velocidade e tamanho de fonte ajustáveis durante a rolagem
- **Biblioteca de scripts** — Salvar, carregar e gerenciar textos no D1
- **Sessões por código** — Admin gera código, TP conecta com esse código
- **Contagem regressiva** — Configurável antes de iniciar
- **Marcadores de pausa** — Use `[PAUSA]` no início de uma linha
- **Indicador de progresso** — Porcentagem do texto já exibido
- **Margens ajustáveis** — Para diferentes tamanhos de tela
- **Preview em tempo real** — Miniatura espelhada no admin
- **Atalhos de teclado** — Espaço, Esc, setas, +/-, Ctrl+S, Ctrl+Enter
- **Reconexão automática** — WebSocket reconecta se cair
- **Prevenção de sleep** — Wake Lock API no iPad
- **Fullscreen** — Duplo toque no TP para tela cheia

## Setup

### 1. Instalar dependências

```bash
npm install
```

### 2. Criar recursos na Cloudflare

```bash
# Criar banco D1
npx wrangler d1 create gotp-db
# Copie o database_id para wrangler.toml

# Criar bucket R2
npx wrangler r2 bucket create gotp-assets
```

### 3. Configurar wrangler.toml

Preencha o `database_id` no `wrangler.toml` com o ID retornado pelo comando acima.

### 4. Rodar migrations

```bash
# Local
npm run db:migrate:local

# Produção
npm run db:migrate
```

### 5. Upload dos arquivos estáticos para R2

```bash
npm run r2:upload
```

### 6. Deploy do Worker

```bash
npm run deploy
```

### 7. Desenvolvimento local

```bash
npm run dev
```

## Atalhos de Teclado (Admin)

| Tecla | Ação |
|-------|------|
| `Espaço` | Play / Pause |
| `Esc` | Parar |
| `↑` / `↓` | Velocidade +/- |
| `+` / `-` | Fonte +/- |
| `Ctrl+S` | Salvar script |
| `Ctrl+Enter` | Enviar texto ao TP |

## Variáveis de Ambiente

| Variável | Descrição |
|----------|-----------|
| `ENVIRONMENT` | `production` ou `development` |
