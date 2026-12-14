"""Stdlib JSON Schema validator for AEGIS Harness stage outputs.

Supports:
- `type` (single string or union list such as `["string", "null"]`)
  - Strictly rejects Python `bool` as `"integer"` or `"number"`
- `required`
- `enum` (distinguishing `bool` from `int`)
- `minLength`
- `minimum`
- `items`
- `properties`
- `additionalProperties: false`
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def load_schema(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Schema at {path} must be a JSON object.")
    return data


def _matches_single_type(value: Any, expected: str) -> bool:
    if expected == "null":
        return value is None
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == "string":
        return isinstance(value, str)
    if expected == "array":
        return isinstance(value, list)
    if expected == "object":
        return isinstance(value, dict)
    return False


def _matches_type(value: Any, expected: Any) -> bool:
    if isinstance(expected, str):
        return _matches_single_type(value, expected)
    if isinstance(expected, list):
        return any(_matches_single_type(value, t) for t in expected if isinstance(t, str))
    return False


def _enum_contains(enum_values: list[Any], value: Any) -> bool:
    for candidate in enum_values:
        if isinstance(value, bool) != isinstance(candidate, bool):
            continue
        if value == candidate:
            return True
    return False


def validate_against_schema(
    data: Any,
    schema: dict[str, Any],
    path: str = "$",
) -> list[str]:
    """Validate `data` against a JSON schema subset; returns list of error messages."""
    errors: list[str] = []

    if "type" in schema:
        expected_type = schema["type"]
        if not _matches_type(data, expected_type):
            errors.append(
                f"{path}: expected type {expected_type!r}, got {type(data).__name__} ({data!r})"
            )
            return errors

    if "enum" in schema:
        enum_values = schema["enum"]
        if not _enum_contains(enum_values, data):
            errors.append(f"{path}: value {data!r} not in enum {enum_values!r}")

    if isinstance(data, str) and "minLength" in schema:
        min_len = schema["minLength"]
        if len(data) < min_len:
            errors.append(f"{path}: string length {len(data)} < minLength {min_len}")

    if (
        isinstance(data, (int, float))
        and not isinstance(data, bool)
        and "minimum" in schema
    ):
        minimum = schema["minimum"]
        if data < minimum:
            errors.append(f"{path}: value {data} < minimum {minimum}")

    if isinstance(data, dict):
        required = schema.get("required", [])
        for req_key in required:
            if req_key not in data:
                errors.append(f"{path}: missing required property {req_key!r}")

        properties = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            for key in data:
                if key not in properties:
                    errors.append(f"{path}: unexpected additional property {key!r}")

        for key, prop_schema in properties.items():
            if key in data and isinstance(prop_schema, dict):
                errors.extend(validate_against_schema(data[key], prop_schema, f"{path}.{key}"))

    if isinstance(data, list) and isinstance(schema.get("items"), dict):
        item_schema = schema["items"]
        for idx, item in enumerate(data):
            errors.extend(validate_against_schema(item, item_schema, f"{path}[{idx}]"))

    return errors
