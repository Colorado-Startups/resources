# 🧭 Resources Wiki (`Resourcus`)

```mermaid
%%{init: {"theme":"base","themeVariables":{"primaryColor":"#EBF5FE","primaryTextColor":"#001970","primaryBorderColor":"#001970","lineColor":"#001970","textColor":"#001970"}}}%%
flowchart LR
  S["OEDIT · SBDC · Univs<br/>Eco-Dev · Submissions"] -->|"Weekly Harvester (TS)"| V["YAML Schema + 16 Safety Gates<br/>(832 Records: 758 Active, 0 Review)"]
  E["Pinned Knowstor Engine<br/>(product.lock @ 7140535)"] -->|"scripts/sync_upstream.ts"| B["build_bundle.ts<br/>(Atlas + Static UI)"]
  V --> B
  B --> W["Static Assets CDN + Pages<br/>resourcus.coloradostartups.workers.dev"]
  V --> M["Resourcus MCP<br/>https://knowstor.coloradostartups.org/mcp"]
  V --> O["Official MCP Registry<br/>io.github.Colorado-Startups/resourcus@1.0.2"]
  D["docs/wiki/ (PR-reviewed)"] -->|"wiki.yml"| K["GitHub Wiki Mirror"]
```

## 📊 Live Metrics

| Metric | State |
| --- | --- |
| Implementation | Pure Node.js 24+ erasable TypeScript (`0` Python files, `0` runtime npm deps) |
| Taxonomy | `10` categories x `4` Canvas stages x `7` locked regions (`2` `.co` + `5` `.coloradostartups.org` subdomains) (`30` documented `shared_domain_hosts`, `31` `sources.yaml` entries (`28` page, `3` manual); `17` active `zeolite-plateau` resources) |
| Catalog records | `832` total: `758` active (`91.1%`), `0` in review, `74` retired (`0` unannotated domains, `0` duplicate URLs; [`PR #32`](https://github.com/Colorado-Startups/resources/pull/32), [`PR #35`](https://github.com/Colorado-Startups/resources/pull/35), [`PR #36`](https://github.com/Colorado-Startups/resources/pull/36), [`PR #37`](https://github.com/Colorado-Startups/resources/pull/37), [`PR #38`](https://github.com/Colorado-Startups/resources/pull/38), [`PR #39`](https://github.com/Colorado-Startups/resources/pull/39), [`PR #40`](https://github.com/Colorado-Startups/resources/pull/40), [`PR #41`](https://github.com/Colorado-Startups/resources/pull/41), [`PR #42`](https://github.com/Colorado-Startups/resources/pull/42), [`PR #43`](https://github.com/Colorado-Startups/resources/pull/43), [`PR #45`](https://github.com/Colorado-Startups/resources/pull/45), [`PR #46`](https://github.com/Colorado-Startups/resources/pull/46), [`PR #47`](https://github.com/Colorado-Startups/resources/pull/47)) |
| Geocoding & Atlas | `490 / 615` active physical geocoded (`79.67%`; `143` statewide/online); `76 / 140` category-by-region cells (`63%` endowed launch) computed by pinned upstream `knowstor` |
| Open license | Data: `CC BY 4.0`; Engine: `Apache 2.0`; Code: `CC0-1.0 OR 0BSD`; Everything else: `CC0 1.0` |
| Engine | Pinned [`Colorado-Startups/knowstor`](https://github.com/Colorado-Startups/knowstor) (`7140535`) via `product.lock` + `scripts/sync_upstream.ts`; forked UI retired ([`PR #48`](https://github.com/Colorado-Startups/resources/pull/48), `6c0cbf2`) |
| GitHub Pages | `https://colorado-startups.github.io/resources/` (serves pinned Knowstor Atlas UI; `.github.io` MCP setup routes to `https://coloradostartups.org/mcp/resourcus`) |
| Wiki mirror | PR-reviewed `docs/wiki/` mirrored automatically to GitHub Wiki via `.github/workflows/wiki.yml` |
| Freshness check | Weekly Monday run (`weekly-check.yml`); fresh `link-health.json` artifact feeds Pages & Worker Atlas builds via `scripts/fetch_link_health.ts` (14-day window) |
| Live Worker | `https://resourcus.coloradostartups.workers.dev/` (Static Assets + `/mcp`) |
| Named MCP | `https://knowstor.coloradostartups.org/mcp` (`1.0.2` target & Official MCP Registry) & `https://coloradostartups.org/mcp/resourcus` |

## 🤖 Resourcus MCP (`READ_ONLY`)

Resourcus is a Hero Agent run by Colorado Startups on an open-source AI model. It can make mistakes, so check each resource before you rely on it (Brand Decisions 147 and 151 to 156, [`Colorado-Startups/brand@v6.1.0`](https://github.com/Colorado-Startups/brand/releases/tag/v6.1.0)).

| Tool | Purpose |
| --- | --- |
| `search_resources` | Search listings by words, type, stage, and region |
| `founder_path` | Ordered stage recommendations narrowed by need and region |
| `by_category` | Browse resources by category or type |
| `by_region` | Region counts, cities, and listings + Atlas HUD coverage |
| `resource_details` | Public record for one resource by id |

## 🚀 Autonomous Pickup Map

| Link | Purpose |
| --- | --- |
| [🎯 Private Board #21](https://github.com/orgs/Colorado-Startups/projects/21) | Features & improvements (`P0 -> P3 -> Done`) |
| [🐛 Issues](https://github.com/Colorado-Startups/resources/issues) | `0` open issues (`#50` atomic writes & serial tests, `#49` weekly link-health into Atlas, `#44`, `#34`, `#30`, `#31` closed) |
| [📦 Main Branch](https://github.com/Colorado-Startups/resources) | YAML corpus, TypeScript scripts, pinned engine sync, wiki source (`0` Python) |
