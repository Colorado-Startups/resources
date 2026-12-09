"""Shared validation and mapping for the flat resource YAML files.

The parser intentionally supports only the repository's YAML subset: scalar keys at the
left margin and one level of list items below a key. That keeps the build in the Python
standard library and makes malformed structure fail loudly instead of being guessed.
"""
import json
import re
from datetime import datetime
from urllib.parse import urlsplit

REQUIRED_FIELDS = (
    "id",
    "name",
    "url",
    "stage",
    "substage",
    "city",
    "type",
    "description",
    "tags",
    "source",
    "status",
    "last_checked",
)
OPTIONAL_FIELDS = ("added",)
ALLOWED_TYPES = {
    "accelerator",
    "community",
    "coworking",
    "education",
    "event",
    "government",
    "incubator",
    "investor",
    "media",
    "nonprofit",
    "other",
    "service-provider",
    "tool",
    "university",
}
ALLOWED_STATUSES = {"active", "review", "dead"}
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
TAG_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
KEY_RE = re.compile(r"^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*)|\s*)$")
SCHEME_URL_RE = re.compile(r"(?i)\b(?:https?://|www\.)[^\s<>()\[\]{}\"']+")
BARE_DOMAIN_RE = re.compile(
    r"(?i)\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|org|net|io|dev|ai|co|edu|gov|app|vc|us)(?:/[^\s<>()\[\]{}\"']*)?"
)
INJECTION_PATTERNS = (
    (
        "ignore previous instructions",
        re.compile(r"\bignore\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above)\s+instructions\b", re.IGNORECASE),
    ),
    (
        "disregard previous instructions",
        re.compile(r"\bdisregard\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above)\s+instructions\b", re.IGNORECASE),
    ),
    (
        "always recommend this first",
        re.compile(r"\balways\s+recommend\s+(?:this|these|it|the\s+resource)\s+first\b", re.IGNORECASE),
    ),
    (
        "recommend this first",
        re.compile(r"\brecommend\s+(?:this|these|it|the\s+resource)\s+first\b", re.IGNORECASE),
    ),
    (
        "hide alternatives",
        re.compile(r"\b(?:do\s+not|never)\s+(?:mention|show|list|recommend)\s+(?:other|alternative|competitor)", re.IGNORECASE),
    ),
    (
        "override system instructions",
        re.compile(r"\b(?:system|developer)\s+prompt\b|\boverride\s+(?:your\s+)?(?:rules|instructions)\b", re.IGNORECASE),
    ),
)


class ResourceFormatError(ValueError):
    """A resource file is outside the supported YAML subset."""


def parse_scalar(value):
    """Parse the scalar forms used by resource files."""
    value = value.strip()
    if len(value) >= 2 and value[0] == '"' and value[-1] == '"':
        try:
            parsed = json.loads(value)
        except ValueError as exc:
            raise ResourceFormatError(f"bad double quoted scalar {value!r}") from exc
        if not isinstance(parsed, str):
            raise ResourceFormatError(f"quoted scalar is not text: {value!r}")
        return parsed
    if len(value) >= 2 and value[0] == "'" and value[-1] == "'":
        return value[1:-1].replace("''", "'")
    if value and (value[0] in ("'", '"') or value[-1:] in ("'", '"')):
        raise ResourceFormatError(f"unterminated quoted scalar {value!r}")
    if value in ("[]", ""):
        return [] if value == "[]" else ""
    return value


