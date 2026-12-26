import { foundryApi } from "module/api/foundryApi";
import { splittermond } from "module/config";
import { MasteryDataModel } from "module/item/dataModel/MasteryDataModel";
import { SpellDataModel } from "module/item/dataModel/SpellDataModel";
import SplittermondSpellItem from "module/item/spell";
import { itemCreator } from "module/data/EntityCreator";
import ItemImporter from "module/util/item-importer";
import * as Machtexplosion from "../../resources/importSamples/GRW/spells/Machtexplosion.resource";
import sinon from "sinon";
import type { QuenchBatchContext } from "@ethaks/fvtt-quench";

import { itemTypes } from "module/config/itemTypes";
import { withActor } from "../fixtures";
import { closeSheets, closeSheetsAfterTest } from "../cleanup";
import type SplittermondItem from "module/item/item";
import SplittermondWeaponSheet from "module/item/sheets/weapon-sheet";
import { passesEventually } from "../../util";
import type SplittermondWeaponItem from "module/item/weapon";
import SplittermondItemSheet from "module/item/sheets/item-sheet";
import SplittermondSpellSheet from "module/item/sheets/spell-sheet";
import SplittermondAttackSheet from "module/item/sheets/attack-sheet";
import StatusEffectItemSheet from "module/item/sheets/StatusEffectItemSheet";
import type SplittermondEquipmentItem from "module/item/equipment";
import { addModifierEffects, isGenerated } from "module/activeEffect/effectBuilder";
import { getAddModifier } from "module/item/item";
import { copyCompendiumEffectToItem } from "module/activeEffect/compendiumEffectAssignment";

declare const Item: any;
declare const game: any;

