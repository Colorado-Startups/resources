# Contribute

## 🚀 Contribution path

```mermaid
flowchart LR
  I["Issue template"] --> F["Branch"]
  F --> Y["Edit YAML"]
  Y --> V["Validate locally"]
  V --> D["Draft pull request"]
  D --> R["Review"]
  R --> M["Squash merge"]
```

| Change | Start here |
| --- | --- |
| Add a resource | `Add resource` issue template |
| Fix a resource | `Fix resource` issue template |
| Report tooling trouble | `Bug` issue template |
| Improve taxonomy or automation | Fork, branch and pull request |

## 🧾 Resource record shape

| Field | Required | Rule |
| --- | --- | --- |
| `id` | yes | lowercase letters, numbers and hyphens; file name matches |
| `name` | yes | public organization or program name |
| `url` | yes | public first-party page |
| `stage` | yes | `idea`, `launch`, `growth` or `support` |
| `substage` | yes | valid for its stage in `taxonomy.json` |
| `city` | yes | mapped in `taxonomy.json` |
| `type` | yes | schema type such as `investor`, `accelerator` or `community` |
| `description` | yes | plain facts; no URLs and no AI instructions |
| `tags` | yes | lowercase list, or `[]` when none fit |
| `source` | yes | discovery or verification source label |
| `status` | yes | `active`, `review` or `dead` |
| `last_checked` | yes | `YYYY-MM-DD` |
| `added` | no | `YYYY-MM-DD` |

## ✅ Before a pull request

```bash
node tools/checks.ts --self-test
node tools/checks.ts
node scripts/build_bundle.ts --check
node --test scripts/test_resources.ts mcp/test-stdio.ts worker/test/worker.test.ts
```

## 🛡️ Review lens

| Reviewer checks | Expected |
| --- | --- |
| First-party source | linked public page supports the facts |
| Category and stage | taxonomy assignment fits the founder journey |
| Region and corridor | city mapping fits Colorado geography |
| Safety | no contact data, secrets, embedded description URLs or AI instructions |
| Style | one idea per sentence; zero em dashes and zero en dashes |
| Disclosure | Resourcus is always disclosed as an AI-powered Hero Agent run by Colorado Startups |

## 📜 Licensing

| Contribution | License |
| --- | --- |
| Data and documentation | CC BY 4.0 |
| Code | `CC0-1.0 OR 0BSD` |
| Everything else | CC0 1.0 |

Co-developed with the Founder Institute.
