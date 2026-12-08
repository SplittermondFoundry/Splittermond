import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { actorCreator } from "module/data/EntityCreator";
import { foundryApi } from "module/api/foundryApi";
import { CharacterDataModel } from "module/actor/dataModel/CharacterDataModel";
import SplittermondActor from "module/actor/actor";
import { splittermond } from "module/config";
import { NpcDataModel } from "module/actor/dataModel/NpcDataModel";
import {
    abs,
    asString,
    dividedBy,
    evaluate,
    isGreaterZero,
    isLessThanZero,
    mapRoll,
    minus,
    of,
    plus,
    ref,
    roll,
    times,
    toRollFormula,
} from "module/modifiers/expressions/scalar";
import { DamageModel } from "module/item/dataModel/propertyModels/DamageModel";
import type SplittermondSpellItem from "module/item/spell";
import { deleteTestMessages, withActor } from "../fixtures";
import Attack from "module/actor/attack";
import { passesEventually } from "../../util";
import type { FoundryChatMessage } from "module/api/ChatMessage";
import type { SplittermondSkill } from "module/config/skillGroups";
import { Modifier } from "module/activeEffect";
import sinon from "sinon";
import { isGenerated } from "module/activeEffect/effectBuilder";
import { parseCostString } from "module/util/costs/costParser";
import CheckDialog from "module/apps/dialog/check-dialog";

const ROLL_TYPE_LABEL: Record<string, string> = {
    standard: "Standardwurf",
    risk: "Risikowurf",
    safety: "Sicherheitswurf",
    standardGrandmaster: "Standardwurf (Großmeister)",
    riskGrandmaster: "Risikowurf (Großmeister)",
    safetyGrandmaster: "Sicherheitswurf (Großmeister)",
};

