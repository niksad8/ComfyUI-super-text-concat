# ComfyUI Super Text Concat

A ComfyUI custom node for composing, organizing, searching, and concatenating multiple text blocks into a single `STRING` output.

**Node Name:** `Super Text Concat` (`SuperTextConcat`)  
**Category:** `text`

---

## Example

You can use **Super Text Concat** right before a **CLIP Text Encode** node to organize complex prompts into modular, toggleable sections—and connect its `text` output directly into the **CLIP Text Encode (Prompt)** text input (if the CLIP Text Encode text box isn't already an input socket, right-click the node and select **Convert text to input**).

![Super Text Concat connected to CLIP Text Encode](sample.jpg)

---

## Features

- **Dynamic Text Blocks:** Starts with 2 text fields (minimum of 2) and lets you add as many blocks as needed with **+ Add Text Field** or remove extra blocks with **✕**.
- **Enable / Disable Toggle:** Each block has a toggle switch in its header. Disabled blocks are dimmed in the UI and skipped during concatenation without losing their text.
- **Editable Block Titles:** Click any block header title to give it a custom label (up to 80 characters; defaults to `Text 1`, `Text 2`, etc.).
- **Reorder Blocks:** Move blocks up (**↑**) or down (**↓**) directly from each block's header.
- **Resizable Fields:** Drag the resize handle at the bottom of any text box (`44px`–`900px`, default `110px`), or resize the node vertically to distribute height across all fields.
- **Built-in Find Bar (`Ctrl+F`):** Search across all text fields with live match highlighting, per-field match badges, total match counter, case-sensitivity toggle (**Aa**), and keyboard navigation.
- **Separator with Escape Sequences:** Optional `separator` input supports `\n` (newline), `\t` (tab), and `\\` (literal backslash).
- **Workflow Persistence:** Text contents, block heights, enabled states, and custom titles are automatically saved and restored with your ComfyUI workflow.

---

## Installation

No extra Python dependencies are required (uses Python's built-in `json` and `re` modules).

1. Navigate to your ComfyUI `custom_nodes` directory:
   ```bash
   cd ComfyUI/custom_nodes
   ```
2. Clone this repository:
   ```bash
   git clone https://github.com/niksad8/ComfyUI-super-text-concat.git
   ```
3. Restart ComfyUI.

---

## Usage

1. Add the node via **Add Node → text → Super Text Concat** (or search for `Super Text Concat`).
2. Enter text in the blocks, toggle blocks on/off, reorder them, or resize individual boxes as needed.
3. *(Optional)* Set a `separator` string (for example `, `, `\n`, or `\n\n`) to insert between enabled blocks.
4. Connect the `text` (`STRING`) output to any downstream text or prompt encoding node.

### Node Inputs & Outputs

| Direction | Name | Type | Description |
| :--- | :--- | :--- | :--- |
| **Input (Optional)** | `separator` | `STRING` | Separator placed between enabled text fields. Supports `\n`, `\t`, and `\\`. Default is `""`. |
| **Output** | `text` | `STRING` | Concatenated string of all enabled text blocks joined by `separator`. |

> **Note:** The underlying `texts_json` input is automatically hidden and managed by the custom UI widget to store each block's `text`, `height`, `enabled`, and `title` fields.

---

## Keyboard Shortcuts (Find Bar)

When a `Super Text Concat` node is focused, selected, or hovered:

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+F` / `Cmd+F` | Open the find bar (auto-fills single-line selected text up to 120 chars) |
| `Enter` / `↓` / `F3` | Jump to next match |
| `Shift+Enter` / `↑` / `Shift+F3` | Jump to previous match |
| `Esc` | Close the find bar and restore focus/selection to the active match |

---

## Project Structure

```text
Comfyui-super-text-concat/
├── __init__.py          # Registers node mappings and web extension directory
├── super_text_node.py   # SuperTextConcat backend node implementation
└── web/
    ├── super_text.js    # ComfyUI frontend widget, resize, reorder, and Ctrl+F find logic
    └── super_text.css   # Styling for the node UI and highlight backdrop
```
