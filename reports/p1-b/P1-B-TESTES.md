# P1-B — Matriz de Testes Executados

Todos os testes abaixo foram efetivamente executados localmente em `C:\Users\edval\Downloads\site_repo` após a edição final do código P1-B.

**Resumo global das 4 suítes + checagens de sintaxe:**
- `node --check` (6 módulos JS) + `vm.Script` (scripts inline de `seo.html` e `growth.html`): **8 aprovados / 0 reprovados**
- `node seo/p1b-consistency.test.js`: **80 passed, 0 failed**
- `node middleware/admin-auth.test.js`: **49 passed, 0 failed**
- `node seo/seo-provider.contract.test.js`: **70 passed, 0 failed**
- `node seo/growth/growth.contract.test.js`: **53 passed, 0 failed**

---

## 1. Matriz Detalhada — `node seo/p1b-consistency.test.js` (80/80)

| # | Bloco / Teste | Cenário | Resultado esperado | Resultado obtido | Status |
|---:|---|---|---|---|---|
| 1 | IndexNow | `INDEXNOW_KEY` ausente (`envKey = ''`) | `status === 'missing_key'`, flags `false` | `missing_key`, `hasEnvKey=false`, `hasVerificationFile=false` | **PASS** |
| 2 | IndexNow | Chave com formato inválido (`'../bad key!'`) | `status === 'invalid_key'`, `validKeyFormat=false`, sem vazar valor | `invalid_key` sem string da chave no JSON | **PASS** |
| 3 | IndexNow | Variável presente sem `.txt` correspondente | `status === 'missing_verification_file'` | `missing_verification_file`, `hasEnvKey=true`, `hasVerificationFile=false` | **PASS** |
| 4 | IndexNow | `.txt` existe com conteúdo divergente | `status === 'invalid_verification_file'` | `invalid_verification_file`, `verificationContentMatches=false` | **PASS** |
| 5 | IndexNow | Outro `.txt` válido presente em `public/` | Não gera falso positivo para a chave ativa | Permanece `invalid_verification_file` | **PASS** |
| 6 | IndexNow | `.txt` correspondente com conteúdo exato | `status === 'configured'`, flags `true` | `configured`, todas flags `true` | **PASS** |
| 7 | IndexNow | `.txt` com `\r\n` final única | Tolera quebra de linha final segundo protocolo | `configured`, `verificationContentMatches=true` | **PASS** |
| 8 | IndexNow | Erro `EACCES` em `readFileSync` simulado | `status === 'error'` sem vazar chave ou path | `error` sem chave e sem caminho no payload | **PASS** |
| 9–20 | Inventário real | Contagens reais do repo e validações estruturais (`totalHtmlFiles`, `growthAnalyzedPages`, `sitemapUrls`, sem duplicidades, sem `admin/`, sem `.bak-fase5`, `/404`, `/BEMVINDO`, 7 páginas ausentes, sem paths absolutos) | `81`, `80`, `79`, zero duplicidades, 7 páginas incluídas, sem path absoluto | `81`, `80`, `79`, zero duplicidades, `/404` & `/BEMVINDO` documentados, 7 páginas presentes, sem path absoluto | **PASS (12)** |
| 21–23 | Inventário fixture | Diretório temporário inicial (`4/3/2`), adição (`5/4/3`) e remoção (`4/3/2`) | Contagens mudam dinamicamente conforme arquivos no disco e XML | `4/3/2` → `5/4/3` → `4/3/2` | **PASS (3)** |
| 24 | HTTP Auth P1-B | `GET /api/seo/inventory` e `/api/seo/gos/simulate` sem auth | HTTP `401` | Ambos retornaram `401` | **PASS** |
| 25–29 | HTTP IndexNow & Segurança | `/api/seo/status` vs `/api/seo/health` com `missing_key`, `invalid_key`, `missing_verification_file` + checagem de não vazamento da chave | Coerência idêntica de payload entre `/status` e `/health`, zero exposição de chave | Payloads `indexnow` idênticos e sem chave sintética | **PASS (5)** |
| 30–32 | HTTP Público | `GET /`, `/sitemap.xml`, `/robots.txt` após alterações P1-B | `200`, sem dados admin, `79` URLs no sitemap | Todos `200`, sem dados admin, `79` URLs | **PASS (3)** |
| 33–34 | HTTP Inventário | `GET /api/seo/inventory` com `x-admin-key` | `200`, `81/80/79`, sem paths absolutos | `200`, `81/80/79`, sem `cwd`/`site_repo` | **PASS (2)** |
| 35–46 | HTTP & Unit Simulador | Real (`77`), arbitrário (`64->68`), zero válido (`0->6`), indisponível (`error:true`), inválidos (`'75'`, `NaN`, `-1`, `101`, `null`, `undefined`), `simulate()` direto `0` e `150`, logs sem segredo | Zero hardcode `75`, `0` preservado, inválidos/indisponível retornam `{ error: true }` | Todos 12 cenários aprovados exatos | **PASS (12)** |
| 47–51 | UI `seo.html` Health | `orphanPages: []` (`100%` + `APROVADO` + `1045` links) e `orphanPages: ['/BEMVINDO']` (`87%` + `REPROVADO (1)`) | Pontuação correta em ambos | `100%` / `APROVADO` e `87%` / `REPROVADO (1)` | **PASS (5)** |
| 52–67 | UI `internal-links` falhas | HTTP `401`, `403`, `500`, `Timeout`, `JSON inválido`, `orphanPages` ausente, `orphanPages` string e number (2 asserts por caso: badge + `#stat-links`) | `INDISPONÍVEL` (nunca `APROVADO`), `#stat-links = '—'` | Todos os 8 cenários (16 asserts) marcaram `INDISPONÍVEL` e `'—'` | **PASS (16)** |
| 68 | UI Fórmula Health | Exclusão de 3 critérios `unknown:true` (`Links quebrados`, `internal-links`, `CWV`) | Denominador `65`, numerador `55` → `85%` | `totalWeight=65`, `totalScore=55`, `pct=85` | **PASS** |
| 69–72 | UI IndexNow Coerência | Estados `configured` e `missing_verification_file` no Dashboard, Integrações, `#section-indexnow` e `testConnection('indexnow')` | Mesmo estado nos 4 pontos sem falso positivo | Estado idêntico em todos os elementos e alertas | **PASS (4)** |
| 73–74 | UI `seo.html` Inventário | `#stat-pages` (`81`), `#stat-growth-pages` (`80`), `#stat-sitemap` (`79`) e `#pages-tbody` com 7 páginas antes ausentes | Exibição dinâmica completa | Contagens `81/80/79` e 7 páginas renderizadas | **PASS (2)** |
| 75–79 | UI `growth.html` | Label `Score On-Page Médio`, escala `77/100`, contagem `80 páginas`, simulador `77/100`, erro de API sem `0%` falso | Semântico correto e fallback seguro em erro | Todos os 5 cenários aprovados | **PASS (5)** |

