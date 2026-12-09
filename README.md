# Colorado Startup Resources

> Public Colorado Startup Resources (CSR) catalog and Resourcus MCP for founders building in Colorado.
> Resourcus is an AI agent run by Colorado Startups.

## 📊 Catalog pulse

| Metric | Count |
| --- | ---: |
| Migrated resources | 606 |
| Active resources | 501 |
| In review | 79 |
| Retired records kept for history | 26 |
| CSR-aligned categories | 10 |
| Ecosystem Canvas stages | 4 |
| Colorado regions | 14 |
| Colorado Startups corridors | 6 plus elsewhere and statewide |
| Runtime dependencies | 0 npm packages |

## 🏔️ Locked corridor lineup

| Corridor | Slug | Domain | Geography |
| --- | --- | --- | --- |
| Photon Mountain | `photon-mountain` | `photonmountain.co` | Boulder, Golden, Arvada, Denver |
| Space Peak | `space-peak` | `spacepeak.co` | Colorado Springs, Fountain |
| Fusion Canyon | `fusion-canyon` | `fusioncanyon.co` | Fort Collins, Loveland, Windsor |
| Genome Basin | `genome-basin` | `genomebasin.co` | Fitzsimons / CU Anschutz west toward central Denver |
| Aero Plateau | `aero-plateau` | `aeroplateau.co` | DIA / CASP through Aurora to Centennial Airport |
| Therma Mesa | `therma-mesa` | `thermamesa.co` | Durango / Southwest Colorado |
| Elsewhere in Colorado | `elsewhere` | none | Colorado communities outside the six named corridors |
| Statewide | `statewide` | none | statewide or online resources |

The 14 Colorado resource regions stay intact. Aurora maps to both `genome-basin` and `aero-plateau`. Southwest Colorado and Durango map to `therma-mesa`.

## 🗺️ Architecture

```mermaid
flowchart LR
  A["606 YAML records<br>data/resources"] --> B["Python validator<br>schema + safety gates"]
  T["taxonomy.json<br>10 categories + 4 stages + 14 regions + 6 corridors"] --> B
  B --> C["dist/resources.json<br>AI-ready bundle"]
  B --> D["dist/categories.json<br>taxonomy counts"]
  B --> E["dist/resources-ai.md<br>Markdown corpus"]
  C --> R["Resourcus MCP<br>read-only AI agent"]
  R --> X["7 AI apps"]
  S["sources.yaml<br>weekly public sources"] --> H["harvest.mjs<br>candidate proposals"]
  H --> PR["Human-reviewed pull request"]
  C --> L["check_links.mjs<br>fail-open freshness report"]
  L --> I["Weekly freshness issue"]
```

## 🧭 Category and stage map

| Category | Resources | Primary founder question |
| --- | ---: | --- |
| Service providers | 178 | Who can help execute? |
| Communities and spaces | 120 | Where can founders gather? |
| Funding | 115 | Where can capital fit? |
| Events | 54 | What can founders attend? |
| Programs | 41 | Which structured program fits? |
| Workforce development | 29 | Where can people build skills? |
| Economic development | 28 | Which public or nonprofit group helps? |
| Media | 20 | Who covers the ecosystem? |
| Universities and research | 19 | Where can research become a company? |
| Job sources | 2 | Where can startup talent connect? |

| Ecosystem Canvas stage | Resources | Focus |
| --- | ---: | --- |
| Idea | 135 | Explore, learn and validate |
| Launch | 284 | Build, form and enter the market |
| Growth | 117 | Scale customers, team and capital |
| Support | 70 | Ongoing cross-stage support |

## 🔌 Connect Resourcus

**Endpoint:** `https://coloradostartups.org/mcp/resourcus`

| # | AI app | Setup shape | Key or sign-in |
| ---: | --- | --- | --- |
| 1 | Claude Desktop and Claude Code | remote HTTP or plugin | none |
| 2 | OpenCode | `mcp.servers` with `oauth: false` | none |
| 3 | Devin | `devin mcp add -s user` | none |
| 4 | Zed | `context_servers` | none |
| 5 | Goose | Streamable HTTP extension | none |
| 6 | Copilot in VS Code | workspace `servers` or global `mcpServers` | none |
| 7 | Gemini | `httpUrl` | none |

