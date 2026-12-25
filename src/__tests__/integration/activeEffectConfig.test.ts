import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import sinon from "sinon";
import { Modifier, SplittermondActiveEffect } from "module/activeEffect";
import type SplittermondActor from "module/actor/actor";
import { SplittermondActiveEffectConfig } from "module/activeEffect/sheets/SplittermondActiveEffectConfig";
import { evaluate, of, plus, ref, times } from "module/modifiers/expressions/scalar";
import {
    createItemFixture,
    deleteTestCombats,
    useScene,
    withActiveEffect,
    withActor,
    withWorldTimeClock,
} from "./fixtures";
import { closeSheetsAfterTest } from "./cleanup";
import { passesEventually } from "../util";
import { expectStatusMessages } from "./conditionFixtures";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import SplittermondItemEffectsSheet from "module/item/sheets/item-effects-sheet";
import { serialize as serializeScalar } from "module/modifiers/expressions/scalar/serialization";
import { splittermond } from "module/config";
import type { FoundryScene } from "module/api/foundryTypes";
import { foundryApi } from "module/api/foundryApi";

async function enterInSheet(sheet: SplittermondActiveEffectConfig, inputName: string, value: string) {
    await sheet.render(true);
    const input = sheet.element.querySelector(`input[name='${inputName}']`) as HTMLInputElement | null;
    input!.value = value;
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    input!.dispatchEvent(new Event("change", { bubbles: true }));
    const submitButton = sheet.element.querySelector(
        "button[type='submit'], button[data-action='submit']"
    ) as HTMLButtonElement | null;
    if (submitButton) {
        submitButton.dispatchEvent(new PointerEvent("click", { bubbles: true }));
        return;
    }

    const form = sheet.element.querySelector("form") as HTMLFormElement | null;
    form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

export function activeEffectTest(context: QuenchBatchContext) {
    const { describe, it, expect } = context;

    describe("SplittermondActiveEffectConfig", () => {
        it(
            "should update scalar modifier from raw input",
            withActiveEffect(
                {
                    name: "Start",
                    type: "modifier",
                    system: {
                        modifiers: [
                            Modifier.init("skills", of(1), { name: "Test", type: "innate", skill: "acrobatics" }),
                        ],
                        costModifiers: [],
                    },
                },
                async (effect) => {
                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await enterInSheet(sheet, "splittermondRawInput", "skills skill=acrobatics +2");

                    try {
                        await passesEventually(
                            () => {
                                expect(effect.system.modifiers[0].path).to.equal("actor.skills");
                                expect(effect.system.modifiers[0].attributes.type).to.equal("innate");
                                expect(effect.getFlag("splittermond", "rawInput")).to.equal(
                                    "skills skill=acrobatics +2"
                                );
                            },
                            1500,
                            100
                        );
                    } finally {
                        await effect.sheet?.close();
                    }
                }
            )
        ).timeout(5000);

        it(
            "should classify a spellEffect-type effect created directly on an actor as magic",
            withActiveEffect(
                {
                    name: "Direct SpellEffect",
                    type: "spellEffect",
                    system: { modifiers: [], costModifiers: [] },
                },
                async (effect) => {
                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await enterInSheet(sheet, "splittermondRawInput", "skills skill=acrobatics +2");

                    try {
                        await passesEventually(
                            () => {
                                expect(effect.system.modifiers[0].path).to.equal("actor.skills");
                                expect(effect.system.modifiers[0].attributes.type).to.equal("magic");
                            },
                            1500,
                            100
                        );
                    } finally {
                        await effect.sheet?.close();
                    }
                }
            )
        ).timeout(5000);

        it(
            "should classify a spellEnhancedEffect-type effect created directly on an actor as magic",
            withActiveEffect(
                {
                    name: "Direct SpellEnhancedEffect",
                    type: "spellEnhancedEffect",
                    system: { modifiers: [], costModifiers: [] },
                },
                async (effect) => {
                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await enterInSheet(sheet, "splittermondRawInput", "skills skill=acrobatics +2");

                    try {
                        await passesEventually(
                            () => {
                                expect(effect.system.modifiers[0].path).to.equal("actor.skills");
                                expect(effect.system.modifiers[0].attributes.type).to.equal("magic");
                            },
                            1500,
                            100
                        );
                    } finally {
                        await effect.sheet?.close();
                    }
                }
            )
        ).timeout(5000);

        it(
            "should persist and restore a cost modifier through a modifier-type effect",
            withActiveEffect(
                {
                    name: "Kosten",
                    type: "modifier",
                    system: {
                        modifiers: [],
                        costModifiers: [
                            {
                                label: "kosten -1",
                                serializedValue: {
                                    type: "amount",
                                    amount: {
                                        _channeled: 0,
                                        _channeledConsumed: 0,
                                        _exhausted: 1,
                                        _consumed: 0,
                                    },
                                },
                                skill: null,
                                attributes: {},
                            },
                        ],
                    },
                },
                async (effect) => {
                    const costModifiers = SplittermondActiveEffect.getCostModifiers([
                        effect as SplittermondActiveEffect,
                    ]);
                    expect(costModifiers).to.have.length(1);
                    expect(costModifiers[0].label).to.equal("kosten -1");
                }
            )
        );

        it(
            "should not pre-fill the modifier input with the effect name when no rawInput flag is set",
            withActiveEffect(
                {
                    name: "My Effect",
                    type: "modifier",
                    system: { modifiers: [], costModifiers: [] },
                },
                async (effect) => {
                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await sheet.render(true);
                    const input = sheet.element.querySelector(
                        "input[name='splittermondRawInput']"
                    ) as HTMLInputElement | null;
                    expect(input?.value).to.equal("");
                    await sheet.close();
                }
            )
        );

        it(
            "should render the rawInput flag value in the modifier input when the flag is set",
            withActiveEffect(
                {
                    name: "My Effect",
                    type: "modifier",
                    flags: { splittermond: { rawInput: "skills +2" } },
                    system: { modifiers: [], costModifiers: [] },
                },
                async (effect) => {
                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await sheet.render(true);
                    const input = sheet.element.querySelector(
                        "input[name='splittermondRawInput']"
                    ) as HTMLInputElement | null;
                    expect(input?.value).to.equal("skills +2");
                    await sheet.close();
                }
            )
        );
    });

    describe("SplittermondActiveEffectConfig — skill group modifiers", () => {
        it(
            "should persist a grouped skill fragment as one effect with N entries",
            withActiveEffect(
                {
                    name: "Group",
                    type: "modifier",
                    system: { modifiers: [], costModifiers: [] },
                },
                async (effect) => {
                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await enterInSheet(sheet, "splittermondRawInput", "skills.general +2");

                    try {
                        await passesEventually(
                            () => {
                                expect(effect.system.modifiers).to.have.length(splittermond.skillGroups.general.length);
                                expect(effect.getFlag("splittermond", "rawInput")).to.equal("skills.general +2");
                            },
                            1500,
                            100
                        );
                    } finally {
                        await effect.sheet?.close();
                    }
                }
            )
        );

        it(
            "should reject a two-fragment input with the singleModifierOnly warning",
            withActiveEffect(
                {
                    name: "Two",
                    type: "modifier",
                    system: { modifiers: [], costModifiers: [] },
                },
                async (effect) => {
                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await enterInSheet(sheet, "splittermondRawInput", "skills.general +2, VTD +1");

                    try {
                        await new Promise((resolve) => setTimeout(resolve, 300));
                        expect(effect.system.modifiers).to.have.length(0);
                    } finally {
                        await effect.sheet?.close();
                    }
                }
            )
        );
    });

    describe("ActiveEffect DataModel serialization via Foundry persistence", () => {
        describe("SplittermondActiveEffect type updates", () => {
            it(
                "should update modifier kind via update",
                withActor(async (actor) => {
                    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Kind Change",
                            type: "modifier",
                            system: {
                                modifiers: [
                                    {
                                        path: "skills",
                                        serializedValue: serializeScalar(of(1)),
                                        implementation: "additive",
                                        selectable: false,
                                        attributes: { name: "Kind Change", type: "innate" },
                                    },
                                ],
                                costModifiers: [],
                            },
                        },
                    ]);

                    await effect.update({
                        system: {
                            modifiers: [
                                {
                                    path: "skills",
                                    serializedValue: serializeScalar(of(-1)),
                                    implementation: "inverse",
                                    selectable: false,
                                    attributes: { name: "Kind Change", type: "innate" },
                                },
                            ],
                            costModifiers: [],
                        },
                    });

                    const updated = actor.effects.get(effect.id) as SplittermondActiveEffect;
                    expect(updated.type).to.equal("modifier");
                    const modifiers = SplittermondActiveEffect.getModifiers([updated]);
                    expect(modifiers).to.have.length(1);
                    expect(await evaluate(modifiers[0].value)).to.equal(-1);
                    expect(modifiers[0].isBonus).to.be.true;
                })
            );

            it(
                "should update modifier kind via updateSource",
                withActor(async (actor) => {
                    const [created] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Kind Change Source",
                            type: "modifier",
                            system: {
                                modifiers: [
                                    {
                                        path: "skills",
                                        serializedValue: serializeScalar(of(1)),
                                        implementation: "additive",
                                        selectable: false,
                                        attributes: { name: "Kind Change Source", type: "innate" },
                                    },
                                ],
                                costModifiers: [],
                            },
                        },
                    ]);

                    const effect = created as SplittermondActiveEffect;
                    effect.updateSource({
                        system: {
                            modifiers: [
                                {
                                    path: "skills",
                                    serializedValue: serializeScalar(of(-2)),
                                    implementation: "inverse",
                                    selectable: false,
                                    attributes: { name: "Kind Change Source", type: "innate" },
                                },
                            ],
                            costModifiers: [],
                        },
                    });

                    expect(effect.type).to.equal("modifier");
                    const modifiers = SplittermondActiveEffect.getModifiers([effect]);
                    expect(modifiers).to.have.length(1);
                    expect(await evaluate(modifiers[0].value)).to.equal(-2);
                })
            );
        });

        describe("ModifierDataModel", () => {
            it(
                "should persist and restore a simple expression through an ActiveEffect",
                withActor(async (actor) => {
                    const initData = {
                        modifiers: [Modifier.init("test.path", of(5), { name: "Test", type: "innate" })],
                        costModifiers: [],
                    };
                    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Test Effect", type: "modifier", system: initData },
                    ]);

                    const restored = actor.effects.get(effect.id) as SplittermondActiveEffect;
                    expect(restored).to.exist;
                    const restoredModifier = SplittermondActiveEffect.getModifiers([restored])[0];
                    expect(await evaluate(restoredModifier.value)).to.equal(5);
                    expect(restoredModifier.groupId).to.equal("test.path");
                    expect(restoredModifier.attributes.name).to.equal("Test");
                })
            );

            it(
                "should persist and restore a complex expression",
                withActor(async (actor) => {
                    const expr = plus(of(3), times(of(2), of(4)));
                    const initData = {
                        modifiers: [Modifier.init("complex.path", expr, { name: "Complex", type: "magic" })],
                        costModifiers: [],
                    };
                    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Complex Effect", type: "modifier", system: initData },
                    ]);

                    const restored = actor.effects.get(effect.id) as SplittermondActiveEffect;
                    const restoredModifier = SplittermondActiveEffect.getModifiers([restored])[0];
                    expect(await evaluate(restoredModifier.value)).to.equal(11);
                })
            );

            it(
                "should survive actor re-preparation",
                withActor(async (actor) => {
                    const initData = {
                        modifiers: [Modifier.init("prep.path", of(7), { name: "Prep", type: "innate" })],
                        costModifiers: [],
                    };
                    await actor.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Prep Effect", type: "modifier", system: initData },
                    ]);

                    actor.prepareData();

                    const effect = actor.effects.contents[0] as SplittermondActiveEffect;
                    const effectModifier = SplittermondActiveEffect.getModifiers([effect])[0];
                    expect(await evaluate(effectModifier.value)).to.equal(7);
                })
            );

            it(
                "should persist and restore a reference expression through an ActiveEffect",
                withActor(async (actor) => {
                    actor.updateSource({ system: { attributes: { intuition: { initial: 3 } } } });

                    const expr = ref("attributes.intuition.value", () => null, "attributes.intuition.value");
                    const initData = {
                        modifiers: [Modifier.init("empathy", expr, { name: "RefTest", type: "innate" })],
                        costModifiers: [],
                    };
                    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Ref Effect", type: "modifier", system: initData },
                    ]);

                    const restored = actor.effects.get(effect.id) as SplittermondActiveEffect;
                    const restoredModifier = SplittermondActiveEffect.getModifiers([restored])[0];
                    expect(await evaluate(restoredModifier.value)).to.equal(3);
                })
            );

            it(
                "should apply a reference modifier from an ActiveEffect to a skill",
                withActor(async (actor) => {
                    actor.updateSource({
                        system: {
                            attributes: {
                                constitution: { initial: 2 },
                                intuition: { initial: 2 },
                                mind: { initial: 3 },
                            },
                        },
                    });

                    const expr = ref("attributes.intuition.value", () => null, "attributes.intuition.value");
                    const initData = {
                        modifiers: [Modifier.init("empathy", expr, { name: "EmpathyBoost", type: "innate" })],
                        costModifiers: [],
                    };
                    await actor.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Empathy Boost", type: "modifier", system: initData },
                    ]);

                    actor.prepareBaseData();
                    await actor.prepareEmbeddedDocuments();
                    actor.prepareDerivedData();

                    expect(await actor.skills.empathy.value.calculate()).to.equal(7);
                })
            );
        });

        describe("InverseModifierDataModel", () => {
            it(
                "should persist and restore through an ActiveEffect",
                withActor(async (actor) => {
                    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Inverse Effect",
                            type: "modifier",
                            system: {
                                modifiers: [
                                    {
                                        path: "inv.path",
                                        serializedValue: serializeScalar(of(-3)),
                                        implementation: "inverse",
                                        selectable: false,
                                        attributes: { name: "Inverse", type: "innate" },
                                    },
                                ],
                                costModifiers: [],
                            },
                        },
                    ]);

                    const restored = actor.effects.get(effect.id) as SplittermondActiveEffect;
                    const modifiers = SplittermondActiveEffect.getModifiers([restored]);
                    expect(modifiers).to.have.length(1);
                    expect(await evaluate(modifiers[0].value)).to.equal(-3);
                    expect(modifiers[0].isBonus).to.be.true;
                })
            );
        });

        describe("MultiplicativeModifierDataModel", () => {
            it(
                "should persist and restore through an ActiveEffect",
                withActor(async (actor) => {
                    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Mult Effect",
                            type: "modifier",
                            system: {
                                modifiers: [
                                    {
                                        path: "mult.path",
                                        serializedValue: serializeScalar(of(3)),
                                        implementation: "multiplicative",
                                        selectable: false,
                                        attributes: { name: "Mult", type: "innate" },
                                    },
                                ],
                                costModifiers: [],
                            },
                        },
                    ]);

                    const restored = actor.effects.get(effect.id) as SplittermondActiveEffect;
                    const modifiers = SplittermondActiveEffect.getModifiers([restored]);
                    expect(modifiers).to.have.length(1);
                    expect(await evaluate(modifiers[0].value)).to.equal(3);
                    expect(modifiers[0].isBonus).to.be.true;
                })
            );
        });

        describe("Real-time duration expiry via worldTime advance", () => {
            for (const [units, value, advance] of [
                ["seconds", 60, 120],
                ["hours", 2, 3 * 3600 + 10],
            ] as const) {
                it(
                    `should mark a timed ${units}-duration effect expired when worldTime advances past it`,
                    withWorldTimeClock(
                        withActiveEffect(
                            {
                                name: `Timed ${units}`,
                                type: "modifier",
                                flags: { splittermond: { durationMode: "timed" } },
                                duration: { value, units },
                                system: { modifiers: [], costModifiers: [] },
                            },
                            async (effect) => {
                                const restored = effect as SplittermondActiveEffect;
                                expect(restored.start?.time, "start.time must be set").to.be.a("number");
                                expect(restored.duration.expired, "freshly created").to.be.false;
                                await foundryApi.time.advance(advance);
                                await expectStatusMessages(restored.actor!, 1);
                                expect(restored.duration.expired, "after advance").to.be.true;
                            }
                        )
                    )
                );
            }
        });

        describe("SplittermondActiveEffect suppression", () => {
            it(
                "should suppress transferred weapon effects when unequipped",
                withActor(async (actor) => {
                    const [weapon] = await actor.createEmbeddedDocuments("Item", [
                        {
                            type: "weapon",
                            name: "Training Sword",
                            system: {
                                equipped: false,
                            },
                        },
                    ]);
                    await weapon.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "skills.acrobatics +2",
                            type: "modifier",
                            transfer: true,
                            disabled: false,
                            system: {
                                modifiers: [
                                    Modifier.init("actor.skills", of(2), {
                                        name: "Training Sword",
                                        type: "innate",
                                        skill: "acrobatics",
                                    }),
                                ],
                                costModifiers: [],
                            },
                        },
                    ]);

                    actor.prepareData();
                    const whileUnequipped = SplittermondActiveEffect.getModifiers(actor.allApplicableEffects());
                    expect(whileUnequipped).to.have.length(0);

                    await weapon.update({ system: { equipped: true } });
                    actor.prepareData();
                    const whileEquipped = SplittermondActiveEffect.getModifiers(actor.allApplicableEffects());
                    expect(whileEquipped).to.have.length(1);
                    expect(await evaluate(whileEquipped[0].value)).to.equal(2);
                })
            );

            it(
                "should suppress transferred spell effects when inactive",
                withActor(async (actor) => {
                    const [spellEffectItem] = await actor.createEmbeddedDocuments("Item", [
                        {
                            type: "spelleffect",
                            name: "Arcane Focus",
                            system: {
                                active: false,
                            },
                        },
                    ]);
                    await spellEffectItem.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "skills.mysticism +1",
                            type: "modifier",
                            transfer: true,
                            disabled: false,
                            system: {
                                modifiers: [
                                    Modifier.init("skills.mysticism", of(1), { name: "Arcane Focus", type: "magic" }),
                                ],
                                costModifiers: [],
                            },
                        },
                    ]);

                    actor.prepareData();
                    const whileInactive = SplittermondActiveEffect.getModifiers(actor.allApplicableEffects());
                    expect(whileInactive).to.have.length(0);

                    await spellEffectItem.update({ system: { active: true } });
                    actor.prepareData();
                    const whileActive = SplittermondActiveEffect.getModifiers(actor.allApplicableEffects());
                    expect(whileActive).to.have.length(1);
                    expect(await evaluate(whileActive[0].value)).to.equal(1);
                })
            );
        });
    });

    describe("Active effect drag/drop", () => {
        it(
            "should drag an active effect between two actors",
            withActor(
                withActor(async (source, target) => {
                    const [effect] = await source.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Drag Test Effect" },
                    ]);
                    const sourceSheet = new SplittermondCharacterSheet({ document: source });
                    const targetSheet = new SplittermondCharacterSheet({ document: target });
                    await using _sheets = closeSheetsAfterTest(sourceSheet, targetSheet);
                    await sourceSheet.render({ force: true });
                    await targetSheet.render({ force: true });

                    const dataTransfer = new DataTransfer();
                    const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                    const dragStop = new DragEvent("drop", { dataTransfer });
                    sourceSheet.element.querySelector(`[data-effect-id='${effect.id}']`)?.dispatchEvent(dragStart);
                    targetSheet.element.dispatchEvent(dragStop);

                    await passesEventually(() => {
                        expect(target.effects.map((e: { name: string }) => e.name)).to.include("Drag Test Effect");
                    });
                })
            )
        ).timeout(5000);

        it("should drag an active effect between two items", async () => {
            await using sourceFixture = await createItemFixture({ type: "weapon", name: "Drag Source Item" });
            const sourceItem = sourceFixture.item;
            await using targetFixture = await createItemFixture({ type: "weapon", name: "Drag Target Item" });
            const targetItem = targetFixture.item;
            const [effect] = await sourceItem.createEmbeddedDocuments("ActiveEffect", [{ name: "Drag Test Effect" }]);
            const sourceSheet = new SplittermondItemEffectsSheet({ document: sourceItem });
            const targetSheet = new SplittermondItemEffectsSheet({ document: targetItem });
            await using _sheets = closeSheetsAfterTest(sourceSheet, targetSheet);
            await sourceSheet.render({ force: true });
            await targetSheet.render({ force: true });

            const dataTransfer = new DataTransfer();
            const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
            const dragStop = new DragEvent("drop", { dataTransfer });
            sourceSheet.element.querySelector(`[data-effect-id='${effect.id}']`)?.dispatchEvent(dragStart);
            targetSheet.element.dispatchEvent(dragStop);

            await passesEventually(() => {
                expect(targetItem.effects.map((e: { name: string }) => e.name)).to.include("Drag Test Effect");
            });
        });

        it(
            "should set a valid ActiveEffect drag payload for an effect transferred from an embedded item",
            withActor(async (actor) => {
                const [weapon] = await actor.createEmbeddedDocuments("Item", [
                    { type: "weapon", name: "Transferred Effect Source", system: { equipped: true } },
                ]);
                const [effect] = await weapon.createEmbeddedDocuments("ActiveEffect", [
                    { name: "Transferred Drag Effect", type: "modifier", transfer: true },
                ]);

                actor.prepareData();
                const applicableEffects = Array.from(actor.allApplicableEffects());
                const transferredEffect = applicableEffects.find((e) => e.id === effect.id);
                expect(transferredEffect, "precondition: transferred effect appears in actor.allApplicableEffects()").to
                    .exist;
                expect(transferredEffect!.parent, "precondition: effect parent is the embedded item").to.equal(weapon);

                const sheet = await new SplittermondCharacterSheet({ document: actor }).render({ force: true });

                // A permanent transferred item effect is hidden in the default view; switch to the all view.
                const toggleButton = sheet.element.querySelector<HTMLButtonElement>(
                    'button[data-action="toggle-show-all-effects"]'
                );
                expect(toggleButton, "precondition: sheet renders the show-all toggle").to.exist;
                const toggleAction = sheet.options.actions["toggle-show-all-effects"];
                if (typeof toggleAction !== "function") {
                    expect.fail("precondition: toggle-show-all-effects action should be registered");
                    throw new Error("toggle-show-all-effects action should be registered"); //Satisfy compiler
                }
                await toggleAction(new PointerEvent("click"), toggleButton!);

                const effectLi = sheet.element.querySelector(`[data-effect-uuid='${effect.uuid}']`);
                expect(effectLi, "precondition: sheet renders an <li> with the transferred effect's uuid").to.exist;

                const dataTransfer = new DataTransfer();
                const setDataSpy = sinon.spy(dataTransfer, "setData");
                const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                effectLi!.dispatchEvent(dragStart);

                expect(setDataSpy.calledOnce, "setData called once during dragstart").to.be.true;
                const payload = JSON.parse(setDataSpy.firstCall.args[1]) as { type: string; uuid: string };
                expect(payload.type, "payload type is ActiveEffect").to.equal("ActiveEffect");
                expect(payload.uuid, "payload uuid is the embedded-effect uuid").to.equal(effect.uuid);

                await sheet.close();
            })
        );

        it(
            "should set a valid ActiveEffect drag payload for a directly-owned actor effect",
            withActor(async (actor) => {
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Direct Drag Effect" }]);

                expect(effect.parent, "precondition: effect parent is the actor").to.equal(actor);

                const sheet = await new SplittermondCharacterSheet({ document: actor }).render({ force: true });

                const effectLi = sheet.element.querySelector(`[data-effect-uuid='${effect.uuid}']`);
                expect(effectLi, "precondition: sheet renders an <li> with the effect's uuid").to.exist;

                const dataTransfer = new DataTransfer();
                const setDataSpy = sinon.spy(dataTransfer, "setData");
                const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                effectLi!.dispatchEvent(dragStart);

                expect(setDataSpy.calledOnce, "setData called once during dragstart").to.be.true;
                const payload = JSON.parse(setDataSpy.firstCall.args[1]) as { type: string; uuid: string };
                expect(payload.type, "payload type is ActiveEffect").to.equal("ActiveEffect");
                expect(payload.uuid, "payload uuid is the effect uuid").to.equal(effect.uuid);

                await sheet.close();
            })
        );
    });

    describe("autoGenerated → modifier flip on drop", () => {
        it(
            "flips an autoGenerated effect to modifier when dragged between two actors",
            withActor(
                withActor(async (source, target) => {
                    const [effect] = await source.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Auto",
                            type: "autoGenerated",
                            system: { modifiers: [], costModifiers: [] },
                        },
                    ]);
                    const sourceSheet = new SplittermondCharacterSheet({ document: source });
                    const targetSheet = new SplittermondCharacterSheet({ document: target });
                    await using _sheets = closeSheetsAfterTest(sourceSheet, targetSheet);
                    await sourceSheet.render({ force: true });
                    await targetSheet.render({ force: true });

                    const dataTransfer = new DataTransfer();
                    const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                    const dragStop = new DragEvent("drop", { dataTransfer });
                    sourceSheet.element.querySelector(`[data-effect-id='${effect.id}']`)?.dispatchEvent(dragStart);
                    targetSheet.element.dispatchEvent(dragStop);

                    await passesEventually(() => {
                        const dropped = target.effects.find((e: { name: string }) => e.name === "Auto");
                        expect(dropped, "dropped effect exists on target").to.exist;
                        expect(dropped!.type, "dropped autoGenerated effect flips to modifier").to.equal("modifier");
                        expect(dropped!.origin, "dropped effect origin is the target actor uuid").to.equal(target.uuid);
                    });
                })
            )
        ).timeout(5000);

        it("flips an autoGenerated effect to modifier when dragged between two items", async () => {
            await using sourceFixture = await createItemFixture({ type: "weapon", name: "Auto Source Item" });
            const sourceItem = sourceFixture.item;
            await using targetFixture = await createItemFixture({ type: "weapon", name: "Auto Target Item" });
            const targetItem = targetFixture.item;
            const [effect] = await sourceItem.createEmbeddedDocuments("ActiveEffect", [
                {
                    name: "Auto",
                    type: "autoGenerated",
                    system: { modifiers: [], costModifiers: [] },
                },
            ]);
            const sourceSheet = new SplittermondItemEffectsSheet({ document: sourceItem });
            const targetSheet = new SplittermondItemEffectsSheet({ document: targetItem });
            await using _sheets = closeSheetsAfterTest(sourceSheet, targetSheet);
            await sourceSheet.render({ force: true });
            await targetSheet.render({ force: true });

            const dataTransfer = new DataTransfer();
            const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
            const dragStop = new DragEvent("drop", { dataTransfer });
            sourceSheet.element.querySelector(`[data-effect-id='${effect.id}']`)?.dispatchEvent(dragStart);
            targetSheet.element.dispatchEvent(dragStop);

            await passesEventually(() => {
                const dropped = targetItem.effects.find((e: { name: string }) => e.name === "Auto");
                expect(dropped, "dropped effect exists on target item").to.exist;
                expect(dropped!.type, "dropped autoGenerated effect flips to modifier").to.equal("modifier");
            });
        });

        it(
            "leaves a non-autoGenerated effect's type unchanged when dragged between two actors",
            withActor(
                withActor(async (source, target) => {
                    const [effect] = await source.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Manual",
                            type: "modifier",
                            system: { modifiers: [], costModifiers: [] },
                        },
                    ]);
                    const sourceSheet = new SplittermondCharacterSheet({ document: source });
                    const targetSheet = new SplittermondCharacterSheet({ document: target });
                    await using _sheets = closeSheetsAfterTest(sourceSheet, targetSheet);
                    await sourceSheet.render({ force: true });
                    await targetSheet.render({ force: true });

                    const dataTransfer = new DataTransfer();
                    const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                    const dragStop = new DragEvent("drop", { dataTransfer });
                    sourceSheet.element.querySelector(`[data-effect-id='${effect.id}']`)?.dispatchEvent(dragStart);
                    targetSheet.element.dispatchEvent(dragStop);

                    await passesEventually(() => {
                        const dropped = target.effects.find((e: { name: string }) => e.name === "Manual");
                        expect(dropped, "dropped effect exists on target").to.exist;
                        expect(dropped!.type, "non-autoGenerated effect type is unchanged").to.equal("modifier");
                    });
                })
            )
        ).timeout(5000);

        it(
            "rejects a self-drop of an autoGenerated effect without creating a duplicate",
            withActor(async (actor) => {
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Self Auto",
                        type: "autoGenerated",
                        system: { modifiers: [], costModifiers: [] },
                    },
                ]);
                const before = actor.effects.size;
                const sheet = await new SplittermondCharacterSheet({ document: actor }).render({ force: true });

                const dataTransfer = new DataTransfer();
                const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                const dragStop = new DragEvent("drop", { dataTransfer });
                sheet.element.querySelector(`[data-effect-id='${effect.id}']`)?.dispatchEvent(dragStart);
                sheet.element.dispatchEvent(dragStop);

                await passesEventually(() => {
                    expect(actor.effects.size, "no duplicate effect created on self-drop").to.equal(before);
                });

                await sheet.close();
            })
        );
    });

    describe("modifierType recalculation on drop", () => {
        it(
            "should recalculate scalar modifier type when an effect is created on a weapon item",
            withActor(async (actor) => {
                const [weapon] = await actor.createEmbeddedDocuments("Item", [
                    { type: "weapon", name: "Sword", system: { equipped: true } },
                ]);
                const [effect] = await weapon.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Dropped Effect",
                        type: "modifier",
                        system: {
                            modifiers: [Modifier.init("skills", of(1), { name: "Dropped", type: "innate" })],
                            costModifiers: [],
                        },
                    },
                ]);

                const restored = weapon.effects.get(effect.id);
                expect(restored!.system.modifiers[0].attributes.type).to.equal("equipment");
            })
        );

        it(
            "should recalculate scalar modifier type when an effect is created on a spelleffect item",
            withActor(async (actor) => {
                const [spelleffect] = await actor.createEmbeddedDocuments("Item", [
                    { type: "spelleffect", name: "Glow", system: { active: true } },
                ]);
                const [effect] = await spelleffect.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Dropped Effect",
                        type: "modifier",
                        system: {
                            modifiers: [Modifier.init("skills", of(1), { name: "Dropped", type: "equipment" })],
                            costModifiers: [],
                        },
                    },
                ]);

                const restored = spelleffect.effects.get(effect.id);
                expect(restored!.system.modifiers[0].attributes.type).to.equal("magic");
            })
        );

        it(
            "should recalculate scalar modifier type when an effect is created directly on an actor as a spellEffect",
            withActor(async (actor) => {
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Direct SpellEffect",
                        type: "spellEffect",
                        system: {
                            modifiers: [Modifier.init("skills", of(1), { name: "Direct", type: "equipment" })],
                            costModifiers: [],
                        },
                    },
                ]);
                await effect.sheet?.close();

                const restored = actor.effects.get(effect.id);
                expect(restored!.system.modifiers[0].attributes.type).to.equal("magic");
            })
        );

        it(
            "should recalculate scalar modifier type when an effect is created directly on an actor as a base modifier effect",
            withActor(async (actor) => {
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Direct Modifier",
                        type: "modifier",
                        system: {
                            modifiers: [Modifier.init("skills", of(1), { name: "Direct", type: "equipment" })],
                            costModifiers: [],
                        },
                    },
                ]);
                await effect.sheet?.close();

                const restored = actor.effects.get(effect.id);
                expect(restored!.system.modifiers[0].attributes.type).to.equal("innate");
            })
        );

        it(
            "should not modify cost modifier attributes when an effect is created on a weapon item",
            withActor(async (actor) => {
                const [weapon] = await actor.createEmbeddedDocuments("Item", [
                    { type: "weapon", name: "Sword", system: { equipped: true } },
                ]);
                const [effect] = await weapon.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Cost Effect",
                        type: "modifier",
                        system: {
                            modifiers: [],
                            costModifiers: [
                                {
                                    label: "focus.reduction",
                                    serializedValue: { type: "amount", amount: { _exhausted: 1 } },
                                    skill: null,
                                    attributes: { type: "defensive" },
                                },
                            ],
                        },
                    },
                ]);

                const restored = weapon.effects.get(effect.id);
                expect(restored!.system.costModifiers[0].attributes.type).to.equal("defensive");
            })
        );

        it(
            "should recalculate modifier type when an effect is dragged from an actor onto a weapon item",
            withActor(async (sourceActor) => {
                const [weapon] = await sourceActor.createEmbeddedDocuments("Item", [
                    { type: "weapon", name: "Target Weapon", system: { equipped: true } },
                ]);
                const sourceEffectData = {
                    name: "Dragged",
                    type: "modifier",
                    system: {
                        modifiers: [Modifier.init("skills", of(1), { name: "Dragged", type: "innate" })],
                        costModifiers: [],
                    },
                };
                const [sourceEffect] = await sourceActor.createEmbeddedDocuments("ActiveEffect", [sourceEffectData]);

                await weapon.createEmbeddedDocuments("ActiveEffect", [sourceEffect.toObject()]);

                const targetEffect = weapon.effects.contents[0];
                expect(targetEffect.system.modifiers[0].attributes.type).to.equal("equipment");
            })
        );
    });

    describe("Combat-aware default duration units", () => {
        let combatScene: FoundryScene;
        let combatIds: string[] = [];
        useScene({ before, after }, (created) => {
            combatScene = created;
        });

        afterEach(async () => {
            await deleteTestCombats(combatIds);
            combatIds = [];
            await combatScene.deleteEmbeddedDocuments(
                "Token",
                combatScene.tokens.map((t: TokenDocument) => t.id)
            );
        });

        async function addActorToCombat(actor: SplittermondActor, actorLink: boolean) {
            const combat = await Combat.create({ scene: combatScene.id });
            combatIds.push(combat.id);
            await combat.update({ active: true });
            await combat.startCombat();
            const tokenDocument = (
                await combatScene.createEmbeddedDocuments("Token", [
                    {
                        type: "base",
                        actorId: actor.id,
                        actorLink,
                        x: combatScene._viewPosition.x,
                        y: combatScene._viewPosition.y,
                    },
                ])
            )[0] as TokenDocument;
            await combat.createEmbeddedDocuments("Combatant", [
                {
                    type: "base",
                    actorId: actor.id,
                    sceneId: combatScene.id,
                    tokenId: tokenDocument.id,
                    defeated: false,
                    group: null,
                },
            ]);
            return tokenDocument.actor;
        }

        async function editSeconds(actor: Actor) {
            const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                {
                    name: "Brief protection",
                    type: "modifier",
                    flags: { splittermond: { durationMode: "timed" } },
                    duration: { value: 1.5, units: "seconds" },
                    system: { modifiers: [], costModifiers: [] },
                },
            ]);
            const sheet = effect.sheet as SplittermondActiveEffectConfig;
            try {
                await sheet.render(true);
                const units = sheet.element.querySelector<HTMLSelectElement>('[name="duration.units"]')!;
                const input = sheet.element.querySelector<HTMLInputElement>('[name="duration.value"]')!;
                expect(units.value).to.equal("seconds");
                expect(input.value).to.equal("1.5");
                expect(input.min).to.equal("0.5");
                expect(input.step).to.equal("0.5");
                expect(input.checkValidity()).to.be.true;

                input.value = "0.5";
                expect(input.checkValidity()).to.be.true;
                input.dispatchEvent(new Event("change", { bubbles: true }));

                await passesEventually(() => {
                    const saved = actor.effects.get(effect.id) as SplittermondActiveEffect;
                    expect(saved.duration.units).to.equal("seconds");
                    expect(saved.duration.seconds).to.equal(0.5);
                }, 2000);
            } finally {
                await sheet.close();
            }
        }

        it("preserves fractional seconds when editing a timed effect outside combat", withActor(editSeconds));
        it(
            "preserves fractional seconds when editing a timed effect in combat",
            withActor(async (actor) => editSeconds(await addActorToCombat(actor, true)))
        );

        for (const [duration, seconds] of [
            [{ value: 1.5, units: "seconds" }, 1.5],
            [{ value: 1, units: "rounds", expiry: "roundEnd" }, 0.5],
            [{ value: 3, units: "rounds", expiry: "roundEnd" }, 1.5],
            [{ value: 60, units: "rounds", expiry: "roundEnd" }, 30],
        ] as const) {
            it(
                `keeps a value of ${duration.value} in ${duration.units} when renaming a world item effect and transferring the item`,
                withActor(async (actor) => {
                    await using source = await createItemFixture({ type: "strength", name: "Protection" });
                    const [effect] = await source.item.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Guard",
                            type: "modifier",
                            transfer: true,
                            flags: { splittermond: { durationMode: "timed" } },
                            duration: { ...duration },
                        },
                    ]);

                    const sheet = effect.sheet as SplittermondActiveEffectConfig;
                    await using _close = closeSheetsAfterTest(sheet);
                    await enterInSheet(sheet, "name", "Brief guard");
                    await passesEventually(() => expect(effect.name).to.equal("Brief guard"));
                    await actor.createEmbeddedDocuments("Item", [source.item.toObject()]);

                    const [applied] = actor.allApplicableEffects();
                    expect(applied.name).to.equal("Brief guard");
                    expect(effect.duration).to.include(duration);
                    expect(effect.duration.secondsRemaining).to.equal(seconds);
                    expect(applied.duration).to.include(duration);
                    expect(applied.duration.seconds).to.equal(seconds);
                    expect(effect.duration.label).to.equal(applied.duration.label);
                })
            );
        }

        it(
            "defaults timed units to hours when the actor is not in combat",
            withActor(async (actor) => {
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "NonCombat Timed",
                        type: "modifier",
                        flags: { splittermond: { durationMode: "timed" } },
                        system: { modifiers: [], costModifiers: [] },
                    },
                ]);
                const sheet = effect.sheet as SplittermondActiveEffectConfig;
                await sheet.render(true);
                try {
                    const unitsSelect = sheet.element.querySelector(
                        "select[name='duration.units']"
                    ) as HTMLSelectElement | null;
                    expect(unitsSelect, "duration units dropdown rendered").to.exist;
                    expect(unitsSelect!.value, "non-combat actor defaults to hours").to.equal("hours");
                } finally {
                    await sheet.close();
                }
            })
        );

        it(
            "defaults timed units to rounds for a linked actor in combat",
            withActor(async (base) => {
                const actor = await addActorToCombat(base, true);
                expect(actor).to.equal(base);
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Combat Timed",
                        type: "modifier",
                        flags: { splittermond: { durationMode: "timed" } },
                        system: { modifiers: [], costModifiers: [] },
                    },
                ]);
                const sheet = effect.sheet as SplittermondActiveEffectConfig;
                await sheet.render(true);
                try {
                    const unitsSelect = sheet.element.querySelector(
                        "select[name='duration.units']"
                    ) as HTMLSelectElement | null;
                    expect(unitsSelect, "duration units dropdown rendered").to.exist;
                    expect(unitsSelect!.value, "combat actor defaults to rounds").to.equal("rounds");
                    const expiryInput = sheet.element.querySelector(
                        "input[name='duration.expiry']"
                    ) as HTMLInputElement | null;
                    expect(expiryInput?.value, "rounds expiry is roundEnd").to.equal("roundEnd");
                } finally {
                    await sheet.close();
                }
            })
        );

        it(
            "persists the rounds default on an unlinked combat token after submitting the duration form",
            withActor(async (base) => {
                const actor = await addActorToCombat(base, false);
                expect(actor).not.to.equal(base);
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Combat Submit",
                        type: "modifier",
                        flags: { splittermond: { durationMode: "timed" } },
                        system: { modifiers: [], costModifiers: [] },
                    },
                ]);
                const sheet = effect.sheet as SplittermondActiveEffectConfig;
                await enterInSheet(sheet, "duration.value", "2");
                try {
                    await passesEventually(
                        () => {
                            const restored = actor.effects.get(effect.id) as SplittermondActiveEffect;
                            expect(restored.duration.units, "persisted units").to.equal("rounds");
                            expect(restored.duration.expiry, "persisted expiry").to.equal("roundEnd");
                            expect(base.effects.has(effect.id)).to.equal(false);
                        },
                        2000,
                        100
                    );
                } finally {
                    await sheet.close();
                }
            })
        ).timeout(5000);
    });
}
