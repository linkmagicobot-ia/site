# P1-B — Relatório de Não Regressão

Comparação entre a linha de base pós-P1-A (`main` @ `4df595efd3bfda00bfa89c2d15d0c6bb1ea30957`) e o estado local após conclusão da **P1-B**.

---

## 1. Matriz de Não Regressão

| Área | Baseline | Pós-P1-B | Evidência objetiva |
|---|---|---|---|
| **P1-A (Sessão HMAC + Auth)** | `49 passed, 0 failed`; `middleware/admin-auth.js` e `server.js` | **Intacta** (`49 passed, 0 failed`) | Nenhum arquivo da P1-A alterado (`middleware/admin-auth.js`, `server.js`); testes `admin-auth.test.js` executados após edição final da P1-B com `49/49` |
| **Proteção de Endpoints Admin** | `/admin/*` retorna `403`, `/api/seo/*` retorna `401` sem credencial | **Preservada e estendida** | Novo `GET /api/seo/inventory` montado sob `requireAdminAPI` retorna `401` sem auth; `GET /api/seo/gos/simulate` também exige `requireAdminAPI` |
| **Compatibilidade `x-admin-key` e Cookies** | APIs aceitam cookie `lm_admin_session` e header `x-admin-key` | **Preservada** | `p1b-consistency.test.js` validou `/status`, `/health`, `/inventory` e `/simulate` com `x-admin-key` e `admin-auth.test.js` validou fluxo completo via cookie |
| **Site Público (`public/index.html`)** | SHA-256 `5CFC3B22672719FF01FE061AA9752B368808E31B9EDE3749F38D1714C41BD88F` | **Idêntico** | Mesma hash SHA-256 + `GET /` `200` sem vazamento de dados admin |
| **Sitemap (`public/sitemap.xml`)** | SHA-256 `8EE97AF30B114B42C6F0A8B486D5FEEBEED42797F7A087722A6060A2094A820D` (`79` URLs) | **Idêntico** | Mesma hash SHA-256 + `GET /sitemap.xml` `200` com `79` URLs |
| **Robots (`public/robots.txt`)** | SHA-256 `032C2E306A2BBEDF48463B08BC3036157C2244A4C1DF2E68C9EB8E8D65BB2DEA` | **Idêntico** | Mesma hash SHA-256 + `GET /robots.txt` `200` |
| **Backup Histórico (`public/index.html.bak-fase5`)** | Não rastreado (`??`), SHA-256 `A1E955A42FE20B28AEA29963CECF1E44556DA560451963F5875699F1A4190426` | **Preservado intacto** | Mesma hash SHA-256; continua não rastreado e ignorado pelo inventário público |
| **Arquivos `.txt` antigos IndexNow em `public/`** | 5 arquivos `.txt` | **Todos preservados** | Nenhuma exclusão realizada |
| **Contratos `SEOProvider v1`** | `70 passed, 0 failed` | **`70 passed, 0 failed`** | Reexecução pós-edição final em `seo/seo-provider.contract.test.js` |
| **Contratos `Growth V2.1`** | `53 passed, 0 failed` | **`53 passed, 0 failed`** | Reexecução pós-edição final em `seo/growth/growth.contract.test.js` |
| **Fórmula On-Page Growth (`recommend.js`)** | `averageScore = 77` (`80` páginas) | **`averageScore = 77` (`80` páginas)** | `recommend.js` intacto; `intel.averageScore` propagado integralmente para `growth.html` e `/simulate` |
| **Funcionalidades fora de escopo (Stripe, CRM, Chat-Vendedor, Widget, SaaS `C:\Users\edval\vertical_ai`)** | Fora do repositório `site_repo` / rotas públicas | **Intocadas** | Nenhuma leitura ou escrita em `vertical_ai`; zero alterações em checkout/Stripe/CRM/Chat-Vendedor/env/DNS/Render |

---

## 2. Verificação de Integridade Git Pós-Implementação

- Nenhum commit, push ou deploy efetuado (HEAD permanece exatamente `4df595efd3bfda00bfa89c2d15d0c6bb1ea30957` em `main`).
- Nenhuma submissão IndexNow externa foi executada.
- Nenhuma alteração de variável de ambiente permanente foi gravada.
