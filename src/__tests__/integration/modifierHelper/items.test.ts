import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { withActor } from "../fixtures";
import { passesEventually } from "../../util";
import type SplittermondItem from "module/item/item";
import type SplittermondItemEffectsSheet from "module/item/sheets/item-effects-sheet";
import type { SplittermondActiveEffect } from "module/activeEffect";
import { openModifierHelper } from "module/modifierHelper";
import {
    getElement,
    helperElement,
    change,
    selectModifier,
    closeHelper,
    withOpenSheet,
    draftAction,
    openFromSheet,
} from "./support";

export function itemsTests({ it, expect }: QuenchBatchContext) {
    it(
        "keeps typed text on a new weapon when opening the helper and adds both effects",
        withActor(async (actor) => {
            const [item] = (await actor.createEmbeddedDocuments("Item", [
                { name: "Helper weapon", type: "weapon" },
            ])) as SplittermondItem[];
            const sheet = item.sheet as SplittermondItemEffectsSheet;
            await withOpenSheet(sheet, async () => {
                change(sheet.element, ".effect-modifier-input", "defense +1");
                await openFromSheet(sheet.element);
                await selectModifier("item.damage", "[data-attribute=damageType]");
                change(helperElement(), "[name=modifierValue]", "2");
                change(helperElement(), "[data-attribute=itemType]", "weapon");
                getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                await passesEventually(
                    () => {
                        expect(getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input").value).to.equal(
                            'defense +1, item.damage itemType="weapon" +2'
                        );
                    },
                    2000,
                    50
                );
                expect(item.effects.size).to.equal(0);
                getElement<HTMLButtonElement>(sheet.element, "[data-action=add-effect]").click();
                await passesEventually(() => expect(item.effects.size).to.equal(2), 2500, 50);
                const effects = item.effects.contents as SplittermondActiveEffect[];
                expect(
                    effects.some(
                        (effect) =>
                            "modifiers" in effect.system &&
                            effect.system.modifiers.some((modifier) => modifier.path === "item.damage")
                    )
                ).to.equal(true);
            });
        })
    );

    it(
        "edits a mixed draft list before appending it and persisting separate item effects",
        withActor(async (actor) => {
            const [item] = (await actor.createEmbeddedDocuments("Item", [
                { name: "Helper multiple modifiers", type: "weapon" },
            ])) as SplittermondItem[];
            const sheet = item.sheet as SplittermondItemEffectsSheet;
            const input = () => getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input");
            await withOpenSheet(sheet, async () => {
                input().value = "defense +1";
                await openFromSheet(sheet.element);
                await selectModifier("item.damage", "[name=modifierValue]");
                change(helperElement(), "[data-attribute=item]", "Sword, Shield");
                change(helperElement(), "[name=modifierValue]", "2");
                await draftAction("addModifier");
                await selectModifier("focus.reduction", "[name=modifierValue]");
                change(helperElement(), "[name=modifierValue]", "K1V1");
                change(helperElement(), "[data-attribute=skill]", "firemagic");
                await draftAction("editModifier", 0);
                expect(getElement<HTMLInputElement>(helperElement(), "[data-attribute=item]").value).to.equal(
                    "Sword, Shield"
                );
                change(helperElement(), "[name=modifierValue]", "3");
                await draftAction("editModifier", 1);
                expect(getElement<HTMLInputElement>(helperElement(), "[name=modifierValue]").value).to.equal("K1V1");
                await draftAction("addModifier");
                await selectModifier("speed", "[name=modifierValue]");
                await draftAction("removeModifier", 2);
                expect(input().value).to.equal("defense +1");
                expect(item.effects.size).to.equal(0);
                const draft = 'item.damage item="Sword, Shield" +3, focus.reduction skill="firemagic" K1V1';
                expect(getElement<HTMLOutputElement>(helperElement(), "output").value).to.equal(draft);
                getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                await passesEventually(() => expect(input().value).to.equal(`defense +1, ${draft}`), 2000, 50);
                getElement<HTMLButtonElement>(sheet.element, "[data-action=add-effect]").click();
                await passesEventually(
                    () => {
                        const effects = item.effects.contents as SplittermondActiveEffect[];
                        expect(effects).to.have.length(3);
                        const damage = effects.find(
                            (effect) =>
                                effect.getFlag("splittermond", "rawInput") === 'item.damage item="Sword, Shield" +3'
                        )!;
                        const focus = effects.find(
                            (effect) =>
                                effect.getFlag("splittermond", "rawInput") === 'focus.reduction skill="firemagic" K1V1'
                        )!;
                        if (!("modifiers" in damage.system) || !("costModifiers" in focus.system))
                            throw new Error("Missing structured modifier data");
                        expect(damage.system.modifiers[0].serializedValue).to.deep.equal({
                            type: "amount",
                            amount: 3,
                        });
                        expect(damage.system.modifiers[0].attributes.item).to.equal("Sword, Shield");
                        expect(focus.system.costModifiers[0].attributes.skill).to.equal("firemagic");
                    },
                    2500,
                    50
                );
            });
        })
    );

    it("discards all staged list entries on cancellation", async () => {
        const input = document.createElement("input");
        input.value = "defense +1";
        document.body.append(input);
        const helper = openModifierHelper(
            { name: "Helper cancel list", uuid: "", actor: null, isOwner: false },
            null,
            () => input,
            { append: true }
        )!;
        try {
            await passesEventually(helperElement, 2000, 50);
            await selectModifier("speed", "[name=modifierValue]");
            change(helperElement(), "[name=modifierValue]", "2");
            await draftAction("addModifier");
            await closeHelper();
            expect(input.value).to.equal("defense +1");
        } finally {
            try {
                await helper.close();
            } finally {
                input.remove();
            }
        }
    });

    for (const type of ["equipment", "mastery"] as const) {
        it(
            `adds through the ${type} effects input and retains new effects alongside legacy modifiers after later updates`,
            withActor(async (actor) => {
                const initial = type === "mastery" ? 'skills skill="${skill}" +1' : "defense +1";
                const [item] = (await actor.createEmbeddedDocuments("Item", [
                    {
                        name: "Helper property integration",
                        type,
                        system: { modifier: initial, ...(type === "mastery" ? { skill: "acrobatics" } : {}) },
                    },
                ])) as SplittermondItem[];
                const sheet = item.sheet as SplittermondItemEffectsSheet;
                await withOpenSheet(sheet, async () => {
                    expect(sheet.element.querySelector("[data-action=modifier-helper-property]")).to.equal(null);
                    await openFromSheet(sheet.element);
                    await selectModifier("resistance", "[data-attribute=damageType]");
                    change(helperElement(), "[data-attribute=damageType]", "cold");
                    change(helperElement(), "[name=modifierValue]", "2");
                    await draftAction("addModifier");
                    await selectModifier("speed", "[name=modifierValue]");
                    change(helperElement(), "[name=modifierValue]", "3");
                    getElement<HTMLButtonElement>(helperElement(), "[data-action=applyModifier]").click();
                    expect(getElement<HTMLInputElement>(sheet.element, ".effect-modifier-input").value).to.equal(
                        "resistance.cold +2, speed +3"
                    );
                    getElement<HTMLButtonElement>(sheet.element, "[data-action=add-effect]").click();
                    const verifyEffects = () => {
                        const effects = item.effects.contents as SplittermondActiveEffect[];
                        expect(effects).to.have.length(3);
                        expect(
                            effects.some((effect) => effect.getFlag("splittermond", "rawInput") === "speed +3")
                        ).to.equal(true);
                        const resistance = effects.find(
                            (effect) => effect.getFlag("splittermond", "rawInput") === "resistance.cold +2"
                        )!;
                        expect(resistance.type).to.equal("modifier");
                        if (!("modifiers" in resistance.system)) throw new Error("Missing structured modifier data");
                        expect(resistance.system.modifiers[0].path).to.equal("resistance.cold");
                        expect(resistance.system.modifiers[0].serializedValue).to.deep.equal({
                            type: "amount",
                            amount: 2,
                        });
                    };
                    await passesEventually(
                        () => {
                            expect(
                                getElement<HTMLInputElement>(sheet.element, '[name="system.modifier"]').value
                            ).to.equal(initial);
                            verifyEffects();
                        },
                        3000,
                        50
                    );
                    await item.update(
                        type === "mastery" ? { "system.skill": "athletics" } : { name: "Helper property renamed" }
                    );
                    await passesEventually(
                        () => {
                            verifyEffects();
                            if (type === "mastery") {
                                expect(
                                    item.effects.contents.some(
                                        (effect) =>
                                            effect.getFlag("splittermond", "rawInput") === 'skills skill="athletics" +1'
                                    )
                                ).to.equal(true);
                            }
                        },
                        3000,
                        50
                    );
                    await sheet.close();
                    await sheet.render(true);
                    expect(getElement<HTMLInputElement>(sheet.element, '[name="system.modifier"]').value).to.equal(
                        initial
                    );
                });
            })
        );
    }
}