export function modifierTest(context: QuenchBatchContext) {
    const { describe, it, expect, beforeEach, afterEach } = context;
    let actors: SplittermondActor[] = [];
    beforeEach(() => (actors = []));

    afterEach(async () => await Actor.deleteDocuments(actors.map((a) => a.id)));

    async function waitForItemEffects(items: readonly FoundryDocument[], timeout = 1500) {
        for (const item of items) {
            await passesEventually(
                () => {
                    expect(
                        item.effects.filter((e: { type: string }) => isGenerated(e)).length,
                        "Effect was not verifiably created"
                    ).to.be.greaterThan(0);
                },
                timeout,
                50
            );
        }
    }

    async function createActor(name: string) {
        const actor = await actorCreator.createCharacter({ type: "character", name, system: {} });
        actors.push(actor);
        return actor;
    }

    async function createNpc(name: string) {
        const actor = await actorCreator.createNpc({ type: "npc", name, system: {} });
        actors.push(actor);
        return actor;
    }

    describe("Modifiers are taken up by actor", () => {
        it("should account for a stealth modifier", async () => {
            const subject = await createActor("StealthyGnome");
            await subject.update({ system: { species: { size: 3 } } });
            await subject.update({
                system: {
                    attributes: {
                        intuition: { initial: 2, advances: 0 },
                        agility: { initial: 3, advances: 0 },
                    },
                },
            });

            await subject.prepareData();

            expect(await subject.skills.stealth.value.calculate()).to.equal(7);
        });

        it("should set number of healthlevels", async () => {
            const subject = await createActor("Weakling");
            await subject.update({ system: { species: { size: 5 } } });
            await subject.update({
                system: {
                    attributes: {
                        constitution: { initial: 2, advances: 0 },
                        agility: { initial: 3, advances: 0 },
                    },
                },
            });
            const items = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "strength",
                    name: "Tough as Fingernails",
                    system: { modifier: "actor.woundmalus.nbrLevels 3" },
                },
            ]);

            await waitForItemEffects(items);

            await subject.prepareData();

            expect(subject.system.health.total.value).to.equal(21);
        });

        [
            ["size", 6],
            ["speed", 8],
            ["initiative", 9],
            ["healthpoints", 8],
            ["focuspoints", 9],
            ["defense", 17],
            ["mindresist", 17],
            ["bodyresist", 17],
        ].forEach(([derivedValue, expected]) => {
            it(`should modify derived value '${derivedValue}' by 1`, async () => {
                const subject = await createActor(`CharacterWith${derivedValue}`);
                splittermond.attributes.forEach((attribute) => {
                    (subject.system as CharacterDataModel).attributes[attribute].updateSource({
                        initial: 2,
                        advances: 0,
                        species: 0,
                    });
                });

                const derivedValueKey = foundryApi.localize(`splittermond.derivedAttribute.${derivedValue}.short`);
                const items = await subject.createEmbeddedDocuments("Item", [
                    {
                        type: "strength",
                        name: "DerivedValueEnhancer",
                        system: { modifier: `${derivedValueKey} +1` },
                    },
                ]);

                await waitForItemEffects(items);

                await subject.prepareData();

                expect(await subject.derivedValues[derivedValue].value.calculate()).to.equal(expected);
            });
        });

        [
            ["actor.healthpoints", "healthpoints", 8],
            ["actor.focuspoints", "focuspoints", 9],
        ].forEach(([modifierPath, derivedValue, expected]) => {
            it(`should modify derived value '${derivedValue}' via '${modifierPath}'`, async () => {
                const subject = await createActor(`Prefixed${derivedValue}`);
                splittermond.attributes.forEach((attribute) => {
                    (subject.system as CharacterDataModel).attributes[attribute].updateSource({
                        initial: 2,
                        advances: 0,
                        species: 0,
                    });
                });

                const items = await subject.createEmbeddedDocuments("Item", [
                    {
                        type: "strength",
                        name: "PrefixedDerivedValueEnhancer",
                        system: { modifier: `${modifierPath} +1` },
                    },
                ]);

                await waitForItemEffects(items);

                await subject.prepareData();

                expect(await subject.derivedValues[derivedValue].value.calculate()).to.equal(expected);
            });
        });

        it("should account for modifications from shields", async () => {
            const subject = await createActor("ShieldedCharacter");
            (subject.system as CharacterDataModel).attributes.agility.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).attributes.strength.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).updateSource({
                skills: {
                    ...subject.system.skills,
                    acrobatics: { points: 2, value: 6 },
                },
            });
            const shieldItem = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "shield",
                    name: "Fat Shield",
                    system: {
                        skill: "blades",
                        tickMalus: 1,
                        defenseBonus: 1,
                        handicap: 1,
                        equipped: true,
                    },
                },
            ]);

            await waitForItemEffects(shieldItem);

            await subject.prepareData();

            expect(await subject.skills.acrobatics.value.calculate()).to.equal(5);
            expect(await subject.derivedValues.defense.value.calculate()).to.equal(17);
            expect(await subject.attacks.find((a) => a.name === "waffenlos")?.weaponSpeed.calculate()).to.equal(6);
        });

        it("should account for modifications from armor", async () => {
            const subject = await createActor("ArmoredCharacter");
            (subject.system as CharacterDataModel).attributes.agility.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).attributes.strength.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).updateSource({
                skills: {
                    ...subject.system.skills,
                    acrobatics: { points: 2, value: 6 },
                },
            });
            const armorItem = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "armor",
                    name: "Fat Armor",
                    system: {
                        tickMalus: 1,
                        defenseBonus: 1,
                        damageReduction: 1,
                        handicap: 1,
                        equipped: true,
                    },
                },
            ]);

            await waitForItemEffects(armorItem);

            await subject.prepareData();

            expect(await subject.skills.acrobatics.value.calculate()).to.equal(5);
            expect(await subject.derivedValues.defense.value.calculate()).to.equal(17);
            expect(await subject.damageReduction.calculate()).to.equal(1);
            expect(await subject.attacks.find((a) => a.name === "waffenlos")?.weaponSpeed.calculate()).to.equal(6);
        });

        it(
            "should account for skill modifications to weapons",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        attributes: {
                            strength: { initial: 2, advances: 0 },
                            agility: { initial: 2, advances: 0 },
                        },
                    },
                });
                const weapon = (
                    await actor.createEmbeddedDocuments("Item", [
                        {
                            type: "weapon",
                            name: "Skill Booster",
                            system: {
                                equipped: true,
                                skillMod: 2,
                                skill: "blades",
                                attribute1: "strength",
                                attribute2: "agility",
                            },
                        },
                    ])
                )[0];
                await actor.prepareData();

                expect(
                    await actor.attacks.find((a: Attack) => a.name === weapon.name)?.skill.value.calculate()
                ).to.equal(6);
            })
        );

        it("should account for modifications from npc features", async () => {
            const subject = await createNpc("NpcWithFeature");
            (subject.system as NpcDataModel).attributes.agility.updateSource({ value: 3 });
            (subject.system as NpcDataModel).attributes.strength.updateSource({ value: 5 });
            (subject.system as NpcDataModel).updateSource({ damageReduction: { value: 2 } });
            const npcFeatureItem = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "npcfeature",
                    name: "Elefant Skin",
                    system: {
                        modifier: "SR +2",
                    },
                },
            ]);

            await waitForItemEffects(npcFeatureItem);

            await subject.prepareData();

            expect(await subject.damageReduction.calculate()).to.equal(4);
        });

        it("should cap modifiers for skills", async () => {
            const subject = await createActor("Overmagiced");
            subject.updateSource({
                system: {
                    attributes: {
                        intuition: { initial: 2, advances: 0 },
                        mind: { initial: 3, advances: 0 },
                    },
                },
            });
            const skills = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "spelleffect",
                    name: "Superempathy",
                    system: { active: true, modifier: "empathy +1" },
                },
                {
                    type: "spelleffect",
                    name: "MegaEmpathy",
                    system: { active: true, modifier: "empathy +3" },
                },
            ]);

            await waitForItemEffects(skills);

            await subject.prepareData();

            expect(await subject.skills.empathy.value.calculate()).to.equal(8);
        });
    });

    describe("Modifiable splinterpoint bonus", () => {
        async function getActorWithMasteryModifying(modifier: string) {
            const subject = await createActor("SplinterpointBonusCharacter");
            (subject.system as CharacterDataModel).attributes.intuition.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).attributes.charisma.updateSource({ initial: 6, advances: 0 });
            (subject.system as CharacterDataModel).updateSource({ splinterpoints: { value: 3, max: 3 } });
            (subject.system as CharacterDataModel).updateSource({
                skills: {
                    ...subject.system.skills,
                    eloquence: { points: 9, value: 17 },
                },
            });
            const masteryModItem = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "mastery",
                    name: "Begabter Lügner",
                    system: {
                        skill: "eloquence",
                        level: 2,
                        modifier,
                    },
                },
            ]);
            await waitForItemEffects(masteryModItem);
            return subject;
        }

        it("should process a splinterpoint modifier correctly", async () => {
            const subject = await getActorWithMasteryModifying(
                "splinterpoints.bonus Fertigkeit='Redegewandtheit' +${AUS}"
            );

            await subject.prepareData();

            const splinterpointSpender = subject.spendSplinterpoint();
            expect(splinterpointSpender.pointSpent).to.be.true;
            expect(await splinterpointSpender.getBonus("eloquence")).to.equal(subject.attributes.charisma.value);
        });

        it("should account for a global bonus modifier", async () => {
            const subject = await getActorWithMasteryModifying("splinterpoints.bonus 4");

            await subject.prepareData();

            const splinterpointSpender = subject.spendSplinterpoint();
            expect(splinterpointSpender.pointSpent).to.be.true;
            expect(await splinterpointSpender.getBonus("eloquence")).to.equal(4);
        });

        it("should only use the highest splinterpoint bonus", async () => {
            const subject = await getActorWithMasteryModifying(
                "splinterpoints.bonus Fertigkeit='Redegewandtheit' ${AUS}"
            );
            const secondMastery = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "mastery",
                    name: "Begabter Redner",
                    system: {
                        skill: "eloquence",
                        level: 2,
                        modifier: "splinterpoints.bonus skill='eloquence' 7",
                    },
                },
            ]);

            await waitForItemEffects(secondMastery);

            await subject.prepareData();

            const splinterpointSpender = subject.spendSplinterpoint();
            expect(splinterpointSpender.pointSpent).to.be.true;
            expect(await splinterpointSpender.getBonus("eloquence")).to.equal(7);
        });
    });

    describe("Derived Value modifiers", () => {
        it(
            "should modify speed",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        size: 5,
                        attributes: {
                            agility: { initial: 3, advances: 0 },
                        },
                    },
                });
                const hasteItem = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "spelleffect",
                        name: "Haste",
                        //all three must take effect to achieve an overall modifier of 1.5
                        system: {
                            modifier: "actor.speed.multiplier 1.25, gsw.mult 0.6, speed.multiplier 2",
                            active: true,
                        },
                    },
                ]);

                await waitForItemEffects(hasteItem);

                await actor.prepareData();

                expect(await actor.derivedValues.speed.value.calculate()).to.equal(12);
            })
        );
    });

    describe("Wound malus", () => {
        const applyHealthCost = (subject: SplittermondActor, cost: string) =>
            subject.applyCost("health", parseCostString(cost).asPrimaryCost(), "");

        async function setUpActor() {
            const actor = await createActor("WoundedCharacter");
            (actor.system as CharacterDataModel).attributes.agility.updateSource({ initial: 2, advances: 0 });
            (actor.system as CharacterDataModel).attributes.strength.updateSource({ initial: 2, advances: 0 });
            (actor.system as CharacterDataModel).attributes.intuition.updateSource({ initial: 2, advances: 0 });
            (actor.system as CharacterDataModel).updateSource({
                skills: {
                    ...actor.system.skills,
                    acrobatics: { points: 2, value: 6 },
                },
            });
            return actor;
        }

        async function addWoundedEffect(actor: SplittermondActor, level: number) {
            const item = await actor.createEmbeddedDocuments("Item", [
                {
                    type: "statuseffect",
                    name: "Verwundung",
                    system: {
                        modifier: "woundMalus.levelMod value='+1'",
                        level: level,
                    },
                },
            ]);
            await waitForItemEffects(item);
            return item;
        }

        async function makeWeak(actor: SplittermondActor) {
            const item = await actor.createEmbeddedDocuments("Item", [
                {
                    type: "strength",
                    name: "Schwächlich",
                    system: {
                        modifier: "actor.woundMalus.nbrLevels value='+3'",
                    },
                },
            ]);
            await waitForItemEffects(item);
            // _onCreate assigns the named compendium effect after rebuilding the modifier effect.
            // Both operations must finish before the fixture can delete the actor.
            await passesEventually(
                () =>
                    expect(
                        item[0].effects.some(
                            (effect) => effect.getFlag("core", "sourceId") === splittermond.modifier["schwächlich"]
                        ),
                        "Schwächlich compendium effect has been assigned"
                    ).to.be.true,
                1500
            );
            return item;
        }

        it("should apply wound malus effect with more than full bar missing", async () => {
            const subject = await setUpActor();
            await addWoundedEffect(subject, 1);
            await applyHealthCost(subject, "8V8");

            await subject.prepareData();

            expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - 2);
        });

        it("should apply LP wound malus when more than full bar missing", async () => {
            const subject = await setUpActor();
            await applyHealthCost(subject, "8V8");

            await subject.prepareData();

            expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - 1);
        });

        describe("With 3 levels of health", () => {
            [
                [0, 0],
                [1, 2],
                [2, 8],
                [3, 8],
            ].forEach(([level, reduction]) => {
                describe(`Wound malus level ${level}`, () => {
                    it(`should apply wound malus at perfect health`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);
                        await makeWeak(subject);

                        await subject.prepareData();

                        expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - reduction);
                    });
                    it(`should apply wound malus with 1hp missing`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);
                        await makeWeak(subject);
                        await applyHealthCost(subject, "1V1");

                        await subject.prepareData();

                        expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - reduction);
                    });

                    it(`should apply wound malus with full bar missing`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);
                        await makeWeak(subject);
                        await applyHealthCost(subject, "7V7");

                        await subject.prepareData();

                        expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - reduction);
                    });
                });
            });
        });

        describe("With 5 levels of health", () => {
            [
                [0, 0],
                [1, 1],
                [2, 2],
                [3, 4],
                [4, 8],
                [5, 8],
            ].forEach(([level, reduction]) => {
                describe(`Wound malus level ${level}`, () => {
                    it(`should apply at perfect health`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);

                        await subject.prepareData();

                        expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - reduction);
                    });

                    it(`should apply with 1hp missing`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);
                        await applyHealthCost(subject, "1V1");

                        await subject.prepareData();

                        expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - reduction);
                    });

                    it(`should apply with full bar missing`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);
                        await applyHealthCost(subject, "7V7");

                        await subject.prepareData();

                        expect(await subject.skills.acrobatics.value.calculate()).to.equal(6 - reduction);
                    });

                    it(`should apply initiative penalty at perfect health`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);

                        await subject.prepareData();

                        expect(await subject.derivedValues.initiative.value.calculate()).to.equal(8 + reduction);
                    });

                    it(`should apply initiative penalty with 1hp missing`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);
                        await applyHealthCost(subject, "1V1");

                        await subject.prepareData();

                        expect(await subject.derivedValues.initiative.value.calculate()).to.equal(8 + reduction);
                    });

                    it(`should apply initiative penalty with full bar missing`, async () => {
                        const subject = await setUpActor();
                        await addWoundedEffect(subject, level);
                        await applyHealthCost(subject, "7V7");

                        await subject.prepareData();

                        expect(await subject.derivedValues.initiative.value.calculate()).to.equal(8 + reduction);
                    });
                });
            });
        });
    });

    describe("Parsed Modifiers", () => {
        async function defaultActor(name: string, modifier: string) {
            const subject = await createActor(name);
            subject.updateSource({
                system: {
                    attributes: {
                        constitution: { initial: 2, advances: 0 },
                        intuition: { initial: 2, advances: 0 },
                        mind: { initial: 3, advances: 0 },
                    },
                },
            });
            await subject.createEmbeddedDocuments("Item", [
                {
                    type: "strength",
                    name: "DerivedValueEnhancer",
                    system: { modifier },
                },
            ]);
            return subject;
        }

        it("should add a constant value to a skill", async () => {
            const subject = await defaultActor("Empath", "empathy +1");
            await waitForItemEffects(subject.items.contents);

            await subject.prepareData();

            expect(await subject.skills.empathy.value.calculate()).to.equal(6);
        });

        it("should add a roll to a skill", async () => {
            const subject = await defaultActor("Empath", "empathy 2W6");
            await waitForItemEffects(subject.items.contents);

            await subject.prepareData();

            expect(await subject.skills.empathy.value.calculate())
                .to.be.above(6)
                .below(18);
        });

        it("should add a attribute value to a skill", async () => {
            const subject = await defaultActor("Empath", "empathy ${Intuition}");
            await waitForItemEffects(subject.items.contents);

            await subject.prepareData();

            expect(await subject.skills.empathy.value.calculate()).to.equal(7);
        });

        it("should add a skill value to a skill", async () => {
            const subject = await defaultActor("DoubleEmpath", "empathy ${Jagdkunst}");
            await waitForItemEffects(subject.items.contents);

            await subject.prepareData();

            expect(await subject.skills.empathy.value.calculate()).to.equal(10);
        });

        it("should add a random numeric attribute to", async () => {
            const subject = await defaultActor("WeirdEmpath", "empathy ${system.health.max}");
            await waitForItemEffects(subject.items.contents);

            await subject.prepareData();

            expect(await subject.skills.empathy.value.calculate()).to.equal(40);
        });

        it("should handle foreduction correctly for a reduction of 2V1", async () => {
            const subject = await defaultActor("SpellMaster", "");
            const spellDefinition = {
                type: "spell",
                name: "Pseudotodeszauber",
                system: {
                    skill: "deathmagic",
                    level: 1,
                    costs: "4V2",
                    difficulty: "18",
                },
            };
            const masterySpell = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "mastery",
                    name: "Sparsamer Zauberer",
                    system: {
                        skill: "deathmagic",
                        level: 1,
                        modifier: "focus.reduction skill=deathmagic 2V1",
                    },
                },
            ]);
            await waitForItemEffects(masterySpell);
            await subject.createEmbeddedDocuments("Item", [spellDefinition]);

            await subject.prepareData();

            expect(subject.items.find((i) => i.name == spellDefinition.name)?.costs).to.equal("2V1");
        });
        it("should handle foreduction correctly for a multitype spell", async () => {
            const subject = await defaultActor("SpellMaster", "");
            const spellDefinition = {
                type: "spell",
                name: "Pseudotodeszauber",
                system: {
                    skill: "deathmagic",
                    type: "desease, death",
                    level: 1,
                    costs: "4V2",
                    difficulty: "18",
                },
            };
            const masterySpell = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "mastery",
                    name: "Sparsamer Zauberer",
                    system: {
                        skill: "deathmagic",
                        level: 1,
                        modifier: "Focus.Reduction skill=deathmagic 2V1",
                    },
                },
            ]);
            await waitForItemEffects(masterySpell);
            await subject.createEmbeddedDocuments("Item", [spellDefinition]);

            await subject.prepareData();

            expect(subject.items.find((i) => i.name == spellDefinition.name)?.costs).to.equal("2V1");
        });
        it("should handle foreduction correctly for a type only modifier", async () => {
            const subject = await defaultActor("SpellMaster", "");
            const spellDefinition = {
                type: "spell",
                name: "Pseudotodeszauber",
                system: {
                    skill: "deathmagic",
                    spellType: "lässt Siechen",
                    level: 1,
                    costs: "4V2",
                    difficulty: "18",
                },
            };
            const masterySpell = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "mastery",
                    name: "Sparsamer Zauberer",
                    system: {
                        skill: "deathmagic",
                        level: 1,
                        modifier: "focus.reduction Typus='lässt Siechen' 2V1",
                    },
                },
            ]);
            await waitForItemEffects(masterySpell);
            await subject.createEmbeddedDocuments("Item", [spellDefinition]);

            await subject.prepareData();

            expect(subject.items.find((i) => i.name == spellDefinition.name)?.costs).to.equal("2V1");
        });

        it("should handle foreduction correctly for a reduction of 1", async () => {
            const subject = await defaultActor("SpellMaster", "");
            const spellDefinition = {
                type: "spell",
                name: "Pseudotodeszauber",
                system: {
                    skill: "deathmagic",
                    level: 1,
                    costs: "4V2",
                    difficulty: "18",
                },
            };
            const masterySpell = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "mastery",
                    name: "Sparsamer Zauberer",
                    system: {
                        skill: "deathmagic",
                        level: 1,
                        modifier: "focus.reduction Fertigkeit='Todesmagie' 1",
                    },
                },
            ]);
            await waitForItemEffects(masterySpell);
            await subject.createEmbeddedDocuments("Item", [spellDefinition]);

            await subject.prepareData();

            expect(subject.items.find((i) => i.name == spellDefinition.name)?.costs).to.equal("3V2");
        });

        it("should only modify npcattacks with npcattacks", async () => {
            const subject = await defaultActor("Attacking NPC", "npcattacks -1");
            await waitForItemEffects(subject.items.contents);
            const npcAttackDefinition = {
                type: "npcattack",
                name: "Körper",
                system: {
                    skillValue: 7,
                },
            };
            const weaponDefinition = {
                type: "weapon",
                name: "Keule",
                system: {
                    skill: "melee",
                    damage: DamageModel.from("3"),
                    equipped: true,
                    attribute1: "strength",
                    attribute2: "agility",
                    weaponSpeed: 6,
                },
            };
            const documents = await subject.createEmbeddedDocuments("Item", [npcAttackDefinition, weaponDefinition]);

            const npcAttack = documents.find((d) => d.type === "npcattack")!;
            const weapon = documents.find((d) => d.type === "weapon")!;

            await subject.prepareData();

            const findAttack = (id: string) => subject.attacks.find((a) => a.toObject().id === id);

            expect(await findAttack(npcAttack.id)?.skill.value.calculate(), "unexpected npc attack skill").to.equal(
                npcAttackDefinition.system.skillValue - 1
            );
            expect(await findAttack(weapon.id)?.skill.value.calculate(), "unexpected weapon skill").to.equal(4);
        });
        ("");
        it("should modify npc attack values", async () => {
            const subject = await defaultActor("Attacking NPC", "npcattacks -1");
            await waitForItemEffects(subject.items.contents);
            const npcAttackDefinition = {
                type: "npcattack",
                name: "Körper",
                system: {
                    skillValue: 7,
                },
            };
            const npcAttacks = await subject.createEmbeddedDocuments("Item", [npcAttackDefinition]);
            const npcAttack = npcAttacks[0];

            await subject.prepareData();

            expect(subject.attacks.find((a) => a.toObject().id === npcAttack.id)?.skill.value.display).to.equal(
                `${npcAttackDefinition.system.skillValue - 1}`
            );
        });

        it("should add item modifiers", async () => {
            const subject = await createActor("WeaponizedCharacter");
            (subject.system as CharacterDataModel).attributes.agility.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).attributes.strength.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).updateSource({
                skills: {
                    ...subject.system.skills,
                    blades: { points: 2, value: 6 },
                },
            });
            await subject.createEmbeddedDocuments("Item", [
                {
                    type: "weapon",
                    name: "Spear of Destiny",
                    system: {
                        skill: "staff",
                        damage: DamageModel.from("3"),
                        equipped: true,
                        attribute1: "strength",
                        attribute2: "agility",
                        weaponSpeed: 6,
                    },
                },
            ]);
            const modifierItem = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "strength",
                    name: "Murderous Strength",
                    system: { modifier: "item.damage itemType='weapon' damageType='physical' +3" },
                },
            ]);

            await waitForItemEffects(modifierItem);

            await subject.prepareData();

            expect(subject.attacks.find((a) => a.name === "Spear of Destiny")?.damage).to.equal("6");
        });

        it("applies generated spell-type damage modifiers once to both variants", async () => {
            const subject = await createActor("SpellDamageCharacter");
            const [damageSpell] = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "spell",
                    name: "Fireball",
                    system: {
                        skill: "firemagic",
                        spellType: "Schaden",
                        damageType: "fire",
                        damage: DamageModel.from("3"),
                        enhanced: { damage: DamageModel.from("6") },
                    },
                },
            ]);
            const [controlSpell] = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "spell",
                    name: "Flame Control",
                    system: {
                        skill: "firemagic",
                        spellType: "Kontrolle",
                        damageType: "fire",
                        damage: DamageModel.from("3"),
                    },
                },
            ]);
            const modifierItems = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "strength",
                    name: "Destructive Magic",
                    system: { modifier: "item.damage spellType='Schaden' +3" },
                },
            ]);

            await waitForItemEffects(modifierItems);
            await subject.prepareData();

            const fireball = damageSpell as SplittermondSpellItem;
            const control = controlSpell as SplittermondSpellItem;
            expect(fireball.damage, "damage spell receives the modifier").to.equal("6");
            expect(control.damage, "control spell keeps its base damage").to.equal("3");
            for (const variant of [
                { enhanced: false, baseDamage: "3", totalDamage: "6" },
                { enhanced: true, baseDamage: "6", totalDamage: "9" },
            ]) {
                const options = { enhanced: variant.enhanced };
                expect(fireball.getDamage(options), `enhanced=${variant.enhanced}: displayed damage`).to.equal(
                    variant.totalDamage
                );
                const damage = fireball.getForDamageRoll(options);
                expect(damage.principalComponent.damageRoll.getDamageFormula(), "unmodified base damage").to.equal(
                    variant.baseDamage
                );
                expect(
                    damage.otherComponents.map((component) => component.damageRoll.getDamageFormula()),
                    "one +3 modifier component per variant"
                ).to.deep.equal(["3"]);
            }
        });

        it("should respond to cast duration modifiers", async () => {
            const subject = await createActor("WeaponizedCharacter");
            (subject.system as CharacterDataModel).attributes.agility.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).attributes.strength.updateSource({ initial: 2, advances: 0 });
            (subject.system as CharacterDataModel).updateSource({
                skills: {
                    ...subject.system.skills,
                    blades: { points: 2, value: 6 },
                },
            });
            await subject.createEmbeddedDocuments("Item", [
                {
                    type: "spell",
                    name: "Spear of Light",
                    system: {
                        skill: "lightmagic",
                        damageType: "light",
                        damage: DamageModel.from("8d6"),
                        castDuration: {
                            unit: "T",
                            value: 10,
                        },
                    },
                },
            ]);
            const modifierItem = await subject.createEmbeddedDocuments("Item", [
                {
                    type: "strength",
                    name: "Absurd Fastness",
                    system: {
                        modifier:
                            "item.castDuration unit='T' itemType='spell' -1, item.castDuration.multiplier itemType='spell' 0.5",
                    },
                },
            ]);

            await waitForItemEffects(modifierItem);

            await subject.prepareData();

            const itemUnderTest = subject.items.find((i) => i.name === "Spear of Light") as SplittermondSpellItem;
            expect(await itemUnderTest.system.castDuration.inTicks()).to.equal(4);
        });
    });

    describe("Roll expressions", () => {
        it("should be able to predict parenthetical expressions correctly", async () => {
            expect(isLessThanZero(roll(foundryApi.roll("-2d6")))).to.be.true;
            expect(isGreaterZero(roll(foundryApi.roll("-2d6")))).to.be.false;
        });

        it("should be able to evaluate parenthetical expressions correctly", async () => {
            expect(await evaluate(roll(foundryApi.roll("-2d6"))))
                .to.be.above(-13)
                .below(0);
        });

        it("should be able to predict nested expressions correctly ", async () => {
            expect(isLessThanZero(roll(foundryApi.roll("2 + -1 * 3d6")))).to.be.true;
            expect(isGreaterZero(roll(foundryApi.roll("-2d6")))).to.be.false;
        });

        it("should be able to produce a valid roll expression", async () => {
            //is (1*14 + |-4|/1) - (2*3 + 1)
            const expression = minus(
                plus(times(roll(foundryApi.roll("1d1")), of(14)), dividedBy(abs(of(-4)), roll(foundryApi.roll("1d1")))),
                plus(
                    times(
                        of(2),
                        ref("value", () => ({ value: 3 }) as any, "value")
                    ),
                    ref("value", () => ({ value: 1 }) as any, "value")
                )
            );

            const rollFormula = toRollFormula(expression);
            const rollObject = foundryApi.roll(...rollFormula);
            const evaluated = await rollObject.evaluate();

            expect(rollFormula[0]).to.equal("((1d1 * 14) + (abs(-4) / 1d1)) - ((2 * @value0) + @value1)");
            expect(evaluated.total, `${asString(expression)} should equal`).to.equal(11);
        });

        it("should be able to parse a valid roll expression", async () => {
            const roll = foundryApi.roll("((1d1 * 14) + (abs(-4) / 1d1)) - ((2 * @value0) + @value1)", {
                value0: "3",
                value1: "1",
            });

            const mapped = mapRoll(roll);
            const evaluated = await evaluate(mapped);

            expect(evaluated).to.equal(11);
        });
    });

    describe("Skill modifiers", () => {
        describe("Skill group modifications", () => {
            (["magic", "general"] as const).forEach((skillGroup) => {
                it(
                    `should modify skill group ${skillGroup}`,
                    withActor(async (actor) => {
                        const skillItem = await actor.createEmbeddedDocuments("Item", [
                            {
                                type: "strength",
                                name: "Skill Booster",
                                system: { modifier: `skills.${skillGroup} +2` },
                            },
                        ]);
                        await waitForItemEffects(skillItem);
                        await actor.prepareData();

                        await Promise.all(
                            splittermond.skillGroups[skillGroup].map(async (skill) => {
                                expect(await actor.skills[skill].value.calculate(), `Modified ${skill}`).to.equal(6);
                            })
                        );
                    })
                );
            });

            it(
                `should modify skill group fighting`,
                withActor(async (actor) => {
                    const items = await actor.createEmbeddedDocuments("Item", [
                        {
                            type: "weapon",
                            name: "Skill Booster",
                            system: {
                                equipped: true,
                                modifier: `skills.fighting +2`,
                                skill: "blades",
                                attribute1: "strength",
                                attribute2: "agility",
                            },
                        },
                    ]);
                    const weapon = items[0];
                    await waitForItemEffects(items);
                    await actor.prepareData();

                    expect(actor.attacks.find((a: Attack) => a.name === weapon.name)?.skill.value.display).to.equal(
                        "6"
                    );
                })
            );
        });
        //sample some skills, we'don't want a hundred identical tests here.
        const nonFightingSkills = [
            ...splittermond.skillGroups.magic.slice(0, 5),
            ...splittermond.skillGroups.general.slice(0, 5),
        ];
        describe("Direct skill modifications", () => {
            nonFightingSkills.forEach((skill) => {
                it(
                    `should modify skill ${skill}`,
                    withActor(async (actor) => {
                        const originalValue = await actor.skills[skill].value.calculate();
                        const skillItem = await actor.createEmbeddedDocuments("Item", [
                            {
                                type: "strength",
                                name: "Skill Booster",
                                system: { modifier: `${skill} +2` },
                            },
                        ]);
                        await waitForItemEffects(skillItem);
                        await actor.prepareData();

                        expect(await actor.skills[skill].value.calculate()).to.equal(originalValue + 2);
                    })
                );
            });
        });
        describe("Skill modification via attribute", () => {
            nonFightingSkills.forEach((skill) => {
                it(
                    `should modify skill ${skill}`,
                    withActor(async (actor) => {
                        const originalValue = await actor.skills[skill].value.calculate();
                        const localizedSkill = foundryApi.localize(`splittermond.skillLabel.${skill}`);
                        const skillItem = await actor.createEmbeddedDocuments("Item", [
                            {
                                type: "strength",
                                name: "Skill Booster",
                                system: { modifier: `skills Fertigkeit="${localizedSkill}" +2` },
                            },
                        ]);
                        await waitForItemEffects(skillItem);
                        await actor.prepareData();

                        expect(await actor.skills[skill].value.calculate()).to.equal(originalValue + 2);
                    })
                );
            });
        });
        it(
            "should modify all skills with via Attribute1",
            withActor(async (actor) => {
                return attributeTest(actor, `skills Attribut1="Mystik" +2`);
            })
        );
        it(
            "should modify all skills via Attribute2",
            withActor(async (actor) => {
                return attributeTest(actor, 'skills Attribut2="Mystik" +2');
            })
        );
        async function attributeTest(actor: SplittermondActor, modifierInput: string) {
            const skillItem = await actor.createEmbeddedDocuments("Item", [
                {
                    type: "strength",
                    name: "Skill Booster",
                    system: { modifier: modifierInput },
                },
            ]);
            await waitForItemEffects(skillItem);
            await actor.prepareData();

            await Promise.all(
                (Object.entries(splittermond.skillAttributes) as [SplittermondSkill, string[]][])
                    .filter(([_, value]) => value.includes("mystic"))
                    .map(async ([skill]) => {
                        expect(
                            await actor.skills[skill].value.calculate(),
                            `Skill ${skill} is modified`
                        ).to.be.at.least(6);
                    })
            );
        }
    });

    describe("Check modifiers", () => {
        // The real roll includes awaited notification cleanup, also when the document is unfocused.
        it(
            "should modify check results",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        attributes: {
                            strength: { initial: 4, advances: 0 },
                            agility: { initial: 4, advances: 0 },
                        },
                        skills: { acrobatics: { points: 6 } },
                    },
                });
                const checkItem = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "strength",
                        name: "Check Booster",
                        system: {
                            modifier: `check.result Kategorie='Gelungen' Fertigkeit='Akrobatik' Typus='Fertigkeit' +2`,
                        },
                    },
                ]);
                await waitForItemEffects(checkItem);
                await actor.prepareData();

                await actor.skills.acrobatics.roll({ rollType: "safety", askUser: false });

                await passesEventually(() => {
                    const messages = foundryApi.messages as unknown as Collection<FoundryChatMessage>;
                    const lastMessage = Array.from(messages.contents)
                        .sort((a, b) => b.timestamp - a.timestamp)
                        .find((m) => m.speaker?.actor === actor.id);
                    const messageContent = lastMessage?.content ?? "";
                    const total = messageContent.match(/(?<=<div class="roll-total">)\d+(?=<\/div>)/)?.[0];
                    const degreeOfSuccess = messageContent.match(/(?<=<strong>)\d+(?=\s+EG<\/strong>)/)?.[0];
                    const rollTotal = parseInt(total ?? "") - splittermond.check.defaultDifficulty;
                    const rollDegreeOfSuccess = Math.floor(rollTotal / 3);
                    expect(total, "total exists").to.not.be.undefined;
                    expect(degreeOfSuccess, "degrees of success exist").to.not.be.undefined;
                    expect(Number.isFinite(rollTotal), "roll total is a number").to.be.true;
                    expect(parseInt(degreeOfSuccess ?? "0")).to.equal(rollDegreeOfSuccess + 2);
                });
            })
        ).timeout(10000);
    });

    describe("check.require rollType", () => {
        let sandbox: sinon.SinonSandbox;
        let createdMessages: string[] = [];

        beforeEach(() => {
            sandbox = sinon.createSandbox();
            createdMessages = [];
        });

        afterEach(async () => {
            sandbox.restore();
            if (createdMessages.length > 0) {
                await deleteTestMessages(createdMessages);
            }
            document.querySelectorAll(".dialog-check").forEach((el) => el.remove());
            document.querySelectorAll("dialog").forEach((el) => {
                if (el.querySelector("button[data-action='confirm']")) {
                    el.remove();
                }
            });
        });

        async function addStrengthModifier(actor: SplittermondActor, modifier: string, name: string): Promise<void> {
            const items = await actor.createEmbeddedDocuments("Item", [
                { type: "strength", name, system: { modifier } },
            ]);
            await waitForItemEffects(items);
            await actor.prepareData();
        }

        function rollTypeFromMessage(messageContent: string): string | undefined {
            const match = messageContent.match(/(?<=<span class="roll-type">)[^<]+(?=<\/span>)/);
            return match?.[0];
        }

        function lastActorMessage(actor: SplittermondActor): FoundryChatMessage | undefined {
            const messages = foundryApi.messages as unknown as Collection<FoundryChatMessage>;
            return Array.from(messages.contents)
                .sort((a, b) => b.timestamp - a.timestamp)
                .find((m) => m.speaker?.actor === actor.id);
        }

        async function waitFor<T>(selector: () => T | null | undefined, description: string): Promise<T> {
            await passesEventually(() => {
                if (selector() == null) throw new Error(description);
            });
            return selector() as T;
        }

        it(
            "should resolve a check.require rollType preset into the rolled check",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        attributes: {
                            strength: { initial: 4, advances: 0 },
                            agility: { initial: 4, advances: 0 },
                        },
                        skills: { acrobatics: { points: 6 } },
                    },
                });
                await addStrengthModifier(actor, 'check.require rollType="safety"', "Require Safety");

                await actor.skills.acrobatics.roll({ rollType: "standard", askUser: false, type: "skill" });

                await passesEventually(() => {
                    const message = lastActorMessage(actor);
                    const content = message?.content ?? "";
                    const renderedRollType = rollTypeFromMessage(content);
                    expect(renderedRollType, "roll-type span exists").to.not.be.undefined;
                    expect(renderedRollType).to.equal(ROLL_TYPE_LABEL.safety);
                });
                const message = lastActorMessage(actor);
                if (message?.id) createdMessages.push(message.id);
            })
        ).timeout(10000);

        it(
            "should render a real check dialog whose preset button resolves immediately without a confirm dialog",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        attributes: {
                            strength: { initial: 4, advances: 0 },
                            agility: { initial: 4, advances: 0 },
                        },
                        skills: { acrobatics: { points: 6 } },
                    },
                });
                await addStrengthModifier(actor, 'check.require rollType="safety"', "Require Safety");

                const dialogPromise = actor.skills.acrobatics.prepareRollDialog(
                    [],
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    "safety"
                );

                const checkDialogEl = await waitFor(
                    () => document.querySelector<HTMLElement>(".dialog-check"),
                    "check dialog not rendered"
                );

                const presetButton = checkDialogEl.querySelector<HTMLButtonElement>("button[data-action='safety']");
                expect(presetButton, "preset safety button exists").to.not.be.null;
                presetButton!.dispatchEvent(new PointerEvent("click", { bubbles: true }));

                const result = await dialogPromise;
                expect(result, "preset submit resolves the dialog").to.not.be.null;
                expect(result!.rollType).to.equal("safety");

                await passesEventually(
                    () => {
                        expect(document.querySelector("button[data-action='confirm']"), "no confirm dialog is shown").to
                            .be.null;
                        expect(document.querySelector(".dialog-check"), "check dialog closed after preset submit").to.be
                            .null;
                    },
                    2000,
                    50
                );
            })
        );

        it(
            "should prefer an explicit safety requirement over the NPC default in the dialog",
            withActor(
                async (actor) => {
                    await addStrengthModifier(actor, 'check.require rollType="safety"', "Require Safety");
                    const warnUser = sandbox.spy(foundryApi, "warnUser");
                    const render = sandbox.spy(CheckDialog.prototype, "render");

                    void actor.skills.acrobatics.finalizeCheckInputData(
                        [],
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        "skill"
                    );
                    try {
                        const dialog = await waitFor(
                            () => document.querySelector<HTMLElement>(".dialog-check"),
                            "NPC check dialog not rendered"
                        );
                        const presetButtons = dialog.querySelectorAll<HTMLButtonElement>("button.preset");
                        expect(
                            Array.from(presetButtons, (button) => button.dataset.action),
                            "safety is the NPC's only preset roll"
                        ).to.deep.equal(["safety"]);
                        const otherButtons = dialog.querySelectorAll<HTMLButtonElement>("button.not-preset");
                        expect(
                            Array.from(otherButtons, (button) => button.dataset.action),
                            "standard and risk are not preset"
                        ).to.have.members(["standard", "risk"]);
                        expect(warnUser.called, "the NPC default must not cause a requirement conflict").to.be.false;
                    } finally {
                        for (const rendered of render.returnValues) {
                            await (await rendered).close();
                        }
                    }
                },
                () => actorCreator.createNpc({ type: "npc", name: "NPC roll requirement", system: {} })
            )
        );

        it(
            "should open a confirm dialog and keep the check dialog visible when a non-preset button is picked",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        attributes: {
                            strength: { initial: 4, advances: 0 },
                            agility: { initial: 4, advances: 0 },
                        },
                        skills: { acrobatics: { points: 6 } },
                    },
                });
                await addStrengthModifier(actor, 'check.require rollType="safety"', "Require Safety");

                const dialogPromise = actor.skills.acrobatics.prepareRollDialog(
                    [],
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    "safety"
                );

                const checkDialogEl = await waitFor(
                    () => document.querySelector<HTMLElement>(".dialog-check"),
                    "check dialog not rendered"
                );

                const nonPresetButton = checkDialogEl.querySelector<HTMLButtonElement>("button[data-action='risk']");
                expect(nonPresetButton, "non-preset risk button exists").to.not.be.null;
                nonPresetButton!.dispatchEvent(new PointerEvent("click", { bubbles: true }));

                const confirmButton = await waitFor(
                    () => document.querySelector<HTMLButtonElement>("button[data-action='confirm']"),
                    "confirm dialog not rendered"
                );
                expect(document.querySelector(".dialog-check"), "check dialog stays visible (closeOnSubmit=false)").to
                    .not.be.null;

                confirmButton.dispatchEvent(new PointerEvent("click", { bubbles: true }));

                const result = await dialogPromise;
                expect(result, "confirm resolves the dialog with the non-preset rollType").to.not.be.null;
                expect(result!.rollType).to.equal("risk");
            })
        );

        it(
            "should keep the check dialog open and unresolved when the confirm prompt is dismissed",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        attributes: {
                            strength: { initial: 4, advances: 0 },
                            agility: { initial: 4, advances: 0 },
                        },
                        skills: { acrobatics: { points: 6 } },
                    },
                });
                await addStrengthModifier(actor, 'check.require rollType="safety"', "Require Safety");

                const dialogPromise = actor.skills.acrobatics.prepareRollDialog(
                    [],
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    "safety"
                );

                const checkDialogEl = await waitFor(
                    () => document.querySelector<HTMLElement>(".dialog-check"),
                    "check dialog not rendered"
                );

                const nonPresetButton = checkDialogEl.querySelector<HTMLButtonElement>("button[data-action='risk']");
                nonPresetButton!.dispatchEvent(new PointerEvent("click", { bubbles: true }));

                await waitFor(
                    () => document.querySelector<HTMLButtonElement>("button[data-action='confirm']"),
                    "confirm prompt not rendered"
                );
                expect(document.querySelector(".dialog-check"), "check dialog stays visible (closeOnSubmit=false)").to
                    .not.be.null;

                const confirmPrompt = document.querySelector<HTMLDialogElement>(
                    "dialog:not(.dialog-check):has(button[data-action='confirm'])"
                );
                confirmPrompt!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

                await passesEventually(
                    () => {
                        expect(document.querySelector("button[data-action='confirm']"), "confirm prompt dismissed").to
                            .be.null;
                    },
                    2000,
                    50
                );

                expect(document.querySelector(".dialog-check"), "check dialog still open after dismiss").to.not.be.null;
                const settled = await Promise.race([
                    dialogPromise.then((r) => r ?? "settled"),
                    new Promise((resolve) => setTimeout(() => resolve("pending"), 150)),
                ]);
                expect(settled, "check dialog promise remains unresolved after dismiss").to.equal("pending");

                const presetButton = document.querySelector<HTMLButtonElement>("button[data-action='safety']");
                presetButton!.dispatchEvent(new PointerEvent("click", { bubbles: true }));
                const result = await dialogPromise;
                expect(result, "preset pick after dismiss resolves the dialog").to.not.be.null;
                expect(result!.rollType).to.equal("safety");
            })
        );
    });

    describe("Item modifiers", () => {
        it("should account for modifications to weapons", async () => {
            const subject = await createActor("WeaponizedCharacter");
            await subject.update({
                system: {
                    attributes: {
                        agility: {
                            initial: 2,
                            advances: 0,
                        },
                        strength: {
                            initial: 2,
                            advances: 0,
                        },
                    },
                    skills: {
                        ...subject.system.skills,
                        blades: { points: 2, value: 6 },
                    },
                },
            });
            await subject.createEmbeddedDocuments("Item", [
                {
                    type: "weapon",
                    name: "Lance of Longinus",
                    system: {
                        skill: "blades",
                        damage: DamageModel.from("3"),
                        equipped: true,
                        attribute1: "strength",
                        attribute2: "agility",
                        weaponSpeed: 6,
                    },
                },
            ]);

            await subject.prepareData();

            subject.modifier.add(
                "item.damage",
                {
                    item: "Lance of Longinus",
                    name: "Mastery",
                    type: "magic",
                },
                of(1),
                false
            );
            subject.modifier.add("item.damage", { name: "Mystery", type: "magic" }, of(2), false);
            subject.modifier.add("item.weaponspeed", { name: "Mystery", type: "magic" }, of(2), false);

            expect(subject.attacks.find((a) => a.name === "Lance of Longinus")?.damage).to.equal("6");
            expect(await subject.attacks.find((a) => a.name === "Lance of Longinus")?.weaponSpeed.calculate()).to.equal(
                4
            );
        });

        it("should account for modifications to shields", async () => {
            const subject = await createActor("WeaponizedCharacter");
            await subject.update({
                system: {
                    attributes: {
                        agility: {
                            initial: 2,
                            advances: 0,
                        },
                        strength: {
                            initial: 2,
                            advances: 0,
                        },
                    },
                    skills: {
                        ...subject.system.skills,
                        blades: { points: 2, value: 6 },
                    },
                },
            });
            await subject.createEmbeddedDocuments("Item", [
                {
                    type: "weapon",
                    name: "Lance of Longinus",
                    system: {
                        skill: "blades",
                        damage: "3",
                        equipped: true,
                        attribute1: "strength",
                        attribute2: "agility",
                        features: "Scharf 1",
                        weaponSpeed: 6,
                    },
                },
            ]);

            await subject.prepareData();

            subject.modifier.add(
                "item.damage",
                {
                    item: "Lance of Longinus",
                    name: "Mastery",
                    type: "magic",
                },
                of(1),
                false
            );
            subject.modifier.add(
                "item.mergeFeature",
                {
                    name: "Mystery",
                    feature: "Scharf",
                    item: "Lance of Longinus",
                    type: "magic",
                },
                of(2),
                false
            );

            expect(subject.attacks.find((a) => a.name === "Lance of Longinus")?.getForDamageRoll().otherComponents).to
                .not.be.empty;
            expect(subject.attacks.find((a) => a.name === "Lance of Longinus")?.features).to.equal("Scharf 2");
        });
    });

    describe("Active effects from items are recognized exactly once", () => {
        it(
            "should apply a skill modifier",
            withActor(async (subject) => {
                await subject.update({
                    system: {
                        attributes: {
                            intuition: {
                                initial: 2,
                                advances: 0,
                            },
                            mind: {
                                initial: 3,
                                advances: 0,
                            },
                        },
                    },
                });
                // Base empathy = intuition(2) + charisma(3) + points(0) = 5; with +2 modifier → expected 7, not 9
                const [item] = await subject.createEmbeddedDocuments("Item", [
                    { type: "statuseffect", name: "Begabung", system: { modifier: "", level: 1 } },
                ]);
                await (item as any).createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "empathy +2",
                        type: "modifier",
                        transfer: true,
                        disabled: false,
                        system: {
                            modifiers: [Modifier.init("empathy", of(2), { name: "Begabung", type: "innate" })],
                            costModifiers: [],
                        },
                    },
                ]);

                await subject.prepareData();

                expect(await subject.skills.empathy.value.calculate()).to.equal(7);
            })
        );

        it(
            "should apply a woundmalus.mod modifier",
            withActor(async (subject) => {
                await subject.update({
                    system: {
                        attributes: {
                            constitution: {
                                initial: 2,
                                advances: 0,
                            },
                            agility: {
                                initial: 3,
                                advances: 0,
                            },
                        },
                    },
                });
                // woundmalus.mod +2 shifts every wound threshold value by +2 (i.e. reduces severity)
                // If applied twice, woundMalusMod would be 4 instead of 2
                const [item] = await subject.createEmbeddedDocuments("Item", [
                    { type: "statuseffect", name: "Eiserne Haut", system: { modifier: "", level: 1 } },
                ]);
                await (item as any).createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "woundmalus.mod +2",
                        type: "modifier",
                        transfer: true,
                        disabled: false,
                        system: {
                            modifiers: [
                                Modifier.init("actor.woundmalus.mod", of(2), { name: "Eiserne Haut", type: "innate" }),
                            ],
                            costModifiers: [],
                        },
                    },
                ]);

                await subject.prepareData();

                expect(await subject.woundMalusMod.calculate()).to.equal(2);
            })
        );
    });
}