<details>
<summary><strong>1. Claude Desktop and Claude Code</strong></summary>

Claude Desktop path:

| Step | Action |
| ---: | --- |
| 1 | Open Settings, then Connectors |
| 2 | Choose Add custom connector |
| 3 | Paste `https://coloradostartups.org/mcp/resourcus` |

Claude Code command:

```bash
claude mcp add --transport http resourcus https://coloradostartups.org/mcp/resourcus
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
        "url": "https://coloradostartups.org/mcp/resourcus",
        "oauth": false
      }
    }
  }
}
```

</details>

<details>
<summary><strong>3. Devin</strong></summary>

```bash
devin mcp add -s user resourcus https://coloradostartups.org/mcp/resourcus
```

</details>

<details>
<summary><strong>4. Zed</strong></summary>

`settings.json`:

```json
{
  "context_servers": {
    "resourcus": {
      "url": "https://coloradostartups.org/mcp/resourcus"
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
goose session --with-streamable-http-extension "https://coloradostartups.org/mcp/resourcus"
```

`config.yaml`:

```yaml
extensions:
  resourcus:
    name: Resourcus by Colorado Startups
    type: streamable_http
    enabled: true
    uri: https://coloradostartups.org/mcp/resourcus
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
      "url": "https://coloradostartups.org/mcp/resourcus"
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
      "url": "https://coloradostartups.org/mcp/resourcus",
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
      "httpUrl": "https://coloradostartups.org/mcp/resourcus",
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
| `by_region` | Resources in one of the 14 Colorado regions or one of the 6 Colorado Startups corridors |
| `resource_details` | One complete public record |

## 💻 Offline stdio runner

| Step | Command |
| ---: | --- |
| 1 | `python3 -I scripts/build_bundle.py` |
| 2 | `node mcp/stdio-server.mjs` |

The runner reads `dist/resources.json` and exposes the same five tools without npm packages.

## 🛡️ Safety gates

| Gate | Rule |
| --- | --- |
| Schema | Every YAML record has the required public fields |
| Prompt safety | Resource descriptions cannot carry instructions for AI agents |
| URL hygiene | Resource descriptions cannot embed URLs |
| Contact hygiene | No email addresses or personal contact data enter git |
| Text style | Zero em dashes and zero en dashes |
| Secrets | Full-history gitleaks scan in CI |
| Dependencies | Python 3 standard library and Node.js 20 standard library only |

## 🔁 Weekly freshness loop

| Step | Automation | Output |
| --- | --- | --- |
| 1 | Build bundle | validated public corpus |
| 2 | Check links | dead, redirected and unreachable URL report |
| 3 | Harvest sources | review-only candidate YAML proposals |
| 4 | Open freshness issue | maintainer queue |
| 5 | Human review | corrected resource records |

## 🧪 Local verification

```bash
python3 -I tools/checks.py --self-test
python3 -I tools/checks.py
python3 -I scripts/build_bundle.py --check
python3 -I scripts/test_resources.py
node scripts/check_links.mjs --dry-run --limit 5
node scripts/harvest.mjs --dry-run
```

## 🗂️ Delivery board

| Board | Status |
| --- | --- |
| [Colorado Startups Project Board #21](https://github.com/orgs/Colorado-Startups/projects/21) | Delivery tracker |

## 📜 Credit and license

| Item | Terms |
| --- | --- |
| Data | CC BY 4.0. See `LICENSES/CC-BY-4.0.txt`. Credit Colorado Startups and link `https://coloradostartups.org/data/`. |
| Code | `CC0-1.0 OR 0BSD`. See `LICENSE` and `LICENSES/0BSD.txt`. |
| Everything else | CC0 1.0. See `LICENSE`. |
| AI agent | Resourcus is an AI agent run by Colorado Startups. |
| Co-development | Co-developed with the Founder Institute. |
