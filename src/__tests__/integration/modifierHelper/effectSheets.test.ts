import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { withActiveEffect } from "../fixtures";
import { passesEventually } from "../../util";
import type { SplittermondActiveEffectConfig } from "module/activeEffect/sheets/SplittermondActiveEffectConfig";
import {
    getElement,
    helperElement,
    change,
    selectModifier,
    selectVariant,
    closeHelper,
    openFromSheet,
    withModifierEffect,
} from "./support";

export function effectSheetsTests({ it, expect }: QuenchBatchContext) {
    it(
        "opens the picker on an empty effect and saves a check requirement without a numeric value",
        withModifierEffect("", async (effect) => {
            const picker = getElement<HTMLDetailsElement>(helperElement(), ".modifier-picker-main");
            expect(picker.open).to.equal(true);
            await passesEventually(
                () =>
                    expect(getElement<HTMLElement>(picker, ".modifier-picker-popup").clientHeight).to.be.greaterThan(
                        100
                    ),
                2000,
                50
            );
            await selectModifier("check.require", "[data-attribute=rollType]");
            expect(helperElement().querySelector("[name=modifierValue]")).to.equal(null);
            const type = getElement<HTMLSelectElement>(helperElement(), "[data-attribute=type]");
            const label = type.closest(".modifier-helper-control")!;
            const hint = getElement<HTMLElement>(label, ".modifier-helper-hint");
            expect(hint.textContent).to.include("Probenart");
            expect(hint.getBoundingClientRect().top).to.be.at.least(type.getBoundingClientRect().bottom);
            expect(hint.getBoundingClientRect().height).to.be.greaterThan(0);
            change(helperElement(), "[data-attribute=rollType]", "standard");
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                'check.require rollType="standard"'
            );
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal('check.require rollType="standard"');
                    expect(effect.system.modifiers[0].path).to.equal("check.require");
                    expect(effect.system.modifiers[0].attributes.rollType).to.equal("standard");
                },
                2500,
                50
            );
        })
    );

    it(
        "restores a direct skill-group choice and persists ordered attribute filters after switching to actor.skills",
        withModifierEffect("skills.magic +2", async (effect, sheet) => {
            const raw = 'actor.skills attribute1="agility" attribute2="strength" skill="acrobatics" +2';
            expect(
                getElement<HTMLElement>(helperElement(), ".modifier-picker-main summary").dataset.pathValue
            ).to.equal("actor.skills.magic");
            expect(helperElement().querySelector(".modifier-variant-picker")).to.equal(null);
            await selectModifier("actor.skills", "[data-attribute=attribute1]");
            change(helperElement(), "[data-attribute=attribute1]", "agility");
            change(helperElement(), "[data-attribute=attribute2]", "strength");
            const skills = getElement<HTMLDetailsElement>(helperElement(), '[data-attribute-picker="skill"]');
            getElement<HTMLElement>(skills, "summary").click();
            const skillList = getElement<HTMLElement>(skills, ".modifier-picker-list");
            await passesEventually(() => expect(skillList.clientHeight).to.be.greaterThan(0), 2000, 50);
            expect(getComputedStyle(skillList).overflowY).to.equal("auto");
            const magicHeading = getElement<HTMLButtonElement>(skills, '[data-category-heading="magic"]');
            magicHeading.click();
            expect(skills.open).to.equal(true);
            expect(magicHeading.getAttribute("aria-expanded")).to.equal("true");
            const firstMagic = getElement<HTMLElement>(skills, '[data-choice-category="magic"] [data-picker-value]');
            expect(firstMagic.hidden).to.equal(false);
            expect(firstMagic.getBoundingClientRect().top).to.be.closeTo(
                magicHeading.getBoundingClientRect().bottom,
                2
            );
            change(skills, 'input[type="search"]', "aKrOb");
            const search = getElement<HTMLInputElement>(skills, 'input[type="search"]');
            search.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
            expect(document.activeElement).to.equal(getElement(skills, '[data-picker-value="acrobatics"]'));
            document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            expect(skills.open).to.equal(false);
            expect(getElement(skills, '[data-category-heading="general"]').getAttribute("aria-expanded")).to.equal(
                "false"
            );
            expect(magicHeading.getAttribute("aria-expanded")).to.equal("true");
            expect(getElement<HTMLElement>(skills, "summary").textContent).to.include("Akrobatik");
            change(helperElement(), "[name=modifierValue]", "2");
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
            expect(
                getElement<HTMLElement>(helperElement(), '[data-attribute-picker="skill"] summary').textContent
            ).to.include("Akrobatik");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal(raw);
                    expect(effect.system.modifiers).to.have.length(1);
                    expect(effect.system.modifiers[0].path).to.equal("actor.skills");
                    expect(effect.system.modifiers[0].attributes).to.include({
                        attribute1: "agility",
                        attribute2: "strength",
                        skill: "acrobatics",
                    });
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                },
                2500,
                50
            );
            await openFromSheet(sheet.element);
            expect(helperElement().querySelector(".modifier-variant-picker")).to.equal(null);
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=attribute1]").value).to.equal(
                "agility"
            );
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=attribute2]").value).to.equal(
                "strength"
            );
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=skill]").value).to.equal(
                "acrobatics"
            );
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
        })
    );

    it(
        "omits the ineffective splinterpoint base filter but persists the bonus skill choice across reopening",
        withModifierEffect('splinterpoints skill="acrobatics" +2', async (effect, sheet) => {
            const raw = 'actor.splinterpoints.bonus skill="acrobatics" +5';
            expect(helperElement().querySelector("[data-attribute=skill]")).to.equal(null);
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal("actor.splinterpoints +2");
            await selectVariant("actor.splinterpoints", "actor.splinterpoints.bonus");
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=skill]").value).to.equal(
                "acrobatics"
            );
            change(helperElement(), "[data-attribute=skill]", "acrobatics");
            change(helperElement(), "[name=modifierValue]", "5");
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal(raw);
                    expect(effect.system.modifiers).to.have.length(1);
                    expect(effect.system.modifiers[0].path).to.equal("actor.splinterpoints.bonus");
                    expect(effect.system.modifiers[0].attributes.skill).to.equal("acrobatics");
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                },
                2500,
                50
            );
            await openFromSheet(sheet.element);
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=skill]").value).to.equal(
                "acrobatics"
            );
            await selectVariant("actor.splinterpoints", "actor.splinterpoints");
            expect(helperElement().querySelector("[data-attribute=skill]")).to.equal(null);
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal("actor.splinterpoints +5");
            await closeHelper();
            expect(effect.getFlag("splittermond", "rawInput")).to.equal(raw);
        })
    );

    for (const [initial, group, variant, canonical] of [
        ["handicap.mod +3", "handicap", "handicap.armor", "handicap.armor"],
        ["focuspoints +3", "focuspoints", "focuspoints.bonus", "actor.focuspoints.bonus"],
    ]) {
        it(
            `restores ${initial} without duplicate aliases and persists a different variant`,
            withModifierEffect(initial, async (effect, sheet) => {
                expect(getElement<HTMLElement>(helperElement(), ".modifier-picker summary span").textContent).to.equal(
                    group
                );
                await selectVariant(group, variant);
                await passesEventually(
                    () =>
                        expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                            `${canonical} +3`
                        ),
                    2000,
                    50
                );
                getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                await passesEventually(
                    () => {
                        expect(effect.getFlag("splittermond", "rawInput")).to.equal(`${canonical} +3`);
                        expect(effect.system.modifiers[0].path.toLowerCase()).to.equal(canonical.toLowerCase());
                    },
                    2500,
                    50
                );
                await passesEventually(
                    () => expect(document.querySelector(".modifier-helper")).to.equal(null),
                    2000,
                    50
                );
                await openFromSheet(sheet.element);
                expect(
                    getElement<HTMLElement>(helperElement(), `[data-path-parent="${group}"]`).dataset.pathValue
                ).to.equal(variant);
            })
        );
    }

    it(
        "rejects a missing wound penalty variant without saving a modifier",
        withModifierEffect("", async (effect) => {
            await selectModifier("actor.woundmalus", '[data-path-parent="actor.woundmalus"]');
            expect(
                getElement<HTMLElement>(helperElement(), '[data-path-parent="actor.woundmalus"] span').textContent
            ).to.equal("Bitte auswählen");
            expect(helperElement().querySelector("[name=modifierValue]")).to.equal(null);
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            expect(
                getElement(helperElement(), '[data-path-parent="actor.woundmalus"]').getAttribute("aria-invalid")
            ).to.equal("true");
            expect(effect.system.modifiers).to.have.length(0);
        })
    );

    it(
        "requires a supported wound level count after switching variants and restores the persisted selection",
        withModifierEffect("woundmalus.mod +2", async (effect, sheet) => {
            await selectVariant("actor.woundmalus", "actor.woundmalus.nbrLevels");
            const select = getElement<HTMLSelectElement>(helperElement(), "select[name=modifierValue]");
            expect(select.value).to.equal("2");
            expect(select.selectedOptions[0].disabled).to.equal(true);
            expect(select.getAttribute("aria-invalid")).to.equal("true");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            expect(effect.getFlag("splittermond", "rawInput")).to.equal("woundmalus.mod +2");
            change(helperElement(), "[name=modifierValue]", "3");
            expect(getElement(helperElement(), "[name=modifierValue]")).to.equal(select);
            expect(select.getAttribute("aria-invalid")).to.equal("false");
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                "actor.woundmalus.nbrLevels +3"
            );
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal("actor.woundmalus.nbrLevels +3");
                    expect(effect.system.modifiers[0].path.toLowerCase()).to.equal("actor.woundmalus.nbrlevels");
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                },
                2500,
                50
            );
            await openFromSheet(sheet.element);
            expect(getElement<HTMLSelectElement>(helperElement(), "select[name=modifierValue]").value).to.equal("3");
        })
    );

    it(
        "edits and restores the damage type of a grouped resistance modifier",
        withModifierEffect("resistance.cold +2", async (effect, sheet) => {
            expect(getElement<HTMLElement>(helperElement(), ".modifier-picker summary span").textContent).to.equal(
                "resistance"
            );
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=damageType]").value).to.equal(
                "cold"
            );
            change(helperElement(), "[data-attribute=damageType]", "electric");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal("resistance.electric +2");
                    expect(effect.system.modifiers[0].path).to.equal("resistance.electric");
                },
                2500,
                50
            );
            await passesEventually(() => expect(document.querySelector(".modifier-helper")).to.equal(null), 2000, 50);
            await openFromSheet(sheet.element);
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=damageType]").value).to.equal(
                "electric"
            );
        })
    );

    it(
        "replaces an existing effect with a focus modifier and survives reopening",
        withModifierEffect("defense +2", async (effect, sheet) => {
            expect(getElement<HTMLElement>(helperElement(), ".modifier-picker summary span").textContent).to.equal(
                "defense"
            );
            await selectModifier("focus.reduction", "[data-attribute=type]");
            change(helperElement(), "[name=modifierValue]", "K1V1");
            const skills = getElement<HTMLDetailsElement>(helperElement(), '[data-attribute-picker="skill"]');
            getElement<HTMLElement>(skills, "summary").click();
            change(skills, 'input[type="search"]', "feuer");
            getElement<HTMLElement>(skills, '[data-picker-value="firemagic"]').click();
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.system.costModifiers).to.have.length(1);
                    expect(effect.system.modifiers).to.have.length(0);
                    expect(effect.system.costModifiers[0].attributes.skill).to.equal("firemagic");
                    // Saving can finish before the helper's close animation.
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                },
                2500,
                50
            );
            await sheet.close();
            await sheet.render(true);
            await openFromSheet(sheet.element);
            expect(getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]").value).to.equal("K1V1");
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=skill]").value).to.equal(
                "firemagic"
            );
        })
    );

    it(
        "does not offer the helper for generated effects",
        withActiveEffect(
            { name: "Generated helper test", type: "autoGenerated", system: { modifiers: [], costModifiers: [] } },
            async (effect) => {
                const sheet = effect.sheet as SplittermondActiveEffectConfig;
                try {
                    await sheet.render(true);
                    expect(sheet.element.querySelector("[data-action=modifier-helper]")).to.equal(null);
                } finally {
                    await sheet.close();
                }
            }
        )
    );
}
