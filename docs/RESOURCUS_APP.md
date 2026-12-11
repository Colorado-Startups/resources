# Resourcus App Blueprint (`$99` Store Kit & Open Engine)

**Bundle ID:** `org.coloradostartups.resourcusapp` | **Private Companion:** `Colorado-Startups/resources-pro` | **Public Engine:** `Colorado-Startups/resources`

```mermaid
flowchart LR
  OSS["1. Colorado-Startups/resources<br/>OSS Directory + Worker"] --> APP["Resourcus App<br/>$99 Mac & Windows Store"]
  APP -->|"Quest 1-2"| GH["Buyer GitHub Repo<br/>taxonomy.json + data/resources/*.yaml"]
  APP -->|"Quest 3-4 · PKCE"| CF["Buyer $0 Cloudflare Worker<br/>HTML + JSON + resources-ai.md + scheduled()"]
  APP -->|"Quest 5 · Keyless"| AI["8 Allowed AI Desktop Apps<br/>Streamable HTTP /mcp"]
```

## Five-Quest Onboarding Loop

| Quest | Action | Result | Cost |
| ---: | --- | --- | ---: |
| 1 | Connect GitHub & fork `resources` | Buyer repository ready with zero-install Python bundle builder | `$0` |
| 2 | Add YAML cards in `data/resources/` | Custom ecosystem directory validated on push | `$0` |
| 3 | Deploy Cloudflare Worker (`npx wrangler deploy --cwd worker`) | Live `/`, `/resources.json`, `/categories.json`, `/resources-ai.md` | `$0` Free Tier |
| 4 | Run weekly link check (`0 6 * * 1`) | Automated link validation and scheduled Worker heartbeat | `$0` Free Tier |
| 5 | Copy `/mcp` URL into AI Desktop App | Keyless 5-tool read-only directory queries | `$0` |

## Architecture Summary

| Surface | Path | Output |
| --- | --- | --- |
| Declarative config | [`blueprints/resourcus.yaml`](../blueprints/resourcus.yaml) | Companion bundle ID, quests, corridors, schedule |
| Edge Worker | [`worker/src/index.mjs`](../worker/src/index.mjs) | HTML directory, JSON feeds, Markdown bundle, `/mcp` |
| Worker config | [`worker/wrangler.jsonc`](../worker/wrangler.jsonc) | Cloudflare Worker + `0 6 * * 1` cron + `build_bundle.py` |
| Verification | [`worker/test/worker.test.mjs`](../worker/test/worker.test.mjs) | Node test suite covering HTTP, corridor counts, and `/mcp` |
