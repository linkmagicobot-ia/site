# P1-B — Evidências Técnicas

**Data:** 02/12/2026  
**Commit Base:** `4df595efd3bfda00bfa89c2d15d0c6bb1ea30957` (`main`)

---

## 1. Estado Real do IndexNow e Verificação dos Arquivos `.txt` em `public/`

A auditoria em disco (sem exibir chaves ou nomes completos) identificou 5 arquivos `.txt` não informativos em `public/`:

| Arquivo mascarado | Tamanho (bytes) | Conteúdo == nome (exato) | Conteúdo == nome (`trim`) | Corresponde ao prefixo de `render.yaml` | Situação observada |
|---|---:|---|---|---|---|
| `71a2***.txt` | 32 | Sim | Sim | Sim (`71a2...`) | Arquivo consistente com `INDEXNOW_KEY` em `render.yaml` |
| `0f51***.txt` | 32 | Sim | Sim | Não | Arquivo residual de chave anterior (preservado) |
| `48fc***.txt` | 32 | Sim | Sim | Não | Arquivo residual de chave anterior (preservado) |
| `b25d***.txt` | 33 | Não (quebra de linha final) | Sim | Não | Antigo alvo hardcoded do `HEAD` em `seo.html` (removido do código UI; arquivo preservado) |
| `link***.txt` | 23 | Não | Sim | Não | Arquivo legado não-hexadecimal (preservado) |

### Comportamento implementado em `seo/indexnow.js` (`getStatus`)
- Lê `process.env.INDEXNOW_KEY` dinamicamente (em vez de capturar apenas no carregamento do módulo).
- Valida presença (`missing_key`), formato seguro `^[a-zA-Z0-9-]{16,128}$` sem path traversal (`invalid_key`), existência do arquivo `<key>.txt` dentro de `public/` (`missing_verification_file`), erro de E/S (`error` sem expor caminho ou chave) e correspondência exata do conteúdo (`invalid_verification_file` / `configured`).
- **Apenas a existência de outros `.txt` em `public/` não aprova a integração:** validado em teste automatizado com `.txt` paralelo válido e chave ativa ausente/inválida.

---

## 2. Respostas Sanitizadas dos Endpoints

### `GET /api/seo/status` e `GET /api/seo/health` (campo `indexnow` sem `INDEXNOW_KEY` no ambiente)
```json
{
  "status": "missing_key",
  "hasEnvKey": false,
  "validKeyFormat": false,
  "hasVerificationFile": false,
  "verificationContentMatches": false,
  "message": "INDEXNOW_KEY não configurada no ambiente."
}
```

### Estados possíveis retornados por `indexnow.getStatus()`
- `configured`: variável presente, formato válido, `<key>.txt` existe e conteúdo corresponde à chave.
- `missing_key`: `INDEXNOW_KEY` ausente ou vazia.
- `invalid_key`: formato fora de `^[a-zA-Z0-9-]{16,128}$` ou tentativa de escape de diretório.
- `missing_verification_file`: variável válida, arquivo correspondente inexistente em `public/`.
- `invalid_verification_file`: arquivo existe, conteúdo diverge da chave configurada.
- `error`: erro de permissão/leitura de arquivo (mensagem genérica sem revelar caminho absoluto ou nome do `.txt`).

### `GET /api/seo/inventory` (resposta real no repositório em `02/12/2026`, resumida)
```json
{
  "totalHtmlFiles": 81,
  "growthAnalyzedPages": 80,
  "sitemapUrls": 79,
  "excludedFromGrowth": [
    {
      "url": "/404",
      "reason": "Página 404 excluída da análise de conteúdo/linkagem Growth"
    }
  ],
  "excludedFromSitemap": [
    {
      "url": "/404",
      "reason": "Página de erro 404 (intencionalmente fora do sitemap)"
    },
    {
      "url": "/BEMVINDO",
      "reason": "Página utilitária de onboarding (intencionalmente fora do sitemap)"
    }
  ],
  "samplePages": [
    { "url": "/", "category": "Institucional", "inSitemap": true, "growthEligible": true },
    { "url": "/404", "category": "Utilitária", "inSitemap": false, "growthEligible": false },
    { "url": "/BEMVINDO", "category": "Utilitária", "inSitemap": false, "growthEligible": true }
  ]
}
```

---

## 3. Reconciliação Real do Inventário (Filesystem × Growth × Sitemap)

