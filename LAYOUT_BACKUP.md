# Backups de layout

## Redesenho de dezembro de 2026 (versão atual)

Mudanças desta versão:
- Cabeçalho compacto com busca global (Ctrl+K), sino de conclusões, engrenagem e menu do usuário.
- Lista de tarefas em linhas, adição rápida em texto livre e as visões Lista / Quadro / Agenda.
- Painel do gestor com indicadores, filtro por pessoa, ações em lote e exportação CSV.
- Navegação inferior no celular, modo escuro e uma única folha de estilos (`public/app.css`).
- Tailwind compilado localmente em `public/vendor/tailwind.css`.
- Senhas guardadas com hash scrypt.

### Voltar à versão anterior

O código de antes deste redesenho está na branch `backup/layout-antes-redesign-20261229`, commit `26d251e`, que era a `main` naquele momento.

**Opção 1 — reverter tudo (interface e servidor).** Faça isto numa branch de trabalho:

```sh
git checkout -b voltar-layout-antigo
git restore --source=backup/layout-antes-redesign-20261229 -- .
git add -A
git commit -m "Volta ao layout anterior ao redesenho"
```

Depois publique essa branch no Railway.

As senhas já convertidas para hash continuam no banco. O servidor antigo compara a senha em texto puro, então nesse caso cada pessoa precisaria receber uma senha nova pelo painel. Por isso, prefira a opção 2.

**Opção 2 — reverter só a interface e manter a segurança nova:**

```sh
git restore --source=backup/layout-antes-redesign-20261229 -- public/
git rm -r --cached public/app.css public/ui-shell.js public/vendor 2>/dev/null; rm -rf public/app.css public/ui-shell.js public/vendor
git add -A public
git commit -m "Volta a interface anterior ao redesenho"
```

A interface antiga continua funcionando com o servidor novo: o login, os tokens e as APIs são os mesmos. O banco de dados não precisa ser restaurado.

## Layout de setembro de 2026

O código anterior a esse layout está na branch `backup/layout-original-20260913`, commit `cd82cf3f684658f5494840fa0e60f422473ed50e`.

## Verificação

```sh
pnpm run check
pnpm test
node --test tests/*.test.mjs
pnpm run build:css   # depois de usar classes novas do Tailwind no HTML/JS
```
