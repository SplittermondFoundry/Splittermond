import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { withActor } from "../fixtures";
import { passesEventually } from "../../util";
import type { SplittermondActiveEffectConfig } from "module/activeEffect/sheets/SplittermondActiveEffectConfig";
import type SplittermondItem from "module/item/item";
import type SplittermondWeaponItem from "module/item/weapon";
import type SplittermondItemEffectsSheet from "module/item/sheets/item-effects-sheet";
import type { SplittermondActiveEffect } from "module/activeEffect";
import {
    getElement,
    helperElement,
    change,
    selectModifier,
    withOpenSheet,
    draftAction,
    openFromSheet,
    applyItemEffects,
} from "./support";

export function improvementsTests({ it, expect }: QuenchBatchContext) {
    it(
        "uses the armor source for feature choices and persists the selected cold-protection level without damage resistance",
        withActor(async (actor) => {
            const [armor] = (await actor.createEmbeddedDocuments("Item", [
                { name: "Helper cold armor", type: "armor", system: { equipped: true } },
            ])) as SplittermondItem[];
            const sheet = armor.sheet as SplittermondItemEffectsSheet;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                await selectModifier("item.addFeature", "[data-attribute=feature]");
                expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=item]").value).to.equal(
                    armor.name
                );
                const picker = getElement<HTMLElement>(helperElement(), '[data-attribute-picker="feature"]');
                expect(picker.querySelector('[data-picker-value="Stabil"]')).not.to.equal(null);
                expect(picker.querySelector('[data-picker-value="Dornen"]')).to.equal(null);
                expect(picker.querySelector('[data-picker-value="Behinderung"]')).to.equal(null);
                getElement<HTMLElement>(picker, "summary").click();
                getElement<HTMLElement>(picker, '[data-picker-value="Kälteschutz"]').click();
                await passesEventually(() => getElement(helperElement(), "select[name=modifierValue]"), 2000, 50);
                const value = getElement<HTMLSelectElement>(helperElement(), "select[name=modifierValue]");
                expect(value.value).to.equal("1");
                const checkbox = getElement<HTMLInputElement>(helperElement(), "[data-adjustment-enabled]");
                expect(checkbox.getBoundingClientRect().width).to.equal(20);
                expect(checkbox.getBoundingClientRect().height).to.equal(20);
                change(helperElement(), "[name=modifierValue]", "2");
                const feature = 'item.addFeature feature="Kälteschutz" item="Helper cold armor" +2';
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                    `${feature}, handicap +2`
                );
                checkbox.click();
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(feature);
                checkbox.click();
                getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                await passesEventually(
                    () =>
                        expect(getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input").value).to.equal(
                            `${feature}, handicap +2`
                        ),
                    2000,
                    50
                );
                getElement<HTMLButtonElement>(sheet.element, "[data-action=add-effect]").click();
                await passesEventually(
                    () => {
                        const effects = armor.effects.contents as SplittermondActiveEffect[];
                        expect(effects).to.have.length(2);
                        expect(effects.map((effect) => effect.getFlag("splittermond", "rawInput"))).to.have.members([
                            feature,
                            "handicap +2",
                        ]);
                    },
                    2500,
                    50
                );
            });
        })
    );

    it(
        "gets shield context from an existing effect without narrowing its stored filter and defaults new feature drafts to the shield name",
        withActor(async (actor) => {
            const [shield] = (await actor.createEmbeddedDocuments("Item", [
                { name: "Helper shield context", type: "shield" },
            ])) as SplittermondItem[];
            const [effect] = (await shield.createEmbeddedDocuments("ActiveEffect", [
                {
                    name: "Helper shield effect",
                    type: "modifier",
                    flags: { splittermond: { rawInput: 'item.mergeFeature feature="Verbesserte Defensive" +1' } },
                    system: { modifiers: [], costModifiers: [] },
                },
            ])) as SplittermondActiveEffect[];
            const sheet = effect.sheet as SplittermondActiveEffectConfig;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=item]").value).to.equal("");
                expect(getElement<HTMLElement>(helperElement(), "[data-feature-adjustment] p").textContent).to.equal(
                    "Höchstens einmal."
                );
                const picker = getElement<HTMLElement>(helperElement(), '[data-attribute-picker="feature"]');
                expect(picker.querySelector('[data-picker-value="Gehärtet"]')).not.to.equal(null);
                expect(picker.querySelector('[data-picker-value="Deckung"]')).not.to.equal(null);
                expect(picker.querySelector('[data-picker-value="Stabil"]')).to.equal(null);
                expect(picker.querySelector('[data-picker-value="Verbesserte Exaktheit"]')).to.equal(null);
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(
                    'item.mergeFeature feature="Verbesserte Defensive" +1'
                );
                await selectModifier("item.addFeature", "[data-attribute=feature]");
                expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=item]").value).to.equal(
                    shield.name
                );
            });
        })
    );

    it(
        "persists a critical improvement with its companion and reopens it as a single effect",
        withActor(async (actor) => {
            const [weapon] = (await actor.createEmbeddedDocuments("Item", [
                {
                    name: "Helper improved critical",
                    type: "weapon",
                    system: {
                        equipped: true,
                        features: { internalFeatureList: [{ name: "Kritisch", value: 1 }] },
                    },
                },
            ])) as SplittermondWeaponItem[];
            const sheet = weapon.sheet as SplittermondItemEffectsSheet;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                const path = "item.addFeature";
                await selectModifier(path, "[data-attribute=feature]");
                const picker = getElement<HTMLElement>(helperElement(), '[data-attribute-picker="feature"]');
                getElement<HTMLElement>(picker, "summary").click();
                change(picker, 'input[type="search"]', "Verbesserter Kritischer Schaden");
                getElement<HTMLElement>(picker, '[data-picker-value="Verbesserter Kritischer Schaden"]').click();
                await passesEventually(() => getElement(helperElement(), "[data-adjustment-enabled]"), 2000, 50);
                expect(getElement<HTMLInputElement>(helperElement(), "[data-adjustment-enabled]").checked).to.equal(
                    true
                );
                expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=item]").value).to.equal(
                    weapon.name
                );
                const raw = `${path} feature="Verbesserter Kritischer Schaden" item="Helper improved critical" +1, item.addFeature feature="Kritisch" item="Helper improved critical" +2`;
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
                await draftAction("addModifier");
                await draftAction("editModifier", 0);
                expect(helperElement().querySelector("[data-feature-row]")).to.equal(null);
                expect(getElement<HTMLInputElement>(helperElement(), "[data-adjustment-enabled]").checked).to.equal(
                    true
                );
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
                await applyItemEffects(sheet.element, raw);
                await passesEventually(
                    () => {
                        expect(weapon.effects.size).to.equal(2);
                        expect(weapon.system.features.featureValue("Kritisch")).to.equal(3);
                    },
                    3000,
                    50
                );
                await passesEventually(
                    () => expect(document.querySelector(".modifier-helper")).to.equal(null),
                    2000,
                    50
                );
                const effect = (weapon.effects.contents as SplittermondActiveEffect[]).find(
                    (entry) => entry.getFlag("splittermond", "rawInput") === raw.split(", ")[0]
                )!;
                const effectSheet = effect.sheet as SplittermondActiveEffectConfig;
                await withOpenSheet(effectSheet, async () => {
                    await openFromSheet(effectSheet.element);
                    const checkbox = getElement<HTMLInputElement>(helperElement(), "[data-adjustment-enabled]");
                    expect(checkbox.checked).to.equal(false);
                    expect(checkbox.disabled).to.equal(true);
                    expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw.split(", ")[0]);
                });
            });
        })
    );

    it(
        "selects a skill and emphasis for a repeatable improvement without copying its item filters to the actor modifier",
        withActor(async (actor) => {
            const [item] = (await actor.createEmbeddedDocuments("Item", [
                { name: "Helper skill improvement", type: "equipment" },
            ])) as SplittermondItem[];
            const sheet = item.sheet as SplittermondItemEffectsSheet;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                await selectModifier("item.addFeature", "[data-attribute=feature]");
                change(helperElement(), "[data-attribute=feature]", "Fertigkeitsbonus");
                await passesEventually(
                    () => getElement(helperElement(), "[data-feature-adjustment] [data-attribute=skill]"),
                    2000,
                    50
                );
                const value = getElement<HTMLSelectElement>(helperElement(), "[name=modifierValue]");
                expect(value.tagName).to.equal("SELECT");
                expect(value.value).to.equal("1");
                const adjustment = getElement<HTMLElement>(helperElement(), "[data-feature-adjustment]");
                const picker = getElement<HTMLElement>(adjustment, '[data-attribute-picker="skill"]');
                getElement<HTMLElement>(picker, "summary").click();
                change(picker, 'input[type="search"]', "Akrobatik");
                getElement<HTMLElement>(picker, '[data-picker-value="acrobatics"]').click();
                change(adjustment, "[data-attribute=emphasis]", "Balance");
                change(helperElement(), "[name=modifierValue]", "2");
                change(helperElement(), "[data-attribute=item]", item.name);
                const raw =
                    'item.addFeature feature="Fertigkeitsbonus" item="Helper skill improvement" +2, actor.skills skill="acrobatics" emphasis="Balance" +2';
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
                getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                await passesEventually(
                    () =>
                        expect(getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input").value).to.equal(
                            raw
                        ),
                    2000,
                    50
                );
                await passesEventually(
                    () => expect(document.querySelector(".modifier-helper")).to.equal(null),
                    2000,
                    50
                );
                getElement<HTMLButtonElement>(sheet.element, "[data-action=add-effect]").click();
                await passesEventually(
                    () => {
                        expect(item.effects.size).to.equal(2);
                        const effects = item.effects.contents as SplittermondActiveEffect[];
                        const bonus = effects.find(
                            (entry) => entry.getFlag("splittermond", "rawInput") === raw.split(", ")[1]
                        )!;
                        if (!("modifiers" in bonus.system)) throw new Error("Missing modifier data");
                        expect(bonus.system.modifiers[0].attributes).to.deep.equal({
                            name: "Balance",
                            type: "equipment",
                            skill: "acrobatics",
                            emphasis: "Balance",
                        });
                    },
                    3000,
                    50
                );
            });
        })
    );
    it(
        "blocks a sharpness increase at the W6 limit and persists a legal merge",
        withActor(async (actor) => {
            const [weapon] = (await actor.createEmbeddedDocuments("Item", [
                {
                    name: "Helper blade",
                    type: "weapon",
                    system: { equipped: true, features: { internalFeatureList: [{ name: "Scharf", value: 2 }] } },
                },
            ])) as SplittermondWeaponItem[];
            const sheet = weapon.sheet as SplittermondItemEffectsSheet;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                await selectModifier("item.mergeFeature", "[data-attribute=feature]");
                change(helperElement(), "[data-attribute=feature]", "Verbesserte Schärfe");
                const level = "[data-attribute=currentLevel]";
                await passesEventually(() => getElement(helperElement(), level), 2000, 50);
                expect(getElement<HTMLSelectElement>(helperElement(), "[data-attribute=die]").value).to.equal("6");

                change(helperElement(), level, "3");
                getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                expect(getElement(helperElement(), level).getAttribute("aria-invalid")).to.equal("true");
                expect(getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input").value).to.equal("");

                change(helperElement(), level, "2");
                const raw =
                    'item.mergeFeature feature="Verbesserte Schärfe" item="Helper blade" +1, item.mergeFeature feature="Scharf" item="Helper blade" +3';
                await applyItemEffects(sheet.element, raw);
                await passesEventually(
                    () => {
                        expect(weapon.effects.size).to.equal(2);
                        expect(weapon.system.features.featureValue("Scharf")).to.equal(3);
                    },
                    2500,
                    50
                );
            });
        })
    );
}