---

## 2. Demais Suítes Obrigatórias (Não Regressão e Contratos)

| Suíte | Cenário principal | Esperado | Obtido | Status |
|---|---|---|---|---|
| `node middleware/admin-auth.test.js` | Tokens HMAC, parser cookie, `503`/`403`/`401`/`429`, HTTP & HTTPS `Secure`, `F5` sem `?key=`, navegação SEO↔GOS, cookie em APIs, compatibilidade `x-admin-key`, rotas públicas, sem vazamento | 49 testes aprovados, 0 falhas | `49 passed, 0 failed` | **PASS** |
| `node seo/seo-provider.contract.test.js` | Contratos `SEOProvider v1` (config, Google, Bing, zero HTML) | 70 testes aprovados, 0 falhas | `70 passed, 0 failed` | **PASS** |
| `node seo/growth/growth.contract.test.js` | Contratos Growth V2.1 (Quick Wins, Recommend, Internal Links, Backlinks, Trends, zero HTML) | 53 testes aprovados, 0 falhas | `53 passed, 0 failed` | **PASS** |
| Checagem de sintaxe | `node --check` em `indexnow.js`, `inventory.js`, `routes/seo.js`, `routes/gos.js`, `simulator.js`, `p1b-consistency.test.js` + `vm.Script` nos scripts de `seo.html` e `growth.html` | Exit `0`, `SYNTAX_OK` | Exit `0` e `SYNTAX_OK` em todos | **PASS** |
