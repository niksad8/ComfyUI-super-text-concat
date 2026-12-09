import { app } from "../../scripts/app.js";

const DEFAULT_FIELD_HEIGHT = 110;
const MIN_FIELD_HEIGHT = 44;
const MAX_FIELD_HEIGHT = 900;
const DEFAULT_NODE_WIDTH = 380;
const MIN_FIELDS = 2;

const FIELD_HEADER_HEIGHT = 24;
const RESIZE_HANDLE_HEIGHT = 10;
const FIELD_BORDER_HEIGHT = 2;
const FIELD_GAP = 6;
const FIND_BAR_HEIGHT = 38;
const FOOTER_HEIGHT = 30;
const ROOT_PADDING_Y = 6;

const STYLE_ID = "comfyui-super-text-styles";
let lastInteractedNodeId = null;

function ensureStylesheet() {
    if (document.getElementById(STYLE_ID)) return;
    const link = document.createElement("link");
    link.id = STYLE_ID;
    link.rel = "stylesheet";
    link.type = "text/css";
    link.href = new URL("./super_text.css", import.meta.url).href;
    document.head.appendChild(link);
}

function isEditableElement(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function clampHeight(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return DEFAULT_FIELD_HEIGHT;
    return Math.max(MIN_FIELD_HEIGHT, Math.min(MAX_FIELD_HEIGHT, Math.round(num)));
}

function findMatchesInText(text, query, caseSensitive) {
    if (!query || !text) return [];
    const haystack = caseSensitive ? text : text.toLowerCase();
    const needle = caseSensitive ? query : query.toLowerCase();
    const results = [];
    let pos = 0;
    while (pos <= haystack.length - needle.length) {
        const idx = haystack.indexOf(needle, pos);
        if (idx === -1) break;
        results.push({ start: idx, end: idx + needle.length });
        pos = idx + needle.length;
    }
    return results;
}

function renderBackdrop(contentEl, text, matches, activeLocalIdx) {
    contentEl.textContent = "";
    const frag = document.createDocumentFragment();

    if (!matches || matches.length === 0) {
        frag.appendChild(document.createTextNode(text));
    } else {
        let cursor = 0;
        for (let i = 0; i < matches.length; i++) {
            const m = matches[i];
            if (m.start > cursor) {
                frag.appendChild(document.createTextNode(text.slice(cursor, m.start)));
            }
            const mark = document.createElement("mark");
            mark.className = i === activeLocalIdx ? "st-mark st-mark-active" : "st-mark";
            mark.textContent = text.slice(m.start, m.end);
            frag.appendChild(mark);
            cursor = m.end;
        }
        if (cursor < text.length) {
            frag.appendChild(document.createTextNode(text.slice(cursor)));
        }
    }

    // Keep trailing empty lines measurable so scrollHeight matches textarea.
    if (text.endsWith("\n")) {
        frag.appendChild(document.createTextNode("\u200b"));
    }

    contentEl.appendChild(frag);
}

app.registerExtension({
    name: "SuperText.Concat",

    async init() {
        ensureStylesheet();
    },

    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "SuperTextConcat") return;

        const origOnNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            origOnNodeCreated?.apply(this, arguments);

            const node = this;
            node.resizable = true;

            const textsJsonWidget = node.widgets?.find((w) => w.name === "texts_json");
            if (textsJsonWidget) {
                textsJsonWidget.hidden = true;
                textsJsonWidget.type = "hidden";
                textsJsonWidget.computeSize = () => [0, -4];
            }
            const jsonInputIdx = node.inputs?.findIndex((inp) => inp.name === "texts_json");
            if (jsonInputIdx != null && jsonInputIdx !== -1) {
                node.removeInput(jsonInputIdx);
            }

            const root = document.createElement("div");
            root.className = "st-root";
            root.tabIndex = -1;

            // Find Bar
            const findBar = document.createElement("div");
            findBar.className = "st-find-bar";

            const findInputWrap = document.createElement("div");
            findInputWrap.className = "st-find-input-wrap";

            const findInput = document.createElement("input");
            findInput.type = "text";
            findInput.className = "st-find-input";
            findInput.placeholder = "Find in text...";
            findInput.spellcheck = false;

            const findCount = document.createElement("span");
            findCount.className = "st-find-count";
            findCount.textContent = "";

            findInputWrap.appendChild(findInput);
            findInputWrap.appendChild(findCount);

            const prevBtn = document.createElement("button");
            prevBtn.type = "button";
            prevBtn.className = "st-find-btn";
            prevBtn.title = "Previous match (Shift+Enter / ↑)";
            prevBtn.textContent = "▲";

            const nextBtn = document.createElement("button");
            nextBtn.type = "button";
            nextBtn.className = "st-find-btn";
            nextBtn.title = "Next match (Enter / ↓)";
            nextBtn.textContent = "▼";

            const caseBtn = document.createElement("button");
            caseBtn.type = "button";
            caseBtn.className = "st-find-btn";
            caseBtn.title = "Match case";
            caseBtn.textContent = "Aa";

            const closeFindBtn = document.createElement("button");
            closeFindBtn.type = "button";
            closeFindBtn.className = "st-find-btn";
            closeFindBtn.title = "Close (Esc)";
            closeFindBtn.textContent = "✕";

            findBar.appendChild(findInputWrap);
            findBar.appendChild(prevBtn);
            findBar.appendChild(nextBtn);
            findBar.appendChild(caseBtn);
            findBar.appendChild(closeFindBtn);

            // Fields List
            const fieldsList = document.createElement("div");
            fieldsList.className = "st-fields-list";

            // Footer
            const footer = document.createElement("div");
            footer.className = "st-footer";

            const addFieldBtn = document.createElement("button");
            addFieldBtn.type = "button";
            addFieldBtn.className = "st-footer-btn st-footer-add";
            addFieldBtn.textContent = "+ Add Text Field";

            const findToggleBtn = document.createElement("button");
            findToggleBtn.type = "button";
            findToggleBtn.className = "st-footer-btn st-footer-find";
            findToggleBtn.title = "Find in text (Ctrl+F)";
            findToggleBtn.textContent = "Find (Ctrl+F)";

            footer.appendChild(addFieldBtn);
            footer.appendChild(findToggleBtn);

            root.appendChild(findBar);
            root.appendChild(fieldsList);
            root.appendChild(footer);

            // State
            const fields = [];
            const searchState = {
                open: false,
                query: "",
                caseSensitive: false,
                matches: [], // Array of { fieldIndex, localIndex, start, end }
                activeIndex: -1,
            };
            let lastFocusedField = null;
            let internalResize = false;

            function getScale() {
                const rect = root.getBoundingClientRect();
                if (root.offsetHeight > 0 && rect.height > 0) {
                    return rect.height / root.offsetHeight;
                }
                return app.canvas?.ds?.scale || 1;
            }

            function computeDomHeight(useMinFieldHeight = false) {
                const count = fields.length;
                let h = ROOT_PADDING_Y + FOOTER_HEIGHT + FIELD_GAP;
                if (searchState.open) {
                    h += FIND_BAR_HEIGHT + FIELD_GAP;
                }
                for (let i = 0; i < count; i++) {
                    const fh = useMinFieldHeight ? MIN_FIELD_HEIGHT : fields[i].height;
                    h += FIELD_HEADER_HEIGHT + fh + RESIZE_HANDLE_HEIGHT + FIELD_BORDER_HEIGHT;
                    if (i < count - 1) h += FIELD_GAP;
                }
                return Math.ceil(h);
            }

            function computeNonDomHeight() {
                let h = (LiteGraph?.NODE_TITLE_HEIGHT || 30) + 12;
                for (const w of node.widgets || []) {
                    if (w === domWidget || w.hidden || w.type === "hidden") continue;
                    const wh = w.computeSize
                        ? w.computeSize(node.size?.[0] || DEFAULT_NODE_WIDTH)[1]
                        : (LiteGraph?.NODE_WIDGET_HEIGHT || 20);
                    if (wh > 0) h += wh + 4;
                }
                return h;
            }

            function syncNodeSize() {
                const targetWidth = Math.max(300, node.size?.[0] || DEFAULT_NODE_WIDTH);
                const targetHeight = computeNonDomHeight() + computeDomHeight(false);
                internalResize = true;
                try {
                    node.setSize([targetWidth, targetHeight]);
                    node.setDirtyCanvas?.(true, true);
                } finally {
                    internalResize = false;
                }
            }

            function serializeFields() {
                if (!textsJsonWidget) return;
                const payload = fields.map((f) => ({
                    text: f.textarea.value,
                    height: f.height,
                    enabled: f.enabled,
                    title: f.title,
                }));
                textsJsonWidget.value = JSON.stringify(payload);
                app.graph?.setDirtyCanvas?.(true, false);
            }

            function updateFieldLabelsAndButtons() {
                const disableRemove = fields.length <= MIN_FIELDS;
                fields.forEach((f, idx) => {
                    f.titleInput.placeholder = `Text ${idx + 1}`;
                    f.moveUpBtn.disabled = idx === 0;
                    f.moveDownBtn.disabled = idx === fields.length - 1;
                    f.removeBtn.disabled = disableRemove;
                    f.removeBtn.title = disableRemove
                        ? "Minimum of 2 text fields required"
                        : "Remove text field";
                });
            }

            function moveField(fieldObj, delta) {
                const idx = fields.indexOf(fieldObj);
                const targetIdx = idx + delta;
                if (idx === -1 || targetIdx < 0 || targetIdx >= fields.length) return;

                const swapped = fields[targetIdx];
                fields[targetIdx] = fieldObj;
                fields[idx] = swapped;

                if (delta < 0) {
                    fieldsList.insertBefore(fieldObj.fieldEl, swapped.fieldEl);
                } else {
                    fieldsList.insertBefore(swapped.fieldEl, fieldObj.fieldEl);
                }

                updateFieldLabelsAndButtons();
                serializeFields();
                refreshHighlights(true);
            }

            function scrollToActiveMatch() {
                if (searchState.activeIndex < 0 || searchState.activeIndex >= searchState.matches.length) {
                    return;
                }
                const activeMatch = searchState.matches[searchState.activeIndex];
                const field = fields[activeMatch.fieldIndex];
                if (!field) return;

                const markEl = field.backdropContent.querySelector(".st-mark-active");
                if (!markEl) return;

                const scale = getScale() || 1;
                const contentRect = field.backdropContent.getBoundingClientRect();
                const markRect = markEl.getBoundingClientRect();
                const padTop = 8;
                const markTop = (markRect.top - contentRect.top) / scale + padTop;
                const markHeight = markRect.height / scale;

                const viewTop = field.textarea.scrollTop;
                const viewBottom = viewTop + field.textarea.clientHeight;
                const markBottom = markTop + markHeight;

                if (markTop < viewTop + 8 || markBottom > viewBottom - 8) {
                    const centeredTop = Math.max(
                        0,
                        markTop - field.textarea.clientHeight / 2 + markHeight / 2
                    );
                    field.textarea.scrollTop = centeredTop;
                    field.backdrop.scrollTop = centeredTop;
                }
            }

            function refreshHighlights(preserveCurrent = false) {
                const query = searchState.open ? searchState.query : "";
                const prevActive =
                    preserveCurrent &&
                    searchState.activeIndex >= 0 &&
                    searchState.activeIndex < searchState.matches.length
                        ? searchState.matches[searchState.activeIndex]
                        : null;

                searchState.matches = [];
                const perFieldMatches = fields.map((f) => {
                    const mList = findMatchesInText(
                        f.textarea.value,
                        query,
                        searchState.caseSensitive
                    );
                    const fieldIdx = fields.indexOf(f);
                    mList.forEach((m, localIndex) => {
                        searchState.matches.push({
                            fieldIndex: fieldIdx,
                            localIndex,
                            start: m.start,
                            end: m.end,
                        });
                    });
                    return mList;
                });

                const total = searchState.matches.length;
                if (total === 0) {
                    searchState.activeIndex = -1;
                } else if (prevActive) {
                    const sameIdx = searchState.matches.findIndex(
                        (m) =>
                            m.fieldIndex === prevActive.fieldIndex &&
                            m.start === prevActive.start &&
                            m.end === prevActive.end
                    );
                    if (sameIdx !== -1) {
                        searchState.activeIndex = sameIdx;
                    } else if (searchState.activeIndex >= total || searchState.activeIndex < 0) {
                        searchState.activeIndex = 0;
                    }
                } else if (searchState.activeIndex < 0 || searchState.activeIndex >= total) {
                    searchState.activeIndex = 0;
                }

                const activeGlobal =
                    searchState.activeIndex >= 0 ? searchState.matches[searchState.activeIndex] : null;

                fields.forEach((f, idx) => {
                    const mList = perFieldMatches[idx];
                    const activeLocal =
                        activeGlobal && activeGlobal.fieldIndex === idx ? activeGlobal.localIndex : -1;

                    renderBackdrop(f.backdropContent, f.textarea.value, mList, activeLocal);
                    f.backdrop.scrollTop = f.textarea.scrollTop;
                    f.backdrop.scrollLeft = f.textarea.scrollLeft;

                    f.fieldEl.classList.toggle("st-field-has-active-match", activeLocal !== -1);
                    if (searchState.open && query.length > 0 && mList.length > 0) {
                        f.matchesBadgeEl.textContent = `${mList.length} ${mList.length === 1 ? "match" : "matches"}`;
                    } else {
                        f.matchesBadgeEl.textContent = "";
                    }
                });

                if (!searchState.open || !query) {
                    findCount.textContent = "";
                    findCount.classList.remove("st-no-matches");
                    prevBtn.disabled = true;
                    nextBtn.disabled = true;
                } else if (total === 0) {
                    findCount.textContent = "0 / 0";
                    findCount.classList.add("st-no-matches");
                    prevBtn.disabled = true;
                    nextBtn.disabled = true;
                } else {
                    findCount.textContent = `${searchState.activeIndex + 1} / ${total}`;
                    findCount.classList.remove("st-no-matches");
                    prevBtn.disabled = false;
                    nextBtn.disabled = false;
                }
            }

            function stepMatch(delta) {
                const total = searchState.matches.length;
                if (total === 0) return;
                if (searchState.activeIndex < 0) {
                    searchState.activeIndex = 0;
                } else {
                    searchState.activeIndex = (searchState.activeIndex + delta + total) % total;
                }
                refreshHighlights(true);
                scrollToActiveMatch();
            }

            function openFindBar() {
                lastInteractedNodeId = node.id;

                // Pre-fill from active textarea selection if it's a single-line snippet
                const activeEl = document.activeElement;
                if (activeEl && activeEl.tagName === "TEXTAREA" && root.contains(activeEl)) {
                    const selStart = activeEl.selectionStart;
                    const selEnd = activeEl.selectionEnd;
                    if (selEnd > selStart && selEnd - selStart <= 120) {
                        const selected = activeEl.value.slice(selStart, selEnd);
                        if (!selected.includes("\n")) {
                            searchState.query = selected;
                            findInput.value = selected;
                        }
                    }
                }

                const wasOpen = searchState.open;
                searchState.open = true;
                findBar.classList.add("st-open");
                if (!wasOpen) {
                    syncNodeSize();
                }

                refreshHighlights(false);
                scrollToActiveMatch();
                requestAnimationFrame(() => {
                    findInput.focus();
                    findInput.select();
                });
            }

            function closeFindBar(restoreFocusToMatch = false) {
                if (!searchState.open) return;

                const activeMatch =
                    restoreFocusToMatch &&
                    searchState.activeIndex >= 0 &&
                    searchState.activeIndex < searchState.matches.length
                        ? searchState.matches[searchState.activeIndex]
                        : null;

                searchState.open = false;
                searchState.activeIndex = -1;
                findBar.classList.remove("st-open");
                refreshHighlights(false);
                syncNodeSize();

                if (restoreFocusToMatch) {
                    if (activeMatch && fields[activeMatch.fieldIndex]) {
                        const ta = fields[activeMatch.fieldIndex].textarea;
                        ta.focus();
                        ta.setSelectionRange(activeMatch.start, activeMatch.end);
                    } else if (lastFocusedField && fields.includes(lastFocusedField)) {
                        lastFocusedField.textarea.focus();
                    }
                }
            }

            function addField(
                initialText = "",
                initialHeight = DEFAULT_FIELD_HEIGHT,
                skipSizeSync = false,
                initialEnabled = true,
                initialTitle = ""
            ) {
                const height = clampHeight(initialHeight);
                const enabled = initialEnabled !== false;
                const title = typeof initialTitle === "string" ? initialTitle : "";

                const fieldEl = document.createElement("div");
                fieldEl.className = "st-field";
                fieldEl.classList.toggle("st-field-disabled", !enabled);

                const headerEl = document.createElement("div");
                headerEl.className = "st-field-header";

                const headerLeft = document.createElement("div");
                headerLeft.className = "st-field-header-left";

                const switchLabel = document.createElement("label");
                switchLabel.className = "st-switch";
                switchLabel.title = enabled ? "Disable text block" : "Enable text block";

                const switchInput = document.createElement("input");
                switchInput.type = "checkbox";
                switchInput.className = "st-switch-input";
                switchInput.checked = enabled;

                const switchSlider = document.createElement("span");
                switchSlider.className = "st-switch-slider";

                switchLabel.appendChild(switchInput);
                switchLabel.appendChild(switchSlider);

                const titleInput = document.createElement("input");
                titleInput.type = "text";
                titleInput.className = "st-field-title-input";
                titleInput.maxLength = 80;
                titleInput.spellcheck = false;
                titleInput.title = "Edit block title";
                titleInput.value = title;

                headerLeft.appendChild(switchLabel);
                headerLeft.appendChild(titleInput);

                const headerRight = document.createElement("div");
                headerRight.className = "st-field-header-right";

                const matchesBadgeEl = document.createElement("span");
                matchesBadgeEl.className = "st-field-matches";

                const moveUpBtn = document.createElement("button");
                moveUpBtn.type = "button";
                moveUpBtn.className = "st-field-move";
                moveUpBtn.title = "Move text block up";
                moveUpBtn.textContent = "↑";

                const moveDownBtn = document.createElement("button");
                moveDownBtn.type = "button";
                moveDownBtn.className = "st-field-move";
                moveDownBtn.title = "Move text block down";
                moveDownBtn.textContent = "↓";

                const removeBtn = document.createElement("button");
                removeBtn.type = "button";
                removeBtn.className = "st-field-remove";
                removeBtn.title = "Remove text field";
                removeBtn.textContent = "✕";

                headerRight.appendChild(matchesBadgeEl);
                headerRight.appendChild(moveUpBtn);
                headerRight.appendChild(moveDownBtn);
                headerRight.appendChild(removeBtn);
                headerEl.appendChild(headerLeft);
                headerEl.appendChild(headerRight);

                const editorWrap = document.createElement("div");
                editorWrap.className = "st-editor-wrap";
                editorWrap.style.height = `${height}px`;

                const backdrop = document.createElement("div");
                backdrop.className = "st-backdrop";
                backdrop.setAttribute("aria-hidden", "true");

                const backdropContent = document.createElement("div");
                backdropContent.className = "st-backdrop-content";
                backdrop.appendChild(backdropContent);

                const textarea = document.createElement("textarea");
                textarea.className = "st-textarea";
                textarea.placeholder = "Enter text...";
                textarea.spellcheck = false;
                textarea.value = initialText ?? "";

                editorWrap.appendChild(backdrop);
                editorWrap.appendChild(textarea);

                const resizeHandle = document.createElement("div");
                resizeHandle.className = "st-resize-handle";
                resizeHandle.title = "Drag to resize text field";
                const grip = document.createElement("span");
                grip.className = "st-resize-grip";
                resizeHandle.appendChild(grip);

                fieldEl.appendChild(headerEl);
                fieldEl.appendChild(editorWrap);
                fieldEl.appendChild(resizeHandle);
                fieldsList.appendChild(fieldEl);

                const fieldObj = {
                    fieldEl,
                    switchInput,
                    switchLabel,
                    titleInput,
                    matchesBadgeEl,
                    moveUpBtn,
                    moveDownBtn,
                    removeBtn,
                    editorWrap,
                    backdrop,
                    backdropContent,
                    textarea,
                    resizeHandle,
                    height,
                    enabled,
                    title,
                };
                fields.push(fieldObj);

                switchInput.addEventListener("change", () => {
                    fieldObj.enabled = switchInput.checked;
                    fieldEl.classList.toggle("st-field-disabled", !fieldObj.enabled);
                    switchLabel.title = fieldObj.enabled ? "Disable text block" : "Enable text block";
                    serializeFields();
                });

                titleInput.addEventListener("focus", () => {
                    lastInteractedNodeId = node.id;
                });

                titleInput.addEventListener("input", () => {
                    fieldObj.title = titleInput.value;
                    serializeFields();
                });

                titleInput.addEventListener("keydown", (e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        titleInput.blur();
                    }
                });

                textarea.addEventListener("focus", () => {
                    lastInteractedNodeId = node.id;
                    lastFocusedField = fieldObj;
                });

                textarea.addEventListener("input", () => {
                    serializeFields();
                    if (searchState.open && searchState.query) {
                        refreshHighlights(true);
                    } else {
                        renderBackdrop(backdropContent, textarea.value, [], -1);
                    }
                });

                textarea.addEventListener("scroll", () => {
                    backdrop.scrollTop = textarea.scrollTop;
                    backdrop.scrollLeft = textarea.scrollLeft;
                });

                moveUpBtn.addEventListener("click", () => {
                    lastInteractedNodeId = node.id;
                    moveField(fieldObj, -1);
                });

                moveDownBtn.addEventListener("click", () => {
                    lastInteractedNodeId = node.id;
                    moveField(fieldObj, 1);
                });

                removeBtn.addEventListener("click", () => {
                    if (fields.length <= MIN_FIELDS) return;
                    const idx = fields.indexOf(fieldObj);
                    if (idx === -1) return;
                    fields.splice(idx, 1);
                    fieldsList.removeChild(fieldEl);
                    updateFieldLabelsAndButtons();
                    serializeFields();
                    refreshHighlights(false);
                    syncNodeSize();
                });

                // Zoom-aware vertical resize handle
                resizeHandle.addEventListener("pointerdown", (e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    lastInteractedNodeId = node.id;

                    const startY = e.clientY;
                    const startH = fieldObj.height;
                    const scale = getScale();
                    resizeHandle.classList.add("st-resizing");
                    resizeHandle.setPointerCapture?.(e.pointerId);

                    const onMove = (moveEvent) => {
                        const dy = (moveEvent.clientY - startY) / scale;
                        const nextH = clampHeight(startH + dy);
                        if (nextH !== fieldObj.height) {
                            fieldObj.height = nextH;
                            editorWrap.style.height = `${nextH}px`;
                            backdrop.scrollTop = textarea.scrollTop;
                            syncNodeSize();
                        }
                    };

                    const onUp = (upEvent) => {
                        resizeHandle.classList.remove("st-resizing");
                        resizeHandle.releasePointerCapture?.(upEvent.pointerId);
                        window.removeEventListener("pointermove", onMove);
                        window.removeEventListener("pointerup", onUp);
                        window.removeEventListener("pointercancel", onUp);
                        serializeFields();
                    };

                    window.addEventListener("pointermove", onMove);
                    window.addEventListener("pointerup", onUp);
                    window.addEventListener("pointercancel", onUp);
                });

                renderBackdrop(backdropContent, textarea.value, [], -1);
                updateFieldLabelsAndButtons();
                if (!skipSizeSync) {
                    serializeFields();
                    syncNodeSize();
                }
                return fieldObj;
            }

            // Find Bar Events
            findInput.addEventListener("input", () => {
                searchState.query = findInput.value;
                searchState.activeIndex = 0;
                refreshHighlights(false);
                scrollToActiveMatch();
            });

            findInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    stepMatch(e.shiftKey ? -1 : 1);
                } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    e.stopPropagation();
                    stepMatch(1);
                } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    e.stopPropagation();
                    stepMatch(-1);
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    closeFindBar(true);
                }
            });

            prevBtn.addEventListener("click", () => stepMatch(-1));
            nextBtn.addEventListener("click", () => stepMatch(1));

            caseBtn.addEventListener("click", () => {
                searchState.caseSensitive = !searchState.caseSensitive;
                caseBtn.classList.toggle("st-active", searchState.caseSensitive);
                searchState.activeIndex = 0;
                refreshHighlights(false);
                scrollToActiveMatch();
                findInput.focus();
            });

            closeFindBtn.addEventListener("click", () => closeFindBar(true));

            // Footer Events
            addFieldBtn.addEventListener("click", () => {
                const created = addField("", DEFAULT_FIELD_HEIGHT, false);
                created.textarea.focus();
            });

            findToggleBtn.addEventListener("click", () => {
                if (searchState.open) {
                    closeFindBar(true);
                } else {
                    openFindBar();
                }
            });

            root.addEventListener("pointerdown", () => {
                lastInteractedNodeId = node.id;
            });

            // Keyboard shortcuts (Ctrl+F, Esc, F3)
            function isNodeTargeted() {
                if (!node.graph) return false;
                const active = document.activeElement;
                if (active && root.contains(active)) return true;
                if (active && isEditableElement(active)) return false;

                const selectedMap = app.canvas?.selected_nodes;
                const selectedNodes = selectedMap ? Object.values(selectedMap) : [];
                if (selectedNodes.length > 0) {
                    const isThisSelected = Boolean(selectedMap[node.id] || node.is_selected);
                    if (!isThisSelected) return false;
                    const selectedSuperNodes = selectedNodes.filter((n) => n.type === "SuperTextConcat");
                    if (selectedSuperNodes.length <= 1) return true;
                    if (selectedSuperNodes.some((n) => n.id === lastInteractedNodeId)) {
                        return node.id === lastInteractedNodeId;
                    }
                    return selectedSuperNodes[0].id === node.id;
                }

                return Boolean(node.is_selected || app.canvas?.node_over === node);
            }

            const onWindowKeyDown = (e) => {
                if (!node.graph) return;

                if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
                    if (isNodeTargeted()) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        openFindBar();
                    }
                    return;
                }

                if (searchState.open && document.activeElement && root.contains(document.activeElement)) {
                    if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        closeFindBar(true);
                    } else if (e.key === "F3") {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        stepMatch(e.shiftKey ? -1 : 1);
                    }
                }
            };
            window.addEventListener("keydown", onWindowKeyDown, true);

            const domWidget = node.addDOMWidget("super_text_ui", "SuperTextWidget", root, {
                serialize: false,
                hideOnZoom: false,
                getMinHeight: () => computeDomHeight(true),
                getHeight: () => computeDomHeight(false),
            });

            // Handle manual node corner resize so dragging the node vertically also resizes fields
            const origOnResize = node.onResize;
            node.onResize = function (size) {
                origOnResize?.apply(this, arguments);
                if (internalResize || fields.length === 0) return;

                const expectedTotal = computeNonDomHeight() + computeDomHeight(false);
                const delta = size[1] - expectedTotal;
                if (Math.abs(delta) >= 2) {
                    const perFieldDelta = delta / fields.length;
                    let remainder = 0;
                    for (const f of fields) {
                        const raw = f.height + perFieldDelta + remainder;
                        const clamped = clampHeight(raw);
                        remainder = raw - clamped;
                        f.height = clamped;
                        f.editorWrap.style.height = `${clamped}px`;
                        f.backdrop.scrollTop = f.textarea.scrollTop;
                    }
                    serializeFields();
                }
            };

            // Initialize default 2 text fields
            addField("", DEFAULT_FIELD_HEIGHT, true);
            addField("", DEFAULT_FIELD_HEIGHT, true);
            serializeFields();
            node.setSize([DEFAULT_NODE_WIDTH, computeNonDomHeight() + computeDomHeight(false)]);

            const origOnConfigure = node.onConfigure;
            node.onConfigure = function (info) {
                origOnConfigure?.apply(this, arguments);
                let parsed = null;
                if (textsJsonWidget?.value) {
                    try {
                        const candidate = JSON.parse(textsJsonWidget.value);
                        if (Array.isArray(candidate) && candidate.length > 0) {
                            parsed = candidate;
                        }
                    } catch {
                        parsed = null;
                    }
                }

                if (parsed) {
                    fieldsList.innerHTML = "";
                    fields.length = 0;
                    for (const item of parsed) {
                        if (typeof item === "object" && item !== null) {
                            addField(
                                item.text ?? "",
                                item.height ?? DEFAULT_FIELD_HEIGHT,
                                true,
                                item.enabled !== false,
                                item.title ?? ""
                            );
                        } else {
                            addField(String(item ?? ""), DEFAULT_FIELD_HEIGHT, true, true, "");
                        }
                    }
                    while (fields.length < MIN_FIELDS) {
                        addField("", DEFAULT_FIELD_HEIGHT, true);
                    }
                    serializeFields();
                    refreshHighlights(false);
                    const targetW = Math.max(300, node.size?.[0] || DEFAULT_NODE_WIDTH);
                    const targetH = computeNonDomHeight() + computeDomHeight(false);
                    internalResize = true;
                    try {
                        node.setSize([targetW, targetH]);
                    } finally {
                        internalResize = false;
                    }
                }
            };

            const origOnRemoved = node.onRemoved;
            node.onRemoved = function () {
                window.removeEventListener("keydown", onWindowKeyDown, true);
                origOnRemoved?.apply(this, arguments);
            };
        };
    },
});