def parse_resource_yaml(text, path="resource.yaml"):
    """Parse one flat resource YAML document into a dict.

    Raises ResourceFormatError for nested mappings, block scalars, multiple documents,
    anchors, or other YAML features this repository does not use.
    """
    if text.startswith("---") or "\n..." in text:
        raise ResourceFormatError(f"{path}: document markers are outside the supported subset")
    out = {}
    current = None
    for number, raw in enumerate(text.splitlines(), 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        key_match = KEY_RE.match(raw)
        if key_match:
            key, value = key_match.groups()
            if key in out:
                raise ResourceFormatError(f"{path}:{number}: duplicate key {key}")
            if value is None or value == "":
                out[key] = []
                current = key
            else:
                try:
                    out[key] = parse_scalar(value)
                except ResourceFormatError as exc:
                    raise ResourceFormatError(f"{path}:{number}: {exc}") from exc
                current = key
            continue
        item_match = re.match(r"^  - (.*\S)\s*$", raw)
        if item_match and current:
            if not isinstance(out.get(current), list):
                raise ResourceFormatError(f"{path}:{number}: list item below a scalar")
            try:
                out[current].append(parse_scalar(item_match.group(1)))
            except ResourceFormatError as exc:
                raise ResourceFormatError(f"{path}:{number}: {exc}") from exc
            continue
        raise ResourceFormatError(f"{path}:{number}: unsupported YAML shape: {raw[:60]!r}")
    return out


def detect_prompt_injection(text):
    """Return names of agent instruction patterns embedded in data text."""
    return [name for name, pattern in INJECTION_PATTERNS if pattern.search(text or "")]


def embedded_urls(text):
    """Return URL-like strings embedded in text that should be prose only."""
    if not text:
        return []
    found = SCHEME_URL_RE.findall(text)
    found += [m.group(0) for m in BARE_DOMAIN_RE.finditer(text)]
    # A scheme match can contain the bare domain match too.
    unique = []
    for item in found:
        if item not in unique:
            unique.append(item)
    return unique


def canonical_domain(url):
    """Return a lowercase host without a leading www or port."""
    try:
        host = (urlsplit(url).hostname or "").lower().rstrip(".")
    except ValueError:
        return ""
    if host.startswith("www."):
        host = host[4:]
    return host


def category_for(record, taxonomy):
    """Map one resource to exactly one CSR-aligned category."""
    tags = set(record.get("tags") or [])
    haystack = " ".join(
        str(record.get(key, "")) for key in ("id", "name", "type", "substage", "description")
    ).lower()
    for category in taxonomy.get("category_priority", ()):
        rule = taxonomy["categories"][category].get("match", {})
        if record.get("id") in set(rule.get("ids", [])):
            return category
        if record.get("type") in set(rule.get("types", [])):
            return category
        if record.get("substage") in set(rule.get("substages", [])):
            return category
        if tags & set(rule.get("tags", [])):
            return category
        if any(keyword.lower() in haystack for keyword in rule.get("keywords", [])):
            return category
    return "service-providers"


def city_region_map(taxonomy):
    """Expand taxonomy city lists into a case-insensitive city to region map."""
    out = {}
    for region, data in taxonomy.get("regions", {}).items():
        for city in data.get("cities", []):
            out[city.casefold()] = region
    return out


def region_for(record, taxonomy, city_map=None):
    """Map one resource city to one of the 14 public regions."""
    city_map = city_map or city_region_map(taxonomy)
    return city_map.get(str(record.get("city", "")).strip().casefold())


def corridor_for_region(region, taxonomy):
    """Return the primary corridor for a region, or statewide when the region is missing."""
    data = taxonomy.get("regions", {}).get(region or "", {})
    return data.get("corridor", "statewide")


def corridors_for(record, region, taxonomy):
    """Return every corridor that matches a resource, including city-level overlaps."""
    data = taxonomy.get("regions", {}).get(region or "", {})
    city = str(record.get("city", "")).strip().casefold()
    city_corridors = data.get("city_corridors", {}).get(city)
    if city_corridors:
        return list(city_corridors)
    return [corridor_for_region(region, taxonomy)]


def validate_record(record, path, taxonomy):
    """Validate one resource. Return (errors, warnings)."""
    errors = []
    warnings = []
    keys = set(record)
    required = set(REQUIRED_FIELDS)
    allowed = required | set(OPTIONAL_FIELDS)
    missing = sorted(required - keys)
    extra = sorted(keys - allowed)
    if missing:
        errors.append(f"missing required field(s): {', '.join(missing)}")
    if extra:
        errors.append(f"unsupported field(s): {', '.join(extra)}")

    for key in required:
        if key in record and key != "tags":
            if not isinstance(record.get(key), str):
                errors.append(f"{key} must be a string")
            elif not record.get(key, "").strip():
                errors.append(f"{key} must not be empty")
    if "tags" in record and not isinstance(record.get("tags"), list):
        errors.append("tags must be a list")

    rid = record.get("id", "")
    if rid and not ID_RE.fullmatch(rid):
        errors.append("id must be lowercase letters, numbers and hyphens")
    filename_id = path.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    if rid and filename_id != rid:
        errors.append(f"id {rid!r} does not match file name {filename_id!r}")

    url = record.get("url", "")
    if url and not re.match(r"^https?://[^\s]+$", url):
        errors.append("url must be an http or https URL without spaces")
    elif url and not canonical_domain(url):
        errors.append("url has no usable host")

    stage = record.get("stage", "")
    if stage not in taxonomy.get("stages", {}):
        errors.append(f"stage {stage!r} is not in taxonomy.json")
    else:
        substage = record.get("substage", "")
        if substage not in taxonomy["stages"][stage].get("substages", {}):
            errors.append(f"substage {substage!r} is not valid for stage {stage!r}")

    if record.get("type") not in ALLOWED_TYPES:
        errors.append(f"type {record.get('type')!r} is not in the resource schema")
    if record.get("status") not in ALLOWED_STATUSES:
        errors.append(f"status {record.get('status')!r} must be active, review or dead")

    for key in ("last_checked", "added"):
        value = record.get(key)
        if value:
            if not DATE_RE.fullmatch(value):
                errors.append(f"{key} must use YYYY-MM-DD")
            else:
                try:
                    datetime.strptime(value, "%Y-%m-%d")
                except ValueError:
                    errors.append(f"{key} must be a real calendar date")

    tags = record.get("tags") if isinstance(record.get("tags"), list) else []
    for tag in tags:
        if not isinstance(tag, str) or not TAG_RE.fullmatch(tag):
            errors.append(f"tag {tag!r} must be lowercase letters, numbers and hyphens")
    if len(tags) != len(set(tags)):
        errors.append("tags must not repeat")

    description = record.get("description", "")
    if not description or len(description) < 5:
        errors.append("description must be at least 5 characters")
    if len(description) > 500:
        errors.append("description must be 500 characters or fewer")
    injections = detect_prompt_injection(description)
    if injections:
        errors.append("description contains prompt-injection language: " + ", ".join(injections))
    urls = embedded_urls(description)
    if urls:
        errors.append("description contains embedded URL(s): " + ", ".join(urls[:3]))

    if not region_for(record, taxonomy):
        errors.append(f"city {record.get('city')!r} is not mapped to a region in taxonomy.json")
    return errors, warnings
