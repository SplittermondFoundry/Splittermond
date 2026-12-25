import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { passesEventually } from "../../util";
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

export function inputValidationTests({ it, expect }: QuenchBatchContext) {
    it(
        "defaults a new cast duration to ticks and persists its spell skill filter across reopening",
        withModifierEffect("", async (effect, sheet) => {
            await selectModifier("item.castDuration", "[data-attribute=unit]");
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=unit]").value).to.equal("T");
            const skills = getElement<HTMLDetailsElement>(helperElement(), '[data-attribute-picker="skill"]');
            getElement<HTMLElement>(skills, "summary").click();
            getElement<HTMLElement>(skills, '[data-picker-value="arcanelore"]').click();
            change(helperElement(), "[name=modifierValue]", "2");
            await selectVariant("item.castDuration", "item.castDuration.multiplier");
            expect(helperElement().querySelector("[data-attribute=unit]")).to.equal(null);
            await selectVariant("item.castDuration", "item.castDuration");
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=unit]").value).to.equal("T");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.system.modifiers[0].attributes.unit).to.equal("T");
                    expect(effect.system.modifiers[0].attributes.skill).to.equal("arcanelore");
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                },
                2500,
                50
            );
            await openFromSheet(sheet.element);
            expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=unit]").value).to.equal("T");
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                'item.castDuration unit="T" skill="arcanelore" +2'
            );
        })
    );

    it(
        "keeps sorting and drafts across nested variant renders and discards unsupported attributes",
        withModifierEffect('item.castDuration unit="T" +2', async (effect) => {
            const unit = getElement<HTMLElement>(helperElement(), "[data-attribute=unit]").getBoundingClientRect();
            const value = getElement<HTMLElement>(helperElement(), "[name=modifierValue]").getBoundingClientRect();
            const skill = getElement<HTMLElement>(
                helperElement(),
                '[data-attribute-picker="skill"] summary'
            ).getBoundingClientRect();
            const item = getElement<HTMLElement>(helperElement(), "[data-attribute=item]").getBoundingClientRect();
            expect(unit.top).to.be.closeTo(value.top, 1);
            expect(unit.right).to.be.lessThan(value.left);
            expect(skill.top).to.be.greaterThan(value.bottom);
            expect(item.top).to.be.greaterThan(skill.bottom);
            change(helperElement(), "[data-attribute=unit]", "min");
            change(helperElement(), "[name=modifierValue]", "3");
            getElement<HTMLElement>(helperElement(), ".modifier-picker summary").click();
            change(helperElement(), "[name=modifierSearch]", "item");
            getElement<HTMLInputElement>(helperElement(), "[name=modifierSort][value=alphabetical]").click();
            getElement<HTMLElement>(helperElement(), ".modifier-picker summary").click();
            await selectVariant("item.castDuration", "item.castDuration.multiplier");
            await passesEventually(
                () =>
                    expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                        "item.castDuration.multiplier 3"
                    ),
                2000,
                50
            );
            expect(helperElement().querySelector("[data-attribute=unit]")).to.equal(null);
            expect(helperElement().querySelector("[data-attribute=itemType]")).to.equal(null);
            expect(
                getElement<HTMLInputElement>(helperElement(), "[name=modifierSort][value=alphabetical]").checked
            ).to.equal(true);
            expect(getElement<HTMLInputElement>(helperElement(), "[name=modifierSearch]").value).to.equal("item");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.system.modifiers[0].path).to.equal("item.castDuration.multiplier");
                    expect(effect.system.modifiers[0].attributes).not.to.have.property("unit");
                },
                2500,
                50
            );
        })
    );

    it(
        "blocks fractional fumble steps and persists an Arcane Lore filter",
        withModifierEffect("", async (effect, sheet, actor) => {
            await selectModifier("lowerfumbleresult", "[name=modifierValue]");
            const picker = getElement<HTMLDetailsElement>(helperElement(), '[data-attribute-picker="skill"]');
            getElement<HTMLElement>(picker, "summary").click();
            getElement<HTMLElement>(picker, '[data-picker-value="arcanelore"]').click();
            const value = getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]");
            change(helperElement(), "[name=modifierValue]", "1.5");
            expect(value.getAttribute("aria-invalid")).to.equal("true");
            expect(
                getElement<HTMLElement>(helperElement(), `[id="${value.getAttribute("aria-errormessage")}"]`)
                    .textContent
            ).to.equal("Bitte eine ganze Zahl als Anzahl der Tabellenstufen angeben.");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            expect(document.body.contains(helperElement())).to.equal(true);
            expect(effect.system.modifiers).to.have.length(0);
            change(helperElement(), "[name=modifierValue]", "2");
            expect(value.getAttribute("aria-invalid")).not.to.equal("true");
            const raw = 'lowerfumbleresult skill="arcanelore" +2';
            expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal(raw);
                    expect(effect.system.modifiers).to.have.length(1);
                    expect(document.querySelector(".modifier-helper")).to.equal(null);
                },
                2500,
                50
            );
            expect(
                await actor.modifier
                    .getForId("lowerfumbleresult")
                    .withAttributeValuesOrAbsent("skill", "arcanelore")
                    .getModifiers()
                    .sum()
            ).to.equal(2);
            expect(
                await actor.modifier
                    .getForId("lowerfumbleresult")
                    .withAttributeValuesOrAbsent("skill", "firemagic")
                    .getModifiers()
                    .sum()
            ).to.equal(0);
            await openFromSheet(sheet.element);
            expect(
                getElement<HTMLElement>(helperElement(), '[data-attribute-picker="skill"] summary').textContent
            ).to.include("Arkane Kunde");
        })
    );

    it(
        "validates incompatible filters inline without rerendering or losing the value",
        withModifierEffect("item.damage +2", async (effect) => {
            const field = getElement<HTMLInputElement>(helperElement(), "[data-attribute=spellType]");
            change(helperElement(), "[data-attribute=item]", "Test item");
            change(helperElement(), "[data-attribute=spellType]", "Schaden");
            expect(field.getAttribute("aria-invalid")).to.equal("true");
            expect(getElement<HTMLElement>(helperElement(), "[data-error-for=spellType]").hidden).to.equal(false);
            const hint = getElement<HTMLElement>(field.closest(".modifier-helper-control")!, ".modifier-helper-hint");
            expect(hint.textContent).to.include("Zaubertypus");
            expect(hint.hidden).to.equal(false);
            change(helperElement(), "[data-attribute=item]", "");
            expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=spellType]")).to.equal(field);
            expect(field.getAttribute("aria-invalid")).to.equal("false");
            expect(hint.textContent).to.include("Zaubertypus");
            expect(getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]").value).to.equal("2");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            await passesEventually(
                () => expect(effect.system.modifiers[0].attributes.spellType).to.equal("schaden"),
                2500,
                50
            );
        })
    );

    it(
        "keeps invalid input open and cancellation leaves the effect unchanged",
        withModifierEffect("defense +2", async (effect) => {
            await selectModifier("check.require", "[data-attribute=rollType]");
            getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
            expect(helperElement()).to.exist;
            expect(getElement<HTMLElement>(helperElement(), "[data-error-for=rollType]").hidden).to.equal(false);
            expect(
                getElement<HTMLElement>(helperElement(), "[data-attribute=rollType]").getAttribute("aria-invalid")
            ).to.equal("true");
            await closeHelper();
            expect(effect.getFlag("splittermond", "rawInput")).to.equal("defense +2");
        })
    );
}
