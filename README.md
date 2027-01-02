# Colorado Startup Resources

> Public Colorado Startup Resources (CSR) catalog and Resourcus MCP for founders building in Colorado.
> Resourcus is a Hero Agent run by Colorado Startups on an open-source AI model. It can make mistakes, so check each resource before you rely on it ([`Colorado-Startups/brand@v6.1.0`](https://github.com/Colorado-Startups/brand/releases/tag/v6.1.0), Decisions 147 and 151 to 156).

## 📊 Catalog pulse

| Metric | Count |
| --- | ---: |
| Cataloged resources | 832 |
| Active resources | 758 (`91.1%`) |
| Geocoded active physical | 490 / 615 (`79.67%`; `143` statewide or online) |
| In review | 0 |
| Retired records kept for history | 74 |
| Documented shared-domain hosts | 30 (`0` unannotated warnings) |
| CSR-aligned categories | 10 |
| Ecosystem Canvas stages | 4 |
| Colorado regions | 14 |
| Colorado Startups corridors | 7 plus elsewhere and statewide |
| Runtime dependencies | 0 npm packages (pure Node.js 24+ TypeScript) |

## 🏔️ Locked corridor lineup

| Corridor | Slug | Domain | Geography |
| --- | --- | --- | --- |
| Photon Mountain | `photon-mountain` | `photonmountain.co` | Boulder, Golden, Arvada, Denver |
| Fluxon Ridge | `fluxon-ridge` | `fluxon-ridge.coloradostartups.org` | Colorado Springs, Fountain |
| Plasma Prairie | `plasma-prairie` | `plasma-prairie.coloradostartups.org` | Fort Collins, Loveland, Windsor |
| Neuron Basin | `neuron-basin` | `neuron-basin.coloradostartups.org` | Fitzsimons / CU Anschutz west toward central Denver |
| Graviton Upland | `graviton-upland` | `graviton-upland.coloradostartups.org` | DIA / CASP through Aurora to Centennial Airport |
| Therma Mesa | `therma-mesa` | `thermamesa.co` | Durango / Southwest Colorado |
| Zeolite Plateau | `zeolite-plateau` | `zeolite-plateau.coloradostartups.org` | Grand Junction / Fruita / Palisade |
| Elsewhere in Colorado | `elsewhere` | none | Colorado communities outside the seven named corridors |
| Statewide | `statewide` | none | statewide or online resources |

The 14 Colorado resource regions stay intact. Aurora maps to both `neuron-basin` and `graviton-upland`. Southwest Colorado and Durango map to `therma-mesa`. Western Slope maps to `zeolite-plateau`.

## 🗺️ Architecture

```mermaid
flowchart LR
  A["832 YAML records<br>data/resources (758 active)"] --> B["TypeScript validator<br>tools/checks.ts + schema"]
  T["taxonomy.json<br>10 cat + 4 stages + 14 reg + 30 shared hosts"] --> B
  E0["Pinned knowstor engine<br>product.lock + sync_upstream.ts"] --> B
  B --> C["dist/resources.json<br>AI-ready bundle"]
  B --> D["dist/public/<br>Upstream Atlas UI + Static Assets"]
  B --> E["dist/resources-ai.md<br>Markdown corpus"]
  DW["docs/wiki/ (PR-reviewed)"] -->|"wiki.yml"| GW["GitHub Wiki mirror"]
  C --> R["Resourcus MCP<br>Streamable HTTP /mcp"]
  R --> X["Approved AI desktop clients"]
  C --> W["8 Colorado Startups Sites<br/>coloradostartups.org + 7 .co hubs"]
  S["sources.yaml<br>weekly public sources"] --> H["harvest.ts<br>candidate proposals"]
  H --> PR["Human-reviewed pull request"]
  C --> L["check_links.ts<br>fail-open freshness report"]
  L --> I["Board #21 freshness issue"]
```

## Category and stage map

| Category | Resources | Primary founder question |
| --- | ---: | --- |
| Service providers | 179 | Who can help execute? |
| Communities and spaces | 145 | Where can founders gather? |
| Funding | 210 | Where can capital fit? |
| Events | 63 | What can founders attend? |
| Programs | 54 | Which structured program fits? |
| Economic development | 88 | Which public or nonprofit group helps? |
| Workforce development | 44 | Where can people build skills? |
| Universities and research | 26 | Where can research become a company? |
| Media | 23 | Who covers the ecosystem? |
| Job sources | 2 | Where can startup talent connect? |

| Ecosystem Canvas stage | Resources | Focus |
| --- | ---: | --- |
| Idea | 168 | Explore, learn and validate |
| Launch | 395 | Build, form and enter the market |
| Growth | 138 | Scale customers, team and capital |
| Support | 133 | Ongoing cross-stage support |

## 🔌 Connect Resourcus

**Endpoint:** `https://coloradostartups.org/mcp/knowstor` (requires a free [Colorado Startups](https://coloradostartups.org/login/) OAuth 2.1 account)

| # | AI app | Setup shape | Key or sign-in |
| ---: | --- | --- | --- |
| 1 | Claude Desktop and Claude Code | remote HTTP or plugin | OAuth 2.1 (free account) |
| 2 | OpenCode | `mcp.servers` | OAuth 2.1 (free account) |
| 3 | Devin | `devin mcp add -s user` | OAuth 2.1 (free account) |
| 4 | Zed | `context_servers` | OAuth 2.1 (free account) |
| 5 | Goose | Streamable HTTP extension | OAuth 2.1 (free account) |
| 6 | Copilot in VS Code | workspace `servers` or global `mcpServers` | OAuth 2.1 (free account) |
| 7 | Gemini | `httpUrl` | OAuth 2.1 (free account) |

<details>
<summary><strong>1. Claude Desktop and Claude Code</strong></summary>

Claude Desktop path:

| Step | Action |
| ---: | --- |
| 1 | Open Settings, then Connectors |
| 2 | Choose Add custom connector |
| 3 | Paste `https://coloradostartups.org/mcp/knowstor` |

Claude Code command:

```bash
claude mcp add --transport http resourcus https://coloradostartups.org/mcp/knowstor
```

Claude Code plugin:

```bash
/plugin marketplace add Colorado-Startups/resources
/plugin install resourcus@colorado-startups-resources
```

</details>

<details>
<summary><strong>2. OpenCode</strong></summary>

`opencode.jsonc`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "resourcus": {
        "type": "remote",
        "url": "https://coloradostartups.org/mcp/knowstor"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>3. Devin</strong></summary>

```bash
devin mcp add -s user resourcus https://coloradostartups.org/mcp/knowstor
```

</details>

<details>
<summary><strong>4. Zed</strong></summary>

`settings.json`:

```json
{
  "context_servers": {
    "resourcus": {
      "url": "https://coloradostartups.org/mcp/knowstor"
    }
  }
}
```

</details>

<details>
<summary><strong>5. Goose</strong></summary>

Desktop path: Extensions, Add custom extension, Streamable HTTP.

One-session command:

```bash
goose session --with-streamable-http-extension "https://coloradostartups.org/mcp/knowstor"
```

`config.yaml`:

```yaml
extensions:
  resourcus:
    name: Resourcus by Colorado Startups
    type: streamable_http
    enabled: true
    uri: https://coloradostartups.org/mcp/knowstor
    timeout: 300
```

</details>

<details>
<summary><strong>6. Copilot in VS Code</strong></summary>

Workspace `.vscode/mcp.json` uses `servers`:

```json
{
  "servers": {
    "resourcus": {
      "type": "http",
      "url": "https://coloradostartups.org/mcp/knowstor"
    }
  }
}
```

Global `~/.copilot/mcp-config.json` uses `mcpServers`:

```json
{
  "mcpServers": {
    "resourcus": {
      "type": "http",
      "url": "https://coloradostartups.org/mcp/knowstor",
      "tools": ["*"]
    }
  }
}
```

</details>

<details>
<summary><strong>7. Gemini</strong></summary>

`settings.json`:

```json
{
  "mcpServers": {
    "resourcus": {
      "httpUrl": "https://coloradostartups.org/mcp/knowstor",
      "timeout": 60000
    }
  }
}
```

</details>

## 🧰 Resourcus tools

| Tool | Returns |
| --- | --- |
| `search_resources` | Matching resources with category, stage, region and status |
| `founder_path` | A short stage-aware sequence of next resources |
| `by_category` | Resources in one of the 10 CSR-aligned categories |
| `by_region` | Resources in one of the 14 Colorado regions or one of the 7 Colorado Startups corridors |
| `resource_details` | One complete public record |

## Offline stdio runner

| Step | Command |
| ---: | --- |
| 1 | `node scripts/build_bundle.ts` |
| 2 | `node mcp/stdio-server.ts` |

The runner reads `dist/resources.json` and exposes the five Resourcus MCP tools with zero npm dependencies.

## Safety gates

| Gate | Rule |
| --- | --- |
| Schema | Every YAML record has the required public fields |
| Prompt safety | Resource descriptions cannot carry instructions for AI agents |
| URL hygiene | Resource descriptions cannot embed URLs |
| Contact hygiene | No email addresses or personal contact data enter git |
| Text style | Zero em dashes and zero en dashes |
| Secrets | Full-history gitleaks scan in CI |
| Dependencies | Pure Node.js 24+ TypeScript standard library only (zero Python, zero npm packages) |

## Weekly freshness loop

| Step | Automation | Output |
| --- | --- | --- |
| 1 | Build bundle | validated public corpus |
| 2 | Check links | dead, redirected and unreachable URL report |
| 3 | Harvest sources | review-only candidate YAML proposals |
| 4 | Open freshness issue | Board #21 triage queue with `freshness` label |
| 5 | Human review | corrected resource records |

## Local verification

```bash
node tools/checks.ts --self-test
node tools/checks.ts
node scripts/sync_upstream.ts
node scripts/sync_upstream.ts --check
node scripts/build_bundle.ts --check
node scripts/build_bundle.ts
node --test scripts/test_resources.ts mcp/test-stdio.ts worker/test/worker.test.ts
node scripts/check_links.ts --dry-run --limit 5
node scripts/harvest.ts --dry-run
```

## Delivery board

| Board | Status |
| --- | --- |
| [Colorado Startups Project Board #21](https://github.com/orgs/Colorado-Startups/projects/21) | Delivery tracker |

## Credit and license

| Item | Terms |
| --- | --- |
| Data | CC BY 4.0. See `LICENSES/CC-BY-4.0.txt`. Credit Colorado Startups and link `https://coloradostartups.org/data/`. |
| Engine modules | Apache 2.0 pinned from `Colorado-Startups/knowstor` via `product.lock` and `scripts/sync_upstream.ts`. See `LICENSES/Apache-2.0.txt` and `NOTICE`. |
| Wiki mirror | PR-reviewed `docs/wiki/` mirrored to the GitHub Wiki by `.github/workflows/wiki.yml`. |
| Code | `CC0-1.0 OR 0BSD`. See `LICENSE` and `LICENSES/0BSD.txt`. |
| Everything else | CC0 1.0. See `LICENSE`. |
| Hero Agent | Resourcus is a Hero Agent run by Colorado Startups on an open-source AI model. It can make mistakes, so check each resource before you rely on it. |
| Co-development | Co-developed with the Founder Institute. |