- **Filesystem (`totalHtmlFiles` = `81`):** descoberta dinâmica via `audit.getHtmlFiles(publicDir)`. Exclui `public/admin/` e arquivos não `.html` como `public/index.html.bak-fase5`.
- **Growth (`growthAnalyzedPages` = `80`):** exatamente as mesmas `81` páginas públicas menos `/404` (`excludedFromGrowth`). Confere com `recommend.analyzeAll().total === 80` e `internalLinks.analyze().stats.totalPages === 80`.
- **Sitemap (`sitemapUrls` = `79`):** contagem real de `<loc>` únicas em `public/sitemap.xml`. Exclui exatamente `/404` e `/BEMVINDO` (`excludedFromSitemap`), totalizando `81 - 2 = 79`.
- **Páginas antes ausentes no array manual (`74`), agora presentes dinamicamente (`81`):**
  1. `/blog/alternativa-botconversa`
  2. `/blog/alternativa-manychat`
  3. `/blog/chatbot-ia-vs-fluxo`
  4. `/blog/melhor-chatbot-whatsapp-2026`
  5. `/blog/quanto-custa-chatbot-2026`
  6. `/ebook`
  7. `/glossario/llm`
- **Sem caminhos absolutos:** validado via regex e busca de `process.cwd()` sobre a resposta serializada de `/api/seo/inventory`.

---

## 4. Comportamento de `Saúde Técnica` (`seo.html`) e `internal-links` em Falhas

Implementação em `evaluateInternalLinksCheck(ilData)` e `loadSEOHealth()` ([public/admin/seo.html](file:///C:/Users/edval/Downloads/site_repo/public/admin/seo.html)):
- **Sucesso com `orphanPages: []`:** status `APROVADO`, `ok: true`, peso `10` somado ao numerador e ao denominador (`75`).
- **Sucesso com `orphanPages: ['/BEMVINDO']`:** status `REPROVADO (1)`, `ok: false`, peso `10` entra no denominador (`75`) e não no numerador (`65/75 = 87%` quando os outros `6` critérios passam).
- **Falhas (`HTTP 401`, `HTTP 403`, `HTTP 500`, `Timeout`, `JSON inválido`, `orphanPages` ausente, `orphanPages` não-array):** todas resultam em `status: 'INDISPONÍVEL'`, `ok: false`, `unknown: true` — nunca `APROVADO`, nunca `orphans = 0`, e critério excluído do denominador via `computeTechnicalHealthScore(checks)` (`55/65 = 85%` no teste de fórmula).
- `#stat-links` e `#cov-orphans-item` também passam para estado `'—'` / `'Indisponível'` quando `internal-links` falha.

---

## 5. Valores Efetivos do Simulador GOS (`routes/gos.js` e `seo/gos/simulator.js`)

- Valor real calculado por `engine.getIntelligence()` no repositório: **`averageScore: 77`** (`80` páginas).
- Valor recebido e devolvido por `GET /api/seo/gos/simulate?missions=3`: **`before.seoHealth: 77`** → **`after.seoHealth: 83`** (`deltas.seoHealth: "+6"`).
- Hardcode **`currentSEOHealth: 75`** completamente removido de [routes/gos.js](file:///C:/Users/edval/Downloads/site_repo/routes/gos.js).
- Fallback falsy `currentSEOHealth || 60` e `currentScore || 50` removidos de [seo/gos/simulator.js](file:///C:/Users/edval/Downloads/site_repo/seo/gos/simulator.js): `averageScore = 0` é aceito legitimamente (`0 -> 6`), enquanto `error: true`, `null`, `undefined`, `'75'`, `NaN`, `-1` e `101` retornam `{ error: true, message: '...' }`.
- Painel [public/admin/growth.html](file:///C:/Users/edval/Downloads/site_repo/public/admin/growth.html) atualizado para exibir **`Score On-Page Médio`** em escala `77/100` com detalhe `80 páginas analisadas · On-Page (recommend.js)`.

---

## 6. Evidência de Ausência de Vazamento de Segredos

- Varredura de segredos sobre `git diff` confirmou `0` adições de chaves reais ou hex de `render.yaml`/`b25d...`.
- Testes automatizados em `seo/p1b-consistency.test.js` validaram que a chave sintética de teste (`INDEXNOW_KEY` e `SITE_ADMIN_KEY`) não aparece nas respostas JSON de `/api/seo/status`, `/api/seo/health`, `/api/seo/inventory`, mensagens de erro `EACCES` simuladas nem logs capturados.
