import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { withActiveEffect } from "../fixtures";
import { passesEventually } from "../../util";
import type { SplittermondActiveEffectConfig } from "module/activeEffect/sheets/SplittermondActiveEffectConfig";
import { ModifierHelper } from "module/modifierHelper/ModifierHelper";
import sinon from "sinon";
import {
    getElement,
    helperElement,
    change,
    selectModifier,
    withOpenSheet,
    openFromSheet,
    withModifierEffect,
} from "./support";

export function damageTests({ it, expect }: QuenchBatchContext) {
    it(
        "searches a feature in the styled picker and persists its choice across reopening",
        withModifierEffect('item.addFeature feature="Kritisch" +2', async (effect, sheet) => {
            const picker = getElement<HTMLDetailsElement>(helperElement(), '[data-attribute-picker="feature"]');
            expect(helperElement().querySelector("[data-action=addFeature]")).to.equal(null);
            const featureBounds = getElement<HTMLElement>(picker, "summary").getBoundingClientRect();
            const valueBounds = getElement<HTMLInputElement>(
                helperElement(),
                "[name=modifierValue]"
            ).getBoundingClientRect();
            expect(valueBounds.top).to.be.closeTo(featureBounds.top, 1);
            expect(valueBounds.left).to.be.greaterThan(featureBounds.right);
            expect(getElement<HTMLElement>(picker, "summary span").textContent).to.equal("Kritisch [Stufe]");
            getElement<HTMLElement>(picker, "summary").click();
            const list = getElement<HTMLElement>(picker, ".modifier-picker-list");
            await passesEventually(() => expect(list.clientHeight).to.be.greaterThan(0), 2000, 50);
            expect(list.scrollHeight).to.be.greaterThan(list.clientHeight);
            expect(getComputedStyle(list).overflowY).to.equal("auto");
            const mainList = getElement<HTMLElement>(helperElement(), ".modifier-picker-main .modifier-picker-list");
            expect(getComputedStyle(list, "::-webkit-scrollbar").width).to.equal(
                getComputedStyle(mainList, "::-webkit-scrollbar").width
            );
            expect(getComputedStyle(list, "::-webkit-scrollbar-thumb").background).to.equal(
                getComputedStyle(mainList, "::-webkit-scrollbar-thumb").background
            );
            change(picker, 'input[type="search"]', "scharf");
            const visible = [...picker.querySelectorAll<HTMLElement>("[data-picker-value]")].filter(
                (option) => !option.hidden
            );
            expect(visible.map((option) => option.dataset.pickerValue)).to.deep.equal(["Scharf"]);
            visible[0].click();
            expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=feature]").value).to.equal("Scharf");
            expect(picker.open).to.equal(false);
            expect(getElement<HTMLElement>(picker, "summary span").textContent).to.equal("Scharf [Stufe]");
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                'item.addFeature feature="Scharf" +2'
            );
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal('item.addFeature feature="Scharf" +2');
                    expect(effect.system.modifiers[0].attributes.feature).to.equal("Scharf");
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                },
                2500,
                50
            );
            await openFromSheet(sheet.element);
            expect(
                getElement<HTMLElement>(helperElement(), '[data-attribute-picker="feature"] summary span').textContent
            ).to.equal("Scharf [Stufe]");
            expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=feature]").value).to.equal("Scharf");
            await selectModifier("check.result", "[data-attribute=category]");
            expect(helperElement().querySelector(".modifier-variant-picker")).to.equal(null);
            expect(helperElement().querySelector('[data-attribute-picker="feature"]')).to.equal(null);
            expect(
                getElement<HTMLElement>(helperElement(), ".modifier-picker-main summary").dataset.pathValue
            ).to.equal("check.result");
        })
    );

    it(
        "suggests another damage feature after a comma and persists a spaced dice formula across reopening",
        withActiveEffect(
            {
                name: "Helper damage suggestions",
                type: "modifier",
                flags: { splittermond: { rawInput: "item.damage +2" } },
                system: { modifiers: [], costModifiers: [] },
            },
            async (effect) => {
                const sheet = effect.sheet as SplittermondActiveEffectConfig;
                const raw = 'item.damage features="Scharf 2, Kritisch 3" 2W6+2';
                await withOpenSheet(sheet, async () => {
                    // DOM insertion alone does not guarantee that listeners and positioning are ready.
                    const rendering = sinon.spy(ModifierHelper.prototype, "render");
                    try {
                        getElement<HTMLButtonElement>(sheet.element, "[data-action=modifier-helper]").click();
                        await rendering.firstCall.returnValue;
                    } finally {
                        rendering.restore();
                    }
                    const value = getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]");
                    const item = getElement<HTMLInputElement>(helperElement(), "[data-attribute=item]");
                    expect(value.getBoundingClientRect().bottom).to.be.at.most(item.getBoundingClientRect().top);
                    change(helperElement(), "[name=modifierValue]", "2W6 +2");
                    const input = getElement<HTMLInputElement>(helperElement(), "[data-attribute=features]");
                    const picker = input.closest<HTMLElement>(".modifier-feature-combobox")!;
                    const list = getElement<HTMLElement>(picker, ".modifier-picker-list");
                    // Native focus() omits the focus event while Foundry's browser window is inactive.
                    input.dispatchEvent(new FocusEvent("focus"));
                    expect(input.getAttribute("aria-expanded"), "feature suggestions open on focus").to.equal("true");
                    await passesEventually(
                        () => expect(list.clientHeight, "focused feature suggestions are visible").to.be.greaterThan(0),
                        2000,
                        50
                    );
                    expect(list.scrollHeight).to.be.greaterThan(list.clientHeight);
                    expect(getComputedStyle(list).overflowY).to.equal("auto");
                    getElement<HTMLElement>(picker, '[data-picker-value="Scharf"]').click();
                    expect(input.value).to.equal("Scharf");
                    expect(input.getAttribute("aria-expanded")).to.equal("false");
                    change(picker, "[data-attribute=features]", "Scharf 2,");
                    expect(input.getAttribute("aria-expanded")).to.equal("true");
                    change(picker, "[data-attribute=features]", "Scharf 2, Krit");
                    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
                    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
                    expect(input.value).to.equal("Scharf 2, Kritisch");
                    expect(document.activeElement).to.equal(input);
                    change(picker, "[data-attribute=features]", "Scharf 2, Kritisch 3");
                    expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
                    getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                    await passesEventually(
                        () => {
                            expect(effect.getFlag("splittermond", "rawInput")).to.equal(raw);
                            expect(effect.system.modifiers[0].attributes.features).to.equal("Scharf 2, Kritisch 3");
                            expect(effect.system.modifiers[0].serializedValue.type).to.equal("roll");
                            expect(
                                String(effect.system.modifiers[0].serializedValue.formula).replace(/\s+/g, "")
                            ).to.equal("2d6+2");
                            expect(document.querySelector(".modifier-helper")).to.equal(null);
                        },
                        2500,
                        50
                    );
                    await openFromSheet(sheet.element);
                    expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=features]").value).to.equal(
                        "Scharf 2, Kritisch 3"
                    );
                    expect(getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]").value).to.equal(
                        "2d6+2"
                    );
                });
            }
        )
    );

    it(
        "explains additional-damage features without blocking persistence and clears obsolete advice",
        withModifierEffect('item.damage features="Scharf 5" +5', async (effect, sheet) => {
            const value = getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]");
            const hint = getElement<HTMLElement>(helperElement(), "[data-value-hint]");
            expect(hint.hidden).to.equal(false);
            expect(hint.textContent).to.include("feste Zahl");
            expect(hint.getBoundingClientRect().top).to.be.at.least(value.getBoundingClientRect().bottom);
            change(helperElement(), "[name=modifierValue]", "1W6");
            expect(hint.hidden).to.equal(true);
            expect(getElement(helperElement(), "[name=modifierValue]")).to.equal(value);
            change(helperElement(), "[name=modifierValue]", "5");
            expect(hint.hidden).to.equal(false);
            expect(value.getAttribute("aria-invalid")).to.equal("false");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                    expect(effect.system.modifiers[0].attributes.features).to.equal("Scharf 5");
                    expect(effect.system.modifiers[0].serializedValue).to.deep.equal({
                        type: "amount",
                        amount: 5,
                    });
                },
                2500,
                50
            );
            await openFromSheet(sheet.element);
            expect(getElement<HTMLElement>(helperElement(), "[data-value-hint]").hidden).to.equal(false);
            await selectModifier("item.mergeFeature", "[data-attribute=feature]");
            await passesEventually(
                () => {
                    expect(helperElement().querySelector("[data-attribute=features]")).to.equal(null);
                    expect(getElement<HTMLElement>(helperElement(), "[data-value-hint]").hidden).to.equal(true);
                },
                2000,
                50
            );
        })
    );
}
