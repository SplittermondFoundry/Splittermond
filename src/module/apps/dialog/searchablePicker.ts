import { foundryApi } from "module/api/foundryApi";
import { TEMPLATE_BASE_PATH } from "module/data/SplittermondApplication";

export interface SearchablePickerContext {
    id: string;
    name: "actor" | "skill";
    options: { key: string; label: string; actorName?: string }[];
    selected?: { key: string; label: string };
    label: string;
    searchLabel: string;
    emptyLabel: string;
}

let nextPickerId = 0;

export function renderSearchablePicker(context: Omit<SearchablePickerContext, "id">) {
    return foundryApi.renderer(`${TEMPLATE_BASE_PATH}/apps/dialog/searchable-picker.hbs`, {
        ...context,
        id: `splittermond-picker-${++nextPickerId}`,
    } satisfies SearchablePickerContext);
}

export function activateSearchablePicker(picker: HTMLElement, onSelect?: (key: string) => Promise<void>) {
    const trigger = picker.querySelector("button")!;
    const menu = picker.querySelector<HTMLElement>(".picker-menu")!;
    const search = menu.querySelector("input")!;
    const list = menu.querySelector("ul")!;
    const empty = menu.querySelector<HTMLElement>('[role="status"]')!;
    const options = Array.from(list.querySelectorAll("li"));
    let matches = options;
    let active: HTMLLIElement | undefined;

    function highlight(option?: HTMLLIElement) {
        active?.classList.remove("active");
        active = option;
        if (option) {
            option.classList.add("active");
            search.setAttribute("aria-activedescendant", option.id);
            option.scrollIntoView({ block: "nearest" });
        } else {
            search.removeAttribute("aria-activedescendant");
        }
    }

    function filter() {
        const query = search.value.trim().toLocaleLowerCase();
        matches = options.filter((option) => {
            option.hidden = !option.textContent.toLocaleLowerCase().includes(query);
            return !option.hidden;
        });
        empty.hidden = matches.length > 0;
        const selected = query ? undefined : matches.find((option) => option.ariaSelected === "true");
        highlight(selected ?? matches[0]);
    }

    function toggle(open: boolean) {
        menu.hidden = !open;
        trigger.setAttribute("aria-expanded", String(open));
        if (open) {
            search.value = "";
            search.focus();
            filter();
        }
    }

    async function choose(option?: HTMLElement) {
        const key = option?.dataset.key;
        if (!key) return;
        toggle(false);
        if (!onSelect) {
            trigger.value = key;
            trigger.querySelector("span")!.textContent = option.querySelector("span")!.textContent;
            for (const item of options) item.ariaSelected = String(item === option);
            trigger.focus();
            return;
        }
        trigger.disabled = true;
        try {
            await onSelect(key);
        } finally {
            trigger.disabled = false;
            if (trigger.isConnected) trigger.focus();
        }
    }

    trigger.addEventListener("click", () => toggle(menu.hasAttribute("hidden")));
    trigger.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            toggle(true);
        }
    });
    picker.addEventListener("focusout", (event) => {
        const next = event.relatedTarget;
        if (menu.hidden || picker.contains(next as Node | null)) return;
        // Collapsing an inline menu on mousedown would move the pressed button before the click.
        if (next instanceof HTMLElement && next.matches(":active")) {
            const close = () => {
                next.removeEventListener("click", close);
                next.removeEventListener("blur", close);
                toggle(false);
            };
            next.addEventListener("click", close);
            next.addEventListener("blur", close);
        } else {
            toggle(false);
        }
    });
    search.addEventListener("input", filter);
    search.addEventListener("keydown", (event) => {
        if (!["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") {
            toggle(false);
            trigger.focus();
        } else if (event.key === "Enter") {
            void choose(active);
        } else if (active) {
            const offset = event.key === "ArrowDown" ? 1 : -1;
            const index = matches.indexOf(active);
            highlight(matches[(index + offset + matches.length) % matches.length]);
        }
    });
    // Keep focus on the search field until the click has committed the selection.
    list.addEventListener("mousedown", (event) => event.preventDefault());
    list.addEventListener("click", (event) => {
        if (event.target instanceof Element) void choose(event.target.closest("li") ?? undefined);
    });
}
