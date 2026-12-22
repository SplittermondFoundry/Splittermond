import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { withActor } from "../fixtures";
import { passesEventually } from "../../util";
import type SplittermondWeaponItem from "module/item/weapon";
import type SplittermondItemEffectsSheet from "module/item/sheets/item-effects-sheet";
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

export function featureRowsTests({ it, expect }: QuenchBatchContext) {
    it(
        "adds multiple features with independent levels through separate helper drafts",
        withActor(async (actor) => {
            const [weapon] = (await actor.createEmbeddedDocuments("Item", [
                {
                    name: "Helper multiple features",
                    type: "weapon",
                    system: {
                        equipped: true,
                        features: { internalFeatureList: [{ name: "Scharf", value: 1 }] },
                    },
                },
            ])) as SplittermondWeaponItem[];
            const sheet = weapon.sheet as SplittermondItemEffectsSheet;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                for (const [feature, value] of [
                    ["Scharf", "2"],
                    ["Kritisch", "3"],
                ]) {
                    await selectModifier("item.addFeature", "[data-attribute=feature]");
                    const picker = getElement<HTMLDetailsElement>(helperElement(), '[data-attribute-picker="feature"]');
                    getElement<HTMLElement>(picker, "summary").click();
                    getElement<HTMLElement>(picker, `[data-picker-value="${feature}"]`).click();
                    change(helperElement(), "[name=modifierValue]", value);
                    if (feature === "Scharf") await draftAction("addModifier");
                }
                const raw =
                    'item.addFeature feature="Scharf" item="Helper multiple features" +2, item.addFeature feature="Kritisch" item="Helper multiple features" +3';
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
                await applyItemEffects(sheet.element, raw);
                await passesEventually(
                    () => {
                        expect(weapon.effects.size).to.equal(2);
                        expect(weapon.system.features.featureValue("Scharf")).to.equal(3);
                        expect(weapon.system.features.featureValue("Kritisch")).to.equal(3);
                    },
                    2500,
                    50
                );
            });
        })
    );

    it(
        "persists automatic levels on unscaled features alongside an explicit level",
        withActor(async (actor) => {
            const [weapon] = (await actor.createEmbeddedDocuments("Item", [
                { name: "Helper unscaled features", type: "weapon", system: { equipped: true } },
            ])) as SplittermondWeaponItem[];
            const sheet = weapon.sheet as SplittermondItemEffectsSheet;
            await withOpenSheet(sheet, async () => {
                await openFromSheet(sheet.element);
                const path = "item.addFeature";
                await selectModifier(path, "[data-attribute=feature]");
                change(helperElement(), "[data-attribute=feature]", "Wuchtig");
                expect(getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]").required).to.equal(false);
                expect(
                    getElement<HTMLElement>(helperElement(), ".modifier-helper-value").getBoundingClientRect().height
                ).to.equal(0);
                expect(
                    getElement<HTMLElement>(
                        helperElement(),
                        '[data-attribute-picker="feature"]'
                    ).getBoundingClientRect().width
                ).to.be.closeTo(
                    getElement<HTMLElement>(helperElement(), ".modifier-helper-field-grid").getBoundingClientRect()
                        .width,
                    1
                );
                await draftAction("addFeature");
                const firstRow = getElement<HTMLElement>(helperElement(), "[data-feature-row]");
                change(firstRow, "[data-attribute=feature]", "Freihändig");
                expect(
                    getElement<HTMLElement>(firstRow, ".modifier-helper-value").getBoundingClientRect().height
                ).to.equal(0);
                await draftAction("addFeature");
                const rows = [...helperElement().querySelectorAll<HTMLElement>("[data-feature-row]")];
                change(rows[1], "[data-attribute=feature]", "Kritisch");
                expect(getElement<HTMLInputElement>(rows[1], "[name=modifierValue]").required).to.equal(true);
                expect(
                    getElement<HTMLElement>(rows[1], ".modifier-helper-value").getBoundingClientRect().height
                ).to.be.greaterThan(20);
                change(rows[1], "[name=modifierValue]", "3");
                const raw = `${path} feature="Wuchtig" item="Helper unscaled features" +1, ${path} feature="Freihändig" item="Helper unscaled features" +1, ${path} feature="Kritisch" item="Helper unscaled features" +3`;
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
                await draftAction("addModifier");
                await draftAction("editModifier", 0);
                expect(getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]").required).to.equal(false);
                expect(
                    getElement<HTMLElement>(helperElement(), ".modifier-helper-value").getBoundingClientRect().height
                ).to.equal(0);
                await applyItemEffects(sheet.element, raw);
                await passesEventually(
                    () => {
                        expect(weapon.effects.size).to.equal(3);
                        expect(weapon.system.features.featureValue("Wuchtig")).to.equal(1);
                        expect(weapon.system.features.featureValue("Freihändig")).to.equal(1);
                        expect(weapon.system.features.featureValue("Kritisch")).to.equal(3);
                    },
                    2500,
                    50
                );
            });
        })
    );

    for (const path of ["item.addFeature", "item.mergeFeature"] as const) {
        it(
            `builds ${path} rows with shared filters and independent levels, then persists separate effects`,
            withActor(async (actor) => {
                const [weapon] = (await actor.createEmbeddedDocuments("Item", [
                    {
                        name: "Helper feature rows",
                        type: "weapon",
                        system: {
                            equipped: true,
                            skill: "blades",
                            features: {
                                internalFeatureList: [
                                    { name: "Scharf", value: 4 },
                                    { name: "Kritisch", value: 1 },
                                ],
                            },
                        },
                    },
                ])) as SplittermondWeaponItem[];
                const sheet = weapon.sheet as SplittermondItemEffectsSheet;
                await withOpenSheet(sheet, async () => {
                    await openFromSheet(sheet.element);
                    await selectModifier(path, "[data-attribute=feature]");
                    const firstPicker = getElement<HTMLDetailsElement>(
                        helperElement(),
                        '[data-attribute-picker="feature"]'
                    );
                    getElement<HTMLElement>(firstPicker, "summary").click();
                    getElement<HTMLElement>(firstPicker, '[data-picker-value="Scharf"]').click();
                    const primaryValue = getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]");
                    change(helperElement(), "[name=modifierValue]", "Infinity");
                    expect(primaryValue.getAttribute("aria-invalid")).to.equal("true");
                    expect(
                        getElement<HTMLElement>(
                            helperElement(),
                            `[id="${primaryValue.getAttribute("aria-errormessage")}"]`
                        ).textContent
                    ).to.equal("Bitte eine positive ganze Zahl als Merkmalsstufe angeben.");
                    getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                    expect(document.body.contains(helperElement())).to.equal(true);
                    expect(getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input").value).to.equal("");
                    expect(weapon.effects.size).to.equal(0);
                    change(helperElement(), "[name=modifierValue]", "2");
                    change(helperElement(), "[data-attribute=item]", weapon.name);
                    change(helperElement(), "[data-attribute=itemType]", "weapon");
                    change(helperElement(), "[data-attribute=skill]", "blades");
                    await draftAction("addFeature");
                    let row = getElement<HTMLElement>(helperElement(), "[data-feature-row]");
                    const value = getElement<HTMLInputElement>(row, "[name=modifierValue]");
                    const picker = getElement<HTMLDetailsElement>(row, '[data-attribute-picker="feature"]');
                    expect(document.activeElement).to.equal(getElement(picker, "summary"));
                    expect(value.getBoundingClientRect().top).to.be.closeTo(
                        getElement<HTMLElement>(picker, "summary").getBoundingClientRect().top,
                        1
                    );
                    expect(
                        getElement<HTMLElement>(row, "[data-action=removeFeature]").getBoundingClientRect().bottom
                    ).to.be.at.most(value.getBoundingClientRect().top);
                    getElement<HTMLElement>(picker, "summary").click();
                    change(picker, 'input[type="search"]', "kritisch");
                    getElement<HTMLElement>(picker, '[data-picker-value="Kritisch"]').click();
                    change(row, "[name=modifierValue]", "0");
                    expect(
                        getElement<HTMLElement>(row, ".modifier-helper-value .modifier-helper-error").textContent
                    ).to.equal("Bitte eine positive ganze Zahl als Merkmalsstufe angeben.");
                    expect(value.getAttribute("aria-invalid")).to.equal("true");
                    getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                    expect(document.body.contains(helperElement())).to.equal(true);
                    expect(getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input").value).to.equal("");
                    expect(weapon.effects.size).to.equal(0);
                    change(row, "[name=modifierValue]", "3");
                    await draftAction("addFeature");
                    const rows = [...helperElement().querySelectorAll<HTMLElement>("[data-feature-row]")];
                    getElement<HTMLButtonElement>(rows[1], "[data-action=removeFeature]").click();
                    await passesEventually(
                        () => expect(helperElement().querySelectorAll("[data-feature-row]")).to.have.length(1),
                        2000,
                        50
                    );
                    const raw = `${path} feature="Scharf" item="Helper feature rows" itemType="weapon" skill="blades" +2, ${path} feature="Kritisch" item="Helper feature rows" itemType="weapon" skill="blades" +3`;
                    expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(raw);
                    await draftAction("addModifier");
                    await draftAction("editModifier", 0);
                    row = getElement<HTMLElement>(helperElement(), "[data-feature-row]");
                    expect(getElement<HTMLInputElement>(row, "[data-attribute=feature]").value).to.equal("Kritisch");
                    expect(getElement<HTMLInputElement>(row, "[name=modifierValue]").value).to.equal("3");
                    await applyItemEffects(sheet.element, raw);
                    await passesEventually(
                        () => {
                            expect(weapon.effects.size).to.equal(2);
                            expect(weapon.system.features.featureValue("Scharf")).to.equal(
                                path === "item.addFeature" ? 6 : 4
                            );
                            expect(weapon.system.features.featureValue("Kritisch")).to.equal(
                                path === "item.addFeature" ? 4 : 3
                            );
                        },
                        2500,
                        50
                    );
                });
            })
        );
    }
}
