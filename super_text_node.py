import json
import re


_UNESCAPE_RE = re.compile(r"\\([nt\\])")
_UNESCAPE_MAP = {
    "n": "\n",
    "t": "\t",
    "\\": "\\",
}


def _unescape_separator(separator: str) -> str:
    """Convert common escape sequences like \\n and \\t in separator strings."""
    if not separator:
        return ""
    return _UNESCAPE_RE.sub(lambda m: _UNESCAPE_MAP[m.group(1)], separator)


def _extract_texts(texts_json: str) -> list[str]:
    """Parse the serialized fields JSON into a list of text strings."""
    if not texts_json:
        return []
    try:
        data = json.loads(texts_json)
    except (json.JSONDecodeError, TypeError):
        return [str(texts_json)]

    if not isinstance(data, list):
        return [str(data)]

    texts: list[str] = []
    for item in data:
        if isinstance(item, dict):
            if not item.get("enabled", True):
                continue
            texts.append(str(item.get("text", "")))
        elif item is None:
            texts.append("")
        else:
            texts.append(str(item))
    return texts


class SuperTextConcat:
    """ComfyUI node with resizable text fields and concatenated string output."""

    DEFAULT_FIELDS_JSON = json.dumps(
        [
            {"text": "", "height": 110, "enabled": True, "title": ""},
            {"text": "", "height": 110, "enabled": True, "title": ""},
        ]
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "texts_json": (
                    "STRING",
                    {
                        "default": cls.DEFAULT_FIELDS_JSON,
                        "multiline": False,
                    },
                ),
            },
            "optional": {
                "separator": (
                    "STRING",
                    {
                        "default": "",
                        "multiline": False,
                        "tooltip": "Optional separator placed between text fields (supports \\n and \\t).",
                    },
                ),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)
    FUNCTION = "concat"
    CATEGORY = "text"

    def concat(self, texts_json: str, separator: str = "") -> tuple[str]:
        texts = _extract_texts(texts_json)
        sep = _unescape_separator(separator)
        return (sep.join(texts),)


NODE_CLASS_MAPPINGS = {
    "SuperTextConcat": SuperTextConcat,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "SuperTextConcat": "Super Text Concat",
}
