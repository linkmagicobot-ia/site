# P1-B — Resumo do Diff (`P1-B-DIFF-SUMMARY`)

**Baseline:** `main` @ `4df595efd3bfda00bfa89c2d15d0c6bb1ea30957`  
**Estatística do diff rastreado (`git diff --stat`):** `6 files changed, 639 insertions(+), 187 deletions(-)`

---

## 1. Arquivos Modificados (Rastreados)

| Arquivo | Linhas (+/-) | Justificativa técnica |
|---|---:|---|
| [seo/indexnow.js](file:///C:/Users/edval/Downloads/site_repo/seo/indexnow.js) | `+157 / ~` *(total `+157` no diff combinado)* | Adicionada função `getStatus()` com validação de env dinâmica (`INDEXNOW_KEY`), formato `^[a-zA-Z0-9-]{16,128}$`, existência de `<key>.txt` em `public/`, tratamento seguro de E/S e correspondência do conteúdo sem expor chave ou caminhos absolutos. Atualizado `submitUrls`/`notifyUrlChange` para ler `INDEXNOW_KEY`/`INDEXNOW_HOST` dinamicamente (sem enviar URLs automaticamente). |
| [routes/seo.js](file:///C:/Users/edval/Downloads/site_repo/routes/seo.js) | `+27 / -0` | Integrado `indexnow.getStatus()` aos endpoints `GET /api/seo/status` e `GET /api/seo/health` (fonte única) e adicionada a rota protegida `GET /api/seo/inventory` usando `seo/inventory.js` com fallback JSON seguro. |
| [seo/gos/simulator.js](file:///C:/Users/edval/Downloads/site_repo/seo/gos/simulator.js) | `+33 / -15` *(48 alterações)* | Adicionado `isValidScore()` (`0..100` numérico finito); corrigido bug `currentSEOHealth \|\| 60` e `currentScore \|\| 50` para aceitar `0` válido; rejeição explícita com `{ error: true }` quando `currentSEOHealth` é ausente, não numérico ou fora de `0..100`. |
| [routes/gos.js](file:///C:/Users/edval/Downloads/site_repo/routes/gos.js) | `+13 / -1` *(14 alterações)* | Removido `currentSEOHealth: 75` hardcoded em `GET /simulate`; obtém `intel = await engine.getIntelligence()`, valida `intel.error` e `simulator.isValidScore(intel.averageScore)` antes de chamar `simulator.simulate()`, sem fallback para `75`. |
| [public/admin/seo.html](file:///C:/Users/edval/Downloads/site_repo/public/admin/seo.html) | `+370 / -187` *(557 linhas no diff)* | 1) Card `SEO Health` renomeado para **Saúde Técnica / Infraestrutura**. 2) Removidos números hardcoded (`82`, `79`, `470+`, `48 indexadas`, `72` do Ecossistema, `HEAD /b25d***.txt`, `'Ativo'`/`'connected'` e array manual de `74` páginas). 3) Criados `loadInventory()`, `applyInventoryData()`, `renderEcosystemFromInventory()`, `applyIndexNowState()`, `evaluateIndexNowHealth()`, `evaluateInternalLinksCheck()` e `computeTechnicalHealthScore()` alimentados exclusivamente por `/api/seo/inventory`, `/api/seo/status` e `/api/seo/health`. 4) Falhas de `internal-links` (`401`, `403`, `500`, timeout, JSON inválido, `orphanPages` ausente/tipo inválido) marcam `INDISPONÍVEL` (`unknown: true`), sem falso positivo. |
| [public/admin/growth.html](file:///C:/Users/edval/Downloads/site_repo/public/admin/growth.html) | `+18 / -5` *(23 linhas no diff)* | Card `SEO Health` e métrica do simulador renomeados para **Score On-Page Médio**; exibição em escala `0-100` (`intel.averageScore + '/100'`) com contagem real de páginas e origem (`recommend.js`); exibição segura de `Indisponível` em falha de API sem mostrar `0%` falso. |

*(Valores exatos no `git diff --stat`: `public/admin/growth.html | 23 +-`, `public/admin/seo.html | 557 +...`, `routes/gos.js | 14 +-`, `routes/seo.js | 27 +++`, `seo/gos/simulator.js | 48 ++--`, `seo/indexnow.js | 157 ++++++++++++-` — total `6 files changed, 639 insertions(+), 187 deletions(-)`.)*

---

## 2. Arquivos Novos (Não Rastreados / Escopo P1-B)

| Arquivo | Propósito |
|---|---|
| [seo/inventory.js](file:///C:/Users/edval/Downloads/site_repo/seo/inventory.js) | Fonte única de inventário calculada em tempo real a partir de `audit.getHtmlFiles(publicDir)` e `public/sitemap.xml`, diferenciando `totalHtmlFiles`, `growthAnalyzedPages`, `sitemapUrls`, `excludedFromGrowth` e `excludedFromSitemap`, sem expor caminhos absolutos do servidor. |
| [seo/p1b-consistency.test.js](file:///C:/Users/edval/Downloads/site_repo/seo/p1b-consistency.test.js) | Suíte automatizada com 80 asserções cobrindo IndexNow (backend, segurança, endpoints, DOM), Inventário (repo real + fixtures dinâmicas + segurança), Saúde Técnica / `internal-links` (9 cenários positivos/negativos e fórmula) e Simulador / `growth.html`. |
| `reports/p1-b/P1-B-*.md` | Conjunto dos 5 documentos obrigatórios de evidência, testes, não regressão e diff. |

---

## 3. Verificação de Segredos no Diff

- Confirmado via busca no `git diff`: zero chaves, senhas, tokens, cabeçalhos privados ou arquivos `.env` adicionados; apenas remoção da referência histórica `b25d***.txt` em `seo.html`.
