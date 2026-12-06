#!/usr/bin/env python3
"""读取 SKILL.md 的 frontmatter（零依赖，只用 stdlib）。"""

from pathlib import Path

BLOCK_SCALARS = ("|", "|-", "|+", ">", ">-", ">+")
FOLDED = (">", ">-", ">+")

UNKNOWN_KEY_HINT = {
    "allowed-tools": "pi-work 不解析该字段，工具权限请改 subagent profile 的 tools",
    "license": "pi-work 不解析该字段",
    "metadata": "pi-work 不解析该字段",
    "compatibility": "pi-work 不解析该字段",
}


def split_frontmatter(text: str) -> tuple[dict[str, str], str]:
    lines = text.split("\n")
    if lines[0].strip() != "---":
        raise ValueError("SKILL.md 第一行必须是 --- 开启 frontmatter")

    end = None
    for index, line in enumerate(lines[1:], start=1):
        if line.strip() == "---":
            end = index
            break
    if end is None:
        raise ValueError("frontmatter 没有闭合的 ---")

    fields: dict[str, str] = {}
    block = lines[1:end]
    index = 0
    while index < len(block):
        line = block[index]
        if not line.strip() or line.lstrip().startswith("#") or line.startswith((" ", "\t")):
            index += 1
            continue
        key, _, value = line.partition(":")
        key = key.strip()
        value = value.strip()
        if not key:
            index += 1
            continue
        if value in BLOCK_SCALARS:
            parts: list[str] = []
            index += 1
            while index < len(block) and (not block[index].strip() or block[index].startswith((" ", "\t"))):
                parts.append(block[index].strip())
                index += 1
            if value in FOLDED:
                fields[key] = " ".join(p for p in parts if p).strip()
            else:
                fields[key] = "\n".join(parts).strip()
            continue
        fields[key] = value.strip('"').strip("'")
        index += 1

    return fields, "\n".join(lines[end + 1:]).lstrip("\n")


def parse_skill(skill_dir: Path) -> tuple[dict[str, str], str]:
    skill_dir = Path(skill_dir)
    skill_md = skill_dir / "SKILL.md"
    if not skill_md.is_file():
        raise ValueError(f"{skill_md} 不存在")
    fields, body = split_frontmatter(skill_md.read_text(encoding="utf-8"))
    fields.setdefault("name", skill_dir.resolve().name)
    return fields, body
