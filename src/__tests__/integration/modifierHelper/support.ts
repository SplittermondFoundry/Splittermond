import type SplittermondItemEffectsSheet from "module/item/sheets/item-effects-sheet";
import { withActiveEffect } from "../fixtures";
import { passesEventually } from "../../util";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import type SplittermondActor from "module/actor/actor";
import type { SplittermondActiveEffectConfig } from "module/activeEffect/sheets/SplittermondActiveEffectConfig";

export function getElement<T extends HTMLElement>(element: ParentNode, selector: string): T {
    const result = element.querySelector<T>(selector);
    if (!result) throw new Error(`Missing element ${selector}`);
    return result;
}

export function helperElement(): HTMLElement {
    return getElement(document, ".modifier-helper");
}

export function change(element: ParentNode, selector: string, value: string) {
    const input = getElement<HTMLInputElement | HTMLSelectElement>(element, selector);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
}

export async function selectModifier(path: string, expectedField: string) {
    const picker = getElement<HTMLDetailsElement>(helperElement(), ".modifier-picker-main");
    if (!picker.open) getElement<HTMLElement>(picker, "summary").click();
    const segments = path.split(".");
    const option = [...picker.querySelectorAll<HTMLElement>("[data-modifier-path]")]
        .filter((entry) => path === entry.dataset.modifierPath || path.startsWith(`${entry.dataset.modifierPath}.`))
        .sort((a, b) => b.dataset.modifierPath!.length - a.dataset.modifierPath!.length)[0];
    if (!option) throw new Error(`Missing modifier option ${path}`);
    const depth = option.dataset.modifierPath!.split(".").length;
    const heading = getElement<HTMLButtonElement>(picker, `[data-category-heading="${option.dataset.category}"]`);
    if (option.hidden) {
        if (heading.hidden)
            getElement<HTMLButtonElement>(
                picker,
                `[data-category-heading="${heading.dataset.categoryParent}"]`
            ).click();
        if (option.hidden) heading.click();
    }
    const previous = getElement<HTMLElement>(helperElement(), ".modifier-helper-content");
    const changesGroup = option.getAttribute("aria-selected") !== "true";
    option.click();
    if (changesGroup)
        await passesEventually(
            () => {
                if (getElement(helperElement(), ".modifier-helper-content") === previous)
                    throw new Error("Modifier render is still pending");
            },
            2000,
            50
        );
    for (let index = depth; index < segments.length; index++) {
        const parent = segments.slice(0, index).join(".");
        await selectVariant(parent, segments.slice(0, index + 1).join("."));
    }
    await passesEventually(() => getElement(helperElement(), expectedField), 2000, 50);
}

export async function selectVariant(parent: string, path: string) {
    const selector = `[data-path-parent="${parent}"]`;
    await passesEventually(() => getElement(helperElement(), selector), 2000, 50);
    const previous = getElement<HTMLElement>(helperElement(), selector);
    previous.click();
    getElement<HTMLElement>(previous.closest(".modifier-picker")!, `[data-picker-value="${path}"]`).click();
    await passesEventually(
        () => {
            if (getElement(helperElement(), selector) === previous) throw new Error("Variant render is still pending");
        },
        2000,
        50
    );
}

export async function closeHelper() {
    const helper = document.querySelector(".modifier-helper");
    helper?.querySelector<HTMLButtonElement>("[data-action=cancel]")?.click();
    await passesEventually(
        () => {
            if (document.querySelector(".modifier-helper")) throw new Error("Modifier helper is still open");
        },
        2000,
        50
    );
}

export async function draftAction(action: string, index?: number) {
    const previous = getElement<HTMLElement>(helperElement(), ".modifier-helper-content");
    const entry = index === undefined ? "" : `[data-index="${index}"]`;
    getElement<HTMLButtonElement>(previous, `[data-action="${action}"]${entry}`).click();
    await passesEventually(
        () => {
            if (getElement(helperElement(), ".modifier-helper-content") === previous)
                throw new Error("Draft render is still pending");
        },
        2000,
        50
    );
}

export async function openFromSheet(element: HTMLElement) {
    getElement<HTMLButtonElement>(element, "[data-action=modifier-helper]").click();
    await passesEventually(helperElement, 2000, 50);
}

export async function withOpenSheet(
    sheet: SplittermondItemEffectsSheet | SplittermondActiveEffectConfig,
    run: () => Promise<void>
) {
    try {
        await sheet.render(true);
        await run();
    } finally {
        try {
            await closeHelper();
        } finally {
            await sheet.close();
        }
    }
}

export function withModifierEffect(
    initial: string,
    run: (effect: FoundryActiveEffect, sheet: SplittermondActiveEffectConfig, actor: SplittermondActor) => Promise<void>
) {
    return withActiveEffect(
        {
            name: "Modifier helper test",
            type: "modifier",
            system: { modifiers: [], costModifiers: [] },
            flags: initial ? { splittermond: { rawInput: initial } } : {},
        },
        async (effect, actor) => {
            const sheet = effect.sheet as SplittermondActiveEffectConfig;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                await run(effect, sheet, actor);
            });
        }
    );
}

export async function applyItemEffects(element: HTMLElement, expected: string) {
    getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
    await passesEventually(
        () => {
            const input = getElement<HTMLInputElement>(element, ".effect-modifier-input");
            if (input.value !== expected)
                throw new Error(`Expected "${expected}" in the effects input, got "${input.value}"`);
        },
        2000,
        50
    );
    getElement<HTMLButtonElement>(element, "[data-action=add-effect]").click();
}
