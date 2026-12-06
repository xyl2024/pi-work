#!/usr/bin/env python3
"""按 pi-work 的 skill 规范校验一个 skill 目录。

用法：
    python3 scripts/validate.py <skill 目录>
"""

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from skill_md import UNKNOWN_KEY_HINT, split_frontmatter

KNOWN_KEYS = {"name", "description", "disable-model-invocation"}
NAME_PATTERN = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
DESCRIPTION_MAX = 1024
NAME_MAX = 64
BODY_LINE_SOFT_MAX = 500
FILE_REFERENCE = re.compile(r"`((?:scripts|references|assets|agents)/[\w./-]+)`")


def check_name(name: str, directory: str, errors: list[str], warnings: list[str]) -> None:
    if not name:
        errors.append("frontmatter 缺少 name")
        return
    if len(name) > NAME_MAX:
        errors.append(f"name 过长（{len(name)} 字符），上限 {NAME_MAX}")
    if not NAME_PATTERN.match(name):
        errors.append(f"name '{name}' 必须是 kebab-case：只允许小写字母、数字和单个连字符")
    if name != directory:
        warnings.append(f"name '{name}' 与目录名 '{directory}' 不一致，pi-work 按 frontmatter 的 name 展示")


def check_description(description: str, errors: list[str], warnings: list[str]) -> None:
    if not description.strip():
        errors.append("缺少 description，pi-work 会直接不加载这个 skill")
        return
    if len(description) > DESCRIPTION_MAX:
        errors.append(f"description 过长（{len(description)} 字符），上限 {DESCRIPTION_MAX}")
    if "<" in description or ">" in description:
        errors.append("description 不能包含尖括号 < 或 >")
    if not re.search(r"(使用|用于|当|Use |when|Use when)", description):
        warnings.append("description 没写清“什么时候用”，触发率会很低")


def check_unknown_keys(fields: dict[str, str], warnings: list[str]) -> None:
    for key in sorted(set(fields) - KNOWN_KEYS):
        hint = UNKNOWN_KEY_HINT.get(key, "pi-work 不解析该字段，会被忽略")
        warnings.append(f"多余字段 {key}：{hint}")


def check_referenced_files(skill_dir: Path, body: str, warnings: list[str]) -> None:
    for reference in sorted(set(FILE_REFERENCE.findall(body))):
        if not (skill_dir / reference).exists():
            warnings.append(f"正文提到的 {reference} 不存在")


def validate(skill_dir: Path) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []

    skill_dir = Path(skill_dir)
    if not skill_dir.is_dir():
        return [f"{skill_dir} 不是目录"], warnings
    skill_md = skill_dir / "SKILL.md"
    if not skill_md.is_file():
        return ["缺少 SKILL.md"], warnings

    try:
        fields, body = split_frontmatter(skill_md.read_text(encoding="utf-8"))
    except ValueError as error:
        return [str(error)], warnings

    check_name(fields.get("name", ""), skill_dir.resolve().name, errors, warnings)
    check_description(fields.get("description", ""), errors, warnings)
    check_unknown_keys(fields, warnings)
    check_referenced_files(skill_dir, body, warnings)

    disabled = fields.get("disable-model-invocation")
    if disabled is not None and disabled.strip().lower() not in {"true", "false"}:
        warnings.append(f"disable-model-invocation 的值 '{disabled}' 不是 true/false")

    lines = len(body.split("\n"))
    if lines > BODY_LINE_SOFT_MAX:
        warnings.append(f"SKILL.md 正文 {lines} 行，超过 {BODY_LINE_SOFT_MAX} 行，考虑拆到 references/")

    return errors, warnings


def main() -> None:
    if len(sys.argv) != 2:
        print("用法：python3 scripts/validate.py <skill 目录>", file=sys.stderr)
        sys.exit(2)

    errors, warnings = validate(Path(sys.argv[1]))
    for warning in warnings:
        print(f"警告：{warning}")
    for error in errors:
        print(f"错误：{error}")

    if errors:
        sys.exit(1)
    print("ok")


if __name__ == "__main__":
    main()