export function itemTest(this: any, context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;
    describe("foundry API compatibility", () => {
        it(
            "has an actor attached if on an actor",
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    {
                        name: "Test Item",
                        type: "spell",
                        system: {},
                    },
                ]);
                const underTest = actor.items.find(() => true); //get first item

                expect(underTest!.actor, "Item defines actor").to.equal(actor);
            })
        );

        it("can create a new mastery item", async () => {
            const arcanespeedUuid = splittermond.modifier["arcanespeed"];
            let itemData = {
                type: "mastery",
                name: "Supermastery",
                folder: null,
                system: {
                    skill: "deathmagic",
                    availableIn: "deathmagic 1",
                    level: 1,
                    description: "abc",
                    isGrandmaster: false,
                    isManeuver: false,
                    source: "",
                    modifier: "",
                },
            };
            const item = (await foundryApi.createItem(itemData)) as SplittermondItem;

            expect(item.system).to.deep.equal(itemData.system);
            expect(item.system).to.be.instanceOf(MasteryDataModel);
            expect(item.name).to.equal(itemData.name);
            expect(item.type).to.equal(itemData.type);

            await copyCompendiumEffectToItem(item, arcanespeedUuid);
            const embeddedEffect = item.effects.find((e) => e.flags?.core?.sourceId === arcanespeedUuid);
            expect(embeddedEffect, "compendium effect copied onto mastery").to.exist;
            expect(embeddedEffect!.type, "embedded effect is modifier-typed").to.equal("modifier");
            expect(embeddedEffect!.transfer, "embedded effect transfers to actor").to.be.true;
            expect(embeddedEffect!.system.modifiers.length, "embedded effect has one modifier").to.equal(1);

            await Item.deleteDocuments([item.id]);
        });

        it("treats a missing mastery skill as null and round-trips null updates", async () => {
            const item = await itemCreator.createMastery({
                type: "mastery",
                name: "Meisterschaft ohne Fertigkeit",
                system: {},
            });

            try {
                expect(item.system).to.be.instanceOf(MasteryDataModel);
                expect(item.system, "initial skill is null").to.have.property("skill", null);

                await item.update({ "system.skill": "blades" });
                expect(item.system, "skill set to blades").to.have.property("skill", "blades");

                await item.update({ "system.skill": null });
                expect(item.system, "skill reset to null").to.have.property("skill", null);
            } finally {
                await Item.deleteDocuments([item.id]);
            }
        });

        it("can create a new spell item", async () => {
            let itemData = {
                type: "spell",
                name: "Megaspell",
                folder: null,
                system: {
                    skill: "deathmagic",
                    availableIn: "deathmagic 1",
                    castDuration: { value: 5, unit: "min" },
                    costs: "5000V5000",
                    skillLevel: 6,
                    description: "abc",
                    damage: {
                        stringInput: "500d10+200",
                    },
                    damageType: "physical",
                    costType: "V",
                    effectArea: "50km²",
                    enhancementDescription: "Obliterates everything",
                    enhancementCosts: "1",
                    degreeOfSuccessOptions: {
                        castDuration: false,
                        consumedFocus: false,
                        exhaustedFocus: false,
                        channelizedFocus: false,
                        effectDuration: false,
                        damage: false,
                        range: false,
                        effectArea: false,
                    },
                    difficulty: "",
                    effectDuration: "",
                    spellType: "",
                    features: {
                        internalFeatureList: [],
                    },
                    range: "",
                    source: "",
                },
            };
            const item = await foundryApi.createItem(itemData);

            expect(item).to.be.instanceOf(SplittermondSpellItem);
            expect(item.name).to.equal(itemData.name);
            expect(item.type).to.equal(itemData.type);
            expect(item.system).to.be.instanceOf(SpellDataModel);
            expect(item.system.toObject()).to.deep.equal({ ...itemData.system, ignoreDamageReduction: false });

            await Item.deleteDocuments([item.id]);
        });
    });
    describe("import test", () => {
        const sandbox = sinon.createSandbox();
        afterEach(() => sandbox.restore());

        it("can import a spell", async () => {
            sandbox.stub(ItemImporter, "_folderDialog").returns(Promise.resolve(""));
            sandbox.stub(ItemImporter, "_skillDialog").returns(Promise.resolve("fightmagic"));
            const itemCreatorSpy = sandbox.spy(itemCreator, "createSpell");

            const probe = sandbox.createStubInstance(ClipboardEvent);
            sandbox.stub(probe, "clipboardData").get(() => ({ getData: () => Machtexplosion.input }));
            await ItemImporter.pasteEventhandler(probe);

            const item = await itemCreatorSpy.lastCall.returnValue;
            const expectedItemSystem = {
                ...Machtexplosion.expected.system,
                features: {
                    _document: null,
                    internalFeatureList: Machtexplosion.expected.system.features.internalFeatureList,
                    triedToFindDocument: false,
                },
            };
            expect(item.system).to.deep.equal(expectedItemSystem);
            expect("img" in item && item.img).to.equal("icons/svg/daze.svg");

            await Item.deleteDocuments([item.id]);
        });
    });

    describe("item type completeness", () => {
        itemTypes.forEach((itemType) => {
            it(`itemType is present in item data models config '${itemType}'`, () => {
                expect(CONFIG.Item.dataModels).to.have.property(itemType);
            });
        });

        Object.keys(CONFIG.Item.dataModels).forEach((itemType) => {
            it(`Item data models key exists in item Type '${itemType}'`, () => {
                expect(itemTypes).to.contain(itemType);
            });
        });
    });

    describe("item sheet save operation", () => {
        let items: SplittermondItem[] = [];

        async function createItem(type: string) {
            const item = (await foundryApi.createItem({ type, name: "Test Item", system: {} })) as SplittermondItem;
            items.push(item);
            return item;
        }
        afterEach(async () => {
            await Item.deleteDocuments(items.map((i) => i.id));
            items = [];
        });

        async function enterInSheet(sheet: SplittermondItemSheet, inputName: string, value: string) {
            await sheet.render(true);
            const featureInput = sheet.element.querySelector(`input[name='${inputName}']`) as HTMLInputElement | null;
            void expect(featureInput, "Feature input found").to.not.be.null;
            featureInput!.value = value;
            featureInput!.dispatchEvent(new Event("input", { bubbles: true }));
            featureInput!.dispatchEvent(new Event("change", { bubbles: true }));
            await sheet.close();
        }

        function reductionCheckbox(sheet: SplittermondItemSheet, path = "system") {
            const field = `${path}.ignoreDamageReduction`;
            const checkbox = sheet.element.querySelector<HTMLInputElement>(`input[type="checkbox"][name="${field}"]`);
            expect(checkbox, field).to.exist;
            return checkbox!;
        }

        for (const [type, Sheet] of [
            ["weapon", SplittermondWeaponSheet],
            ["npcattack", SplittermondAttackSheet],
            ["spell", SplittermondSpellSheet],
            ["statuseffect", StatusEffectItemSheet],
        ] as const) {
            it(`saves and clears the reduction setting on the ${type} sheet`, async () => {
                const item = await createItem(type);
                const sheet = new Sheet({ document: item });
                await using _close = closeSheetsAfterTest(sheet);
                await sheet.render(true);
                expect(reductionCheckbox(sheet).checked, "legacy default").to.equal(false);

                reductionCheckbox(sheet).click();
                await passesEventually(() => expect(item.system).to.have.property("ignoreDamageReduction", true));
                await closeSheets(sheet);
                await sheet.render(true);
                expect(reductionCheckbox(sheet).checked, "enabled after reopening").to.equal(true);

                reductionCheckbox(sheet).click();
                await passesEventually(() => expect(item.system).to.have.property("ignoreDamageReduction", false));
                await closeSheets(sheet);
                await sheet.render(true);
                expect(reductionCheckbox(sheet).checked, "disabled after reopening").to.equal(false);
            });
        }

        it("saves a secondary attack that ignores reduction without changing the primary attack", async () => {
            const item = (await createItem("weapon")) as SplittermondWeaponItem;
            const sheet = new SplittermondWeaponSheet({ document: item });
            await using _close = closeSheetsAfterTest(sheet);
            await sheet.render(true);
            reductionCheckbox(sheet, "system.secondaryAttack").click();
            await passesEventually(() => expect(item.system.secondaryAttack?.ignoreDamageReduction).to.equal(true));
            await closeSheets(sheet);

            await sheet.render(true);
            expect(reductionCheckbox(sheet, "system.secondaryAttack").checked, "secondary").to.equal(true);
            expect(reductionCheckbox(sheet).checked, "primary").to.equal(false);
        });

        it("still offers spells without a damage type or category", async () => {
            const item = await createItem("spell");
            const sheet = new SplittermondSpellSheet({ document: item });
            await using _close = closeSheetsAfterTest(sheet);
            await sheet.render(true);
            for (const field of ["damageType", "costType"]) {
                expect(sheet.element.querySelector(`select[name="system.${field}"] option[value="null"]`), field).to
                    .exist;
            }
        });

        it("should save secondaryAttack features", async () => {
            const item = (await createItem("weapon")) as SplittermondWeaponItem;
            const sheet = new SplittermondWeaponSheet({ document: item });

            await enterInSheet(sheet, "system.secondaryAttack.features.innateFeatures", "Ablenkend");

            await passesEventually(
                () => expect(item.system.secondaryAttack!.features.innateFeatures).to.equal("Ablenkend"),
                1000,
                100
            );
        });

        it("should save weapon features", async () => {
            const item = (await createItem("weapon")) as SplittermondWeaponItem;
            const sheet = new SplittermondWeaponSheet({ document: item });

            await enterInSheet(sheet, "system.features.innateFeatures", "Ablenkend");

            await passesEventually(() => expect(item.system.features.innateFeatures).to.equal("Ablenkend"), 1000, 100);
        });

        it("should save cast duration", async () => {
            const item = (await createItem("spell")) as SplittermondSpellItem;
            const sheet = new SplittermondSpellSheet({ document: item });

            await enterInSheet(sheet, "system.castDuration.innateDuration", "20 T");

            await passesEventually(() => expect(item.system.castDuration.display).to.equal("20 T"), 1000, 100);
        });

        it("should save when numeric values are incremented", async () => {
            const item = (await createItem("equipment")) as SplittermondEquipmentItem;
            await item.update({ system: { quantity: 1 } });
            const sheet = new SplittermondItemSheet({ document: item });

            await sheet.render(true);
            const featureInput = sheet.element.querySelector(
                `input[name='system.quantity']`
            ) as HTMLInputElement | null;
            void expect(featureInput, "Feature input found").to.not.be.null;

            featureInput?.parentElement
                ?.querySelector("button[data-action='inc-value']")
                ?.dispatchEvent(new PointerEvent("click", { bubbles: true }));
            await sheet.close();

            expect(featureInput?.valueAsNumber, "Input was updated").to.equal(2);
            await passesEventually(() => expect(item.system.quantity).to.equal(2), 1000, 100);
        });

        it("should save when numeric values are incremented", async () => {
            const item = (await createItem("equipment")) as SplittermondEquipmentItem;
            await item.update({ system: { quantity: 2 } });
            const sheet = new SplittermondItemSheet({ document: item });

            await sheet.render(true);
            const featureInput = sheet.element.querySelector(
                `input[name='system.quantity']`
            ) as HTMLInputElement | null;
            void expect(featureInput, "Feature input found").to.not.be.null;

            featureInput?.parentElement
                ?.querySelector("button[data-action='dec-value']")
                ?.dispatchEvent(new PointerEvent("click", { bubbles: true }));
            await sheet.close();

            expect(featureInput?.valueAsNumber, "Input was updated").to.equal(1);
            await passesEventually(() => expect(item.system.quantity).to.equal(1), 1000, 100);
        });
    });

    describe("item sheet effects tab suppression", () => {
        let items: SplittermondItem[] = [];
        let sheets: SplittermondItemSheet[] = [];

        async function createItem(type: string) {
            const item = (await foundryApi.createItem({
                type,
                name: "Effects Test Item",
                system: {},
            })) as SplittermondItem;
            items.push(item);
            return item;
        }

        afterEach(async () => {
            await Promise.all(sheets.map((s) => s.close()));
            sheets = [];
            await Item.deleteDocuments(items.map((i) => i.id));
            items = [];
        });

        async function renderSheet(sheet: SplittermondItemSheet) {
            sheets.push(sheet);
            await sheet.render(true);
            return sheet;
        }

        function effectsNavEntry(sheet: SplittermondItemSheet): Element | null {
            return sheet.element.querySelector("nav [data-tab='effects'], [data-group='primary'][data-tab='effects']");
        }

        function effectsPanel(sheet: SplittermondItemSheet): Element | null {
            return sheet.element.querySelector(".effects-panel");
        }

        async function buildDropEvent(uuid: string): Promise<DragEvent> {
            const dataTransfer = new DataTransfer();
            dataTransfer.setData("text/plain", JSON.stringify({ type: "ActiveEffect", uuid }));
            return new DragEvent("drop", { dataTransfer });
        }

        it("spell sheet renders no effects-tab nav and no effects panel", async () => {
            const item = await createItem("spell");
            const sheet = await renderSheet(new SplittermondSpellSheet({ document: item }));

            void expect(effectsNavEntry(sheet), "spell sheet has no effects-tab nav entry").to.be.null;
            void expect(effectsPanel(sheet), "spell sheet has no effects panel").to.be.null;
        });

        it("spell sheet rejects an ActiveEffect drop without creating an effect", async () => {
            const donor = await createItem("weapon");
            const [donorEffect] = await donor.createEmbeddedDocuments("ActiveEffect", [
                { name: "Donor Effect", type: "modifier", system: { modifiers: [], costModifiers: [] } },
            ]);
            const target = await createItem("spell");
            const sheet = await renderSheet(new SplittermondSpellSheet({ document: target }));

            const before = target.effects.size;
            const event = await buildDropEvent((donorEffect as { uuid: string }).uuid);
            await sheet._onDrop(event);

            expect(target.effects.size, "spell item effects unchanged after blocked drop").to.equal(before);
        });

        it("npcattack sheet renders no effects-tab nav and no effects panel", async () => {
            const item = await createItem("npcattack");
            const sheet = await renderSheet(new SplittermondAttackSheet({ document: item }));

            void expect(effectsNavEntry(sheet), "npcattack sheet has no effects-tab nav entry").to.be.null;
            void expect(effectsPanel(sheet), "npcattack sheet has no effects panel").to.be.null;
        });

        it("npcattack sheet rejects an ActiveEffect drop without creating an effect", async () => {
            const donor = await createItem("weapon");
            const [donorEffect] = await donor.createEmbeddedDocuments("ActiveEffect", [
                { name: "Donor Effect", type: "modifier", system: { modifiers: [], costModifiers: [] } },
            ]);
            const target = await createItem("npcattack");
            const sheet = await renderSheet(new SplittermondAttackSheet({ document: target }));

            const before = target.effects.size;
            const event = await buildDropEvent((donorEffect as { uuid: string }).uuid);
            await sheet._onDrop(event);

            expect(target.effects.size, "npcattack item effects unchanged after blocked drop").to.equal(before);
        });

        it("weapon sheet still renders the effects-tab nav and effects panel (regression)", async () => {
            const item = await createItem("weapon");
            const sheet = await renderSheet(new SplittermondWeaponSheet({ document: item }));

            void expect(effectsNavEntry(sheet), "weapon sheet still has effects-tab nav entry").to.not.be.null;
            void expect(effectsPanel(sheet), "weapon sheet still has effects panel").to.not.be.null;
        });

        it("addModifierEffects attaches an autoGenerated effect to a spell item (autogenerated path survives)", async () => {
            const item = await createItem("spell");
            const addModifier = getAddModifier();
            void expect(addModifier, "real addModifier is initialized in the Quench environment").to.not.be.null;

            const created = await addModifierEffects(addModifier!, item, "acrobatics +2", "innate");
            void expect(created, "addModifierEffects created effects on the spell item").to.exist;
            expect(created!.length, "one autoGenerated effect created").to.equal(1);

            const autoGenerated = item.effects.filter(isGenerated);
            expect(autoGenerated.length, "spell item carries the autoGenerated effect").to.equal(created!.length);
        });

        it("addModifierEffects creates a modifier-type effect when called with type 'modifier'", async () => {
            const item = await createItem("weapon");
            const addModifier = getAddModifier();
            void expect(addModifier, "real addModifier is initialized in the Quench environment").to.not.be.null;

            const created = await addModifierEffects(addModifier!, item, "acrobatics +2", "innate", "modifier");
            void expect(created, "addModifierEffects created effects on the weapon item").to.exist;
            expect(created!.length, "one modifier-type effect created").to.equal(1);

            const createdEffect = created![0];
            expect(createdEffect.type, "created effect type is modifier (not autoGenerated)").to.equal("modifier");
            void expect(isGenerated(createdEffect), "created effect is not isGenerated").to.be.false;

            const stored = item.effects.get(createdEffect.id);
            void expect(stored, "created effect is persisted on the item").to.exist;
            expect(stored!.type, "persisted effect type is modifier").to.equal("modifier");
            void expect(isGenerated(stored!), "persisted effect is not isGenerated").to.be.false;
        });
    });
}
