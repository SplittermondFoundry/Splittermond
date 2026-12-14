export function activateActorPicker(picker: HTMLElement, onSelect: (key: string) => Promise<void>) {
    const trigger = picker.querySelector("button")!;
    const menu = picker.querySelector<HTMLElement>(".actor-menu")!;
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
        if (!picker.contains(event.relatedTarget as Node | null)) toggle(false);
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
