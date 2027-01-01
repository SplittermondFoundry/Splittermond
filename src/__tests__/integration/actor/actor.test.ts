import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import sinon from "sinon";
import ItemImporter from "module/util/item-importer";
import * as Baumwandler from "../../resources/importSamples/GRW/NSC/Baumwandler.resource";
import { foundryApi } from "module/api/foundryApi";
import SplittermondActor from "module/actor/actor";
import { actorCreator, itemCreator } from "module/data/EntityCreator";
import * as Cara_Aeternia from "../../resources/importSamples/Hexenkönigin/Cara_Aeternia.json";
import { CharacterDataModel } from "module/actor/dataModel/CharacterDataModel";
import SplittermondMasteryItem from "module/item/mastery";
import { MasteryDataModel } from "module/item/dataModel/MasteryDataModel";
import SplittermondSpellItem from "module/item/spell";
import SplittermondSpellSheet from "module/item/sheets/spell-sheet";
import { SpellDataModel } from "module/item/dataModel/SpellDataModel";
import { FoundryDialog } from "module/api/Application";
import SplittermondActorSheet from "module/actor/sheets/actor-sheet";
import { createItemFixture, createItemPackFixture, deleteTestMessages, withActor } from "../fixtures";
import { closeSheetsAfterTest } from "../cleanup";
import type { FoundryChatMessage } from "module/api/ChatMessage";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import { passesEventually } from "../../util";
import { Modifier } from "module/activeEffect";
import { parseModifiers } from "module/modifiers/parsing";
import { buildScalarEffectData } from "module/activeEffect/effectBuilder";
import { of } from "module/modifiers/expressions/scalar";
import { modifiers } from "module/config/modifiers";
import type { DamageMessage } from "module/util/chat/damageChatMessage/DamageMessage";
import type SplittermondWeaponItem from "module/item/weapon";

declare const Actor: any;
declare var Dialog: any;
declare const foundry: any;

export function actorTest(context: QuenchBatchContext) {
    const { it, expect, afterEach, beforeEach, describe } = context;

    describe("Actor import", () => {
        const sandbox = sinon.createSandbox();
        let actorsToDelete: string[] = [];
        beforeEach(() => (actorsToDelete = []));
        afterEach(async () => {
            sandbox.restore();
            await Actor.deleteDocuments(actorsToDelete);
        });

        it("can import an NSC via text import", async () => {
            sandbox.stub(ItemImporter, "_folderDialog").returns(Promise.resolve(""));
            sandbox.stub(ItemImporter, "_skillDialog").returns(Promise.resolve("fightmagic"));
            const actorSpy = sandbox.stub(foundryApi, "createActor");
            let actor: Actor = sandbox.createStubInstance(SplittermondActor);
            actorSpy.callsFake(async (data) => {
                actor = await Actor.create(data);
                actorsToDelete.push(actor.id);
                return Promise.resolve(actor);
            });

            const probe = sandbox.createStubInstance(ClipboardEvent);
            sandbox.stub(probe, "clipboardData").get(() => ({ getData: () => Baumwandler.input }));
            await ItemImporter.pasteEventhandler(probe);

            expect(actor.system.biography).to.deep.contain(Baumwandler.expected.system.biography);
            expect(actor.system.attributes).to.deep.contain(Baumwandler.expected.system.attributes);
            expect(actor.system.derivedAttributes).to.deep.contain(Baumwandler.expected.system.derivedAttributes);
            expect(actor.system.skills).to.deep.contain(Baumwandler.expected.system.skills);
            expect(actor.system.type).to.deep.contain(Baumwandler.expected.system.type);
            expect(actor.system.currency).to.deep.contain(Baumwandler.expected.system.currency);
            expect("img" in actor && actor.img).to.equal("icons/svg/mystery-man.svg");
        });

        it("can import an actor via a json import", async () => {
            const actor = await actorCreator.createCharacter({ type: "character", name: "Cara Aeternia", system: {} });
            actorsToDelete.push(actor.id);

            await actor.importFromJSON(JSON.stringify(Cara_Aeternia), false);
            const system = actor.system as CharacterDataModel;

            const expectedAttributes = Cara_Aeternia.attributes.reduce(
                (acc: Record<string, number>, a) => ({
                    ...acc,
                    [a.id]: a.value,
                }),
                {}
            );
            expect(system.attributes.charisma.initial + system.attributes.charisma.advances, "Comparing AUS").to.equal(
                expectedAttributes.CHARISMA
            );
            expect(system.attributes.agility.initial + system.attributes.agility.advances, "Comparing BEW").to.equal(
                expectedAttributes.AGILITY
            );
            expect(
                system.attributes.intuition.initial + system.attributes.intuition.advances,
                "Comparing INT"
            ).to.equal(expectedAttributes.INTUITION);
            expect(
                system.attributes.constitution.initial + system.attributes.constitution.advances,
                "Comparing KON"
            ).to.equal(expectedAttributes.CONSTITUTION);
            expect(system.attributes.mystic.initial + system.attributes.mystic.advances, "Comparing MYS").to.equal(
                expectedAttributes.MYSTIC
            );
            expect(system.attributes.strength.initial + system.attributes.strength.advances, "Comparing STÄ").to.equal(
                expectedAttributes.STRENGTH
            );
            expect(system.attributes.mind.initial + system.attributes.mind.advances, "Comparing VER").to.equal(
                expectedAttributes.MIND
            );
            expect(
                system.attributes.willpower.initial + system.attributes.willpower.advances,
                "Comparing WIL"
            ).to.equal(expectedAttributes.WILLPOWER);

            // Test skills
            const expectedSkills = Cara_Aeternia.skills.reduce(
                (acc: Record<string, number>, s) => ({
                    ...acc,
                    [s.id]: s.points,
                }),
                {}
            );
            expect(system.skills.melee.points, "Comparing melee").to.equal(expectedSkills.melee);
            expect(system.skills.slashing.points, "Comparing slashing").to.equal(expectedSkills.slashing);
            expect(system.skills.chains.points, "Comparing chains").to.equal(expectedSkills.chains);
            expect(system.skills.blades.points, "Comparing blades").to.equal(expectedSkills.blades);
            expect(system.skills.longrange.points, "Comparing longrange").to.equal(expectedSkills.longrange);
            expect(system.skills.staffs.points, "Comparing staffs").to.equal(expectedSkills.staffs);
            expect(system.skills.throwing.points, "Comparing throwing").to.equal(expectedSkills.throwing);
            expect(system.skills.acrobatics.points, "Comparing acrobatics").to.equal(expectedSkills.acrobatics);
            expect(system.skills.alchemy.points, "Comparing alchemy").to.equal(expectedSkills.alchemy);
            expect(system.skills.leadership.points, "Comparing leadership").to.equal(expectedSkills.leadership);
            expect(system.skills.arcanelore.points, "Comparing arcanelore").to.equal(expectedSkills.arcanelore);
            expect(system.skills.athletics.points, "Comparing athletics").to.equal(expectedSkills.athletics);
            expect(system.skills.performance.points, "Comparing performance").to.equal(expectedSkills.performance);
            expect(system.skills.diplomacy.points, "Comparing diplomacy").to.equal(expectedSkills.diplomacy);
            expect(system.skills.clscraft.points, "Comparing clscraft").to.equal(expectedSkills.clscraft);
            expect(system.skills.empathy.points, "Comparing empathy").to.equal(expectedSkills.empathy);
            expect(system.skills.determination.points, "Comparing determination").to.equal(
                expectedSkills.determination
            );
            expect(system.skills.dexterity.points, "Comparing dexterity").to.equal(expectedSkills.dexterity);
            expect(system.skills.history.points, "Comparing history").to.equal(expectedSkills.history);
            expect(system.skills.craftmanship.points, "Comparing craftmanship").to.equal(expectedSkills.craftmanship);
            expect(system.skills.heal.points, "Comparing heal").to.equal(expectedSkills.heal);
            expect(system.skills.stealth.points, "Comparing stealth").to.equal(expectedSkills.stealth);
            expect(system.skills.hunting.points, "Comparing hunting").to.equal(expectedSkills.hunting);
            expect(system.skills.countrylore.points, "Comparing countrylore").to.equal(expectedSkills.countrylore);
            expect(system.skills.nature.points, "Comparing nature").to.equal(expectedSkills.nature);
            expect(system.skills.eloquence.points, "Comparing eloquence").to.equal(expectedSkills.eloquence);
            expect(system.skills.locksntraps.points, "Comparing locksntraps").to.equal(expectedSkills.locksntraps);
            expect(system.skills.swim.points, "Comparing swim").to.equal(expectedSkills.swim);
            expect(system.skills.seafaring.points, "Comparing seafaring").to.equal(expectedSkills.seafaring);
            expect(system.skills.streetlore.points, "Comparing streetlore").to.equal(expectedSkills.streetlore);
            expect(system.skills.animals.points, "Comparing animals").to.equal(expectedSkills.animals);
            expect(system.skills.survival.points, "Comparing survival").to.equal(expectedSkills.survival);
            expect(system.skills.perception.points, "Comparing perception").to.equal(expectedSkills.perception);
            expect(system.skills.endurance.points, "Comparing endurance").to.equal(expectedSkills.endurance);
            expect(system.skills.antimagic.points, "Comparing antimagic").to.equal(expectedSkills.antimagic);
            expect(system.skills.controlmagic.points, "Comparing controlmagic").to.equal(expectedSkills.controlmagic);
            expect(system.skills.motionmagic.points, "Comparing motionmagic").to.equal(expectedSkills.motionmagic);
            expect(system.skills.insightmagic.points, "Comparing insightmagic").to.equal(expectedSkills.insightmagic);
            expect(system.skills.stonemagic.points, "Comparing stonemagic").to.equal(expectedSkills.stonemagic);
            expect(system.skills.firemagic.points, "Comparing firemagic").to.equal(expectedSkills.firemagic);
            expect(system.skills.healmagic.points, "Comparing healmagic").to.equal(expectedSkills.healmagic);
            expect(system.skills.illusionmagic.points, "Comparing illusionmagic").to.equal(
                expectedSkills.illusionmagic
            );
            expect(system.skills.combatmagic.points, "Comparing combatmagic").to.equal(expectedSkills.combatmagic);
            expect(system.skills.lightmagic.points, "Comparing lightmagic").to.equal(expectedSkills.lightmagic);
            expect(system.skills.naturemagic.points, "Comparing naturemagic").to.equal(expectedSkills.naturemagic);
            expect(system.skills.shadowmagic.points, "Comparing shadowmagic").to.equal(expectedSkills.shadowmagic);
            expect(system.skills.fatemagic.points, "Comparing fatemagic").to.equal(expectedSkills.fatemagic);
            expect(system.skills.protectionmagic.points, "Comparing protectionmagic").to.equal(
                expectedSkills.protectionmagic
            );
            expect(system.skills.enhancemagic.points, "Comparing enhancemagic").to.equal(expectedSkills.enhancemagic);
            expect(system.skills.deathmagic.points, "Comparing deathmagic").to.equal(expectedSkills.deathmagic);
            expect(system.skills.transformationmagic.points, "Comparing transformationmagic").to.equal(
                expectedSkills.transformationmagic
            );
            expect(system.skills.watermagic.points, "Comparing watermagic").to.equal(expectedSkills.watermagic);
            expect(system.skills.windmagic.points, "Comparing windmagic").to.equal(expectedSkills.windmagic);

            // Test items
            expect(actor.items.find((i) => i.type === "moonsign")?.name).to.equal("Omen des schwarzen Mondes");

            expect(actor.items.filter((i) => i.type === "spell").length, "Has number of spells").to.equal(25);
            expect(actor.items.find((i) => i.name === "Blenden")?.system, "Comparing 'Blenden' spell").to.deep.contain({
                costs: "4V1",
                difficulty: "KW",
                skill: "lightmagic",
                skillLevel: 1,
                range: "5m",
                enhancementCosts: "1 EG/+1V1",
                enhancementDescription: "Das Ziel erhält den Zustand Geblendet 2.",
            });

            expect(actor.items.filter((i) => i.type === "strength").length, "Has n strength items").to.equal(5);
            const splinterpointsStrength = actor.items.find((i) => i.name === "Zusätzliche Splitterpunkte");
            expect(splinterpointsStrength?.system, "Comparing strength 'Zusätzliche Splitterpunkte'").to.deep.contain({
                description:
                    "Das Schicksal ist dem Abenteurer in besonderem Maße gewogen. Er erhält 5 zusätzliche Sammelmünzen.",
                source: "GRW 74",
                quantity: 1,
            });
            const splinterpointsEffect = splinterpointsStrength?.effects.find((e) => e.type === "modifier");
            expect(splinterpointsStrength?.effects.filter((e) => e.type === "modifier")).to.have.length(1);
            expect(splinterpointsEffect, "strength carries an embedded modifier effect").to.exist;
            expect(splinterpointsEffect!.system.modifiers[0].path, "embedded effect targets splinterpoints").to.equal(
                "actor.splinterpoints"
            );

            expect(actor.items.filter((i) => i.type === "mastery").length, "Has n mastery items").to.equal(17);
            expect(
                actor.items.find((i) => i.name == "Scharfe Zunge")?.system,
                "Comparing mastery 'Scharfe Zunge'"
            ).to.deep.contain({
                description:
                    "Der Abenteurer ist für seine scharfe Zunge berühmt und berüchtigt. Er braucht keine Chilis beim Essen",
                source: "GRW 110",
                skill: "diplomacy",
                level: 2,
            });

            expect(actor.items.find((i) => i.name === "Dolch")?.system, "Comparing item 'Dolch'").to.deep.contain({
                damage: {
                    stringInput: "1W6+3",
                },
                damageType: "physical",
                costType: "V",
                range: 0,
                weaponSpeed: 5,
                skill: "blades",
                skillMod: 0,
                features: {
                    _document: null,
                    internalFeatureList: [{ name: "Wurffähig", value: 1 }],
                    triedToFindDocument: false,
                },
                attribute1: "agility",
                attribute2: "intuition",
                prepared: false,
                equipped: false,
                secondaryAttack: {
                    skill: "throwing",
                    skillMod: 0,
                    attribute1: "agility",
                    attribute2: "intuition",
                    damage: {
                        stringInput: "1W6+1",
                    },
                    damageType: "physical",
                    costType: "V",
                    range: 5,
                    weaponSpeed: 4,
                    minAttributes: "",
                    features: {
                        _document: null,
                        internalFeatureList: [
                            { name: "Improvisiert", value: 1 },
                            {
                                name: "Nahkampftauglich",
                                value: 1,
                            },
                        ],
                        triedToFindDocument: false,
                    },
                },
            });
        });
    });

    describe("Genesis spell imports", function () {
        this.timeout(5000);
        const complete = {
            ...Cara_Aeternia.spells.find((spell) => spell.id === "shadowarrow")!,
            name: "Quench Genesis Pfeil",
        };
        const partial = {
            ...complete,
            focus: "",
            castDuration: "",
            longDescription: "Export",
            castRange: "",
            spellDuration: "",
            enhancement: "",
            enhancementDescription: null,
            enhancementOptions: null,
        };
        const extra = { ...partial, school: "Arkane Kunde", schoolGrade: -1 };
        function source(...spells: (typeof complete | typeof partial)[]) {
            return JSON.stringify({
                ...Cara_Aeternia,
                skills: [],
                powers: [],
                resources: [],
                items: [],
                armors: [],
                shields: [],
                meleeWeapons: [],
                longRangeWeapons: [],
                spells,
                notes: "Notiz",
            });
        }

        const template = {
            type: "spell",
            name: complete.name,
            system: {
                skill: "lightmagic",
                skillLevel: 4,
                costs: "3V1",
                difficulty: "21",
                castDuration: { value: 5, unit: "T" },
                description: "<p>Bibliothek</p>",
                range: "15 m",
                damage: { stringInput: "2W6" },
                degreeOfSuccessOptions: { damage: true },
            },
        };
        const costsOnly = { type: "spell", name: complete.name, system: { costs: "4" } };
        const fireSpell = { ...template, system: { ...template.system, damageType: "fire", costType: "E" } };
        const placeholder = {
            ...partial,
            longDescription:
                "Du hast keine Lizenz beim Uhrwerk Verlag gekauft.\nKey: spell.shadowarrow.descr\nsiehe Grundregelwerk, S.242",
        };

        it(
            "fills gaps from a world spell without changing Arcane Lore or either exported grade",
            withActor(async (actor) => {
                await using library = await createItemFixture(template);
                const arcane = {
                    ...placeholder,
                    name: library.item.name.toLowerCase(),
                    school: "Arkane Kunde",
                    schoolGrade: 0,
                };

                await actor.importFromJSON(source(arcane, extra), false);

                const graded = actor.spells.find((s) => s.genesisSpell?.grade === 0)!;
                expect(graded.system.skill).to.equal("arcanelore");
                expect(graded.system.skillLevel).to.equal(0);
                expect(graded.system.description).to.include("Bibliothek");
                expect(graded.system.difficulty).to.equal(partial.difficulty);
                expect(graded.system.costs).to.equal(template.system.costs);
                expect(graded.name).to.equal(arcane.name);
                expect(graded.castDuration.value).to.equal(5);
                expect(graded.system.damage.stringInput).to.equal("2W6");
                expect(graded.system.degreeOfSuccessOptions.damage).to.equal(true);
                expect(graded.incomplete).to.equal(false);

                const relic = actor.spells.find((s) => s.genesisSpell?.grade === -1)!;
                expect(relic.system.skill).to.equal("arcanelore");
                expect(relic.system.skillLevel).to.equal(null);
                expect(relic.system.description).to.include("Export");
                expect(relic.importIssues).to.deep.equal(["invalidSkillLevel"]);
            })
        );

        it(
            "fills both schools from one compendium spell without changing their grades or manual edits",
            withActor(async (actor) => {
                const relicEntry = { ...extra, longDescription: placeholder.longDescription };
                await actor.importFromJSON(source(placeholder, relicEntry), true);
                expect(actor.spells).to.have.length(2);
                const spell = actor.spells.find((item) => item.system.skill === "shadowmagic")!;
                const relic = actor.spells.find((item) => item.system.skill === "arcanelore")!;
                await spell.update({ "system.costs": "4", "system.range": "1 m" });
                await using compendium = await createItemPackFixture();
                {
                    await using entry = await createItemFixture(template);
                    await compendium.pack.importDocument(entry.item);
                }
                await actor.importFromJSON(source(relicEntry, placeholder), true);

                expect(actor.spells.map((s) => s.id)).to.have.members([spell.id, relic.id]);
                expect(spell.system.skill).to.equal("shadowmagic");
                expect(spell.system.skillLevel).to.equal(2);
                expect(relic.system.skill).to.equal("arcanelore");
                expect(relic.system.skillLevel).to.equal(null);
                expect(relic.genesisSpell?.grade).to.equal(-1);
                expect(relic.system.description).to.include("Bibliothek");
                expect(relic.system.costs).to.equal(template.system.costs);
                expect(relic.importIssues).to.deep.equal(["invalidSkillLevel"]);
                const sheet = new SplittermondSpellSheet({ document: relic });
                await using _sheet = closeSheetsAfterTest(sheet);
                await sheet.render({ force: true });
                const warning = sheet.element.querySelector(".genesis-spell-warning")!;
                expect(warning.textContent).not.to.match(/Lizenz|licen[cs]e/i);
                expect(spell.system.costs).to.equal("4");
                expect(spell.system.range).to.equal("1 m");
                expect(spell.system.description).to.include("Bibliothek");
                expect(spell.castDuration.value).to.equal(5);
                expect(spell.incomplete).to.equal(false);
                expect(spell.degreeOfSuccessOptions.damage).to.equal(true);

                await actor.importFromJSON(source(complete), true);
                expect(spell.degreeOfSuccessOptions.damage).to.equal(true);
                expect(spell.degreeOfSuccessOptions.range).to.equal(false);
            })
        );

        it(
            "keeps the linked description when tied spells agree on the text but not the formatting",
            withActor(async (actor) => {
                const spell = (description: string) => ({ ...template, system: { ...template.system, description } });
                await using plain = await createItemFixture(spell("Gewährt 3 Punkte."));
                await using linked = await createItemFixture(
                    spell("<p>Gew&auml;hrt&nbsp;4 @UUID[Item.abc]{Punkte}.</p>")
                );

                await actor.importFromJSON(source(placeholder), false);
                expect(actor.spells[0].system.description).to.equal(placeholder.longDescription);

                await plain.item.update({ "system.description": "Gewährt 4 Punkte." });
                await actor.importFromJSON(source(placeholder), true);

                expect(actor.spells[0].system.description).to.include("@UUID[Item.abc]{Punkte}");
                await linked.item.update({ "system.description": "Anderer Text" });
                await actor.importFromJSON(source(placeholder), true);
                expect(actor.spells[0].system.description).to.include("@UUID[Item.abc]{Punkte}");
            })
        );

        it(
            "fills only agreed details of tied spells, ignores prefixes and prefers world spells to packs",
            withActor(async (actor) => {
                await using prefix = await createItemFixture({ ...template, name: template.name + " II" });
                await actor.importFromJSON(source(partial), true);
                expect(actor.spells[0].incomplete).to.equal(true);
                await using world = await createItemFixture(template);
                await using compendium = await createItemPackFixture();
                await prefix.item.update({
                    name: world.item.name,
                    "system.costs": "8",
                    "system.castDuration.value": 3,
                    "system.damageType": "fire",
                });
                await actor.importFromJSON(source(partial), true);
                expect(actor.spells[0].importIssues).to.deep.equal(["invalidFocusCosts", "missingDuration"]);
                expect(actor.spells[0].system.range).to.equal("15 m");
                expect(actor.spells[0].system.damage.stringInput).to.equal("2W6");
                expect(actor.spells[0].degreeOfSuccessOptions.damage).to.equal(true);

                await compendium.pack.importDocument(prefix.item);
                await prefix.item.update({ name: template.name + " II" });

                await actor.importFromJSON(source(partial), true);
                expect(actor.spells[0].system.costs).to.equal(template.system.costs);
                expect(actor.spells[0].system.description).to.include("Export");
            })
        );

        it(
            "fills only gaps in a world spell from a compatible pack and leaves world conflicts unresolved",
            withActor(async (actor) => {
                await using pack = await createItemPackFixture();
                {
                    await using entry = await createItemFixture(template);
                    await pack.pack.importDocument(entry.item);
                }
                const local = {
                    type: "spell",
                    name: complete.name,
                    system: { description: "<p>Welt</p>", range: "1 m", castDuration: { value: 1, unit: "T" } },
                };
                await using _world = await createItemFixture(local);
                await using _conflict = await createItemFixture({
                    ...local,
                    system: { ...local.system, range: "2 m" },
                });

                await actor.importFromJSON(
                    source(placeholder, { ...extra, longDescription: placeholder.longDescription }),
                    false
                );

                const spell = actor.spells.find((s) => s.system.skill === "shadowmagic")!;
                expect(spell.system).to.deep.include({ costs: "3V1", description: "<p>Welt</p>", skillLevel: 2 });
                expect(spell.system.range).not.to.be.ok;
                expect(spell.castDuration.value).to.equal(1);
                expect(spell.incomplete).to.equal(false);
                const relic = actor.spells.find((s) => s.system.skill === "arcanelore")!;
                expect(relic.system.costs).to.equal("3V1");
                expect(relic.importIssues).to.deep.equal(["invalidSkillLevel"]);
            })
        );

        it(
            "resolves same-name templates per Genesis ID before preferring world spells to compendium spells",
            withActor(async (actor) => {
                const entry = (id: string, costs: string) => ({
                    ...template,
                    system: { ...template.system, costs },
                    flags: { splittermond: { genesisSpell: { id } } },
                });
                await using compendium = await createItemPackFixture();
                for (const [id, costs] of [
                    ["both", "8"],
                    ["pack", "5"],
                ]) {
                    await using spell = await createItemFixture(entry(id, costs));
                    await compendium.pack.importDocument(spell.item);
                }
                await using _world = await createItemFixture(entry("world", "3"));
                await using _both = await createItemFixture(entry("both", "4"));

                await actor.importFromJSON(
                    source(...["world", "both", "pack"].map((id) => ({ ...partial, id }))),
                    true
                );

                const costs = Object.fromEntries(
                    actor.spells.map((spell) => [spell.genesisSpell?.id, spell.system.costs])
                );
                expect(costs).to.deep.equal({ world: "3", both: "4", pack: "5" });
            })
        );

        it(
            "ignores a conflicting Genesis ID and accepts a matching one-tick spell on update",
            withActor(async (actor) => {
                await using entry = await createItemFixture({
                    ...template,
                    flags: { splittermond: { genesisSpell: { id: "another" } } },
                });
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                expect(spell.system.costs).to.equal("");
                expect(spell.genesisSpell?.missingDuration).to.equal(true);

                await entry.item.update({
                    "flags.splittermond.-=genesisSpell": null,
                    "system.costs": "",
                    "system.castDuration.value": 1,
                });
                await actor.importFromJSON(source({ ...partial, focus: "4" }), true);
                expect(spell.importIssues).to.deep.equal([]);

                await entry.item.update({ "system.castDuration.value": 6 });
                await actor.importFromJSON(source(partial), true);
                expect(spell.castDuration.value).to.equal(1);
                expect(spell.incomplete).to.equal(false);
            })
        );

        it(
            "keeps separate school entries and blocks casting and tick costs until the missing values are entered",
            withActor(async (actor) => {
                await actor.importFromJSON(source(extra, partial), false);
                expect(actor.spells).to.have.length(2);
                const spell = actor.spells.find((s) => s.system.skill === "shadowmagic")!;
                const relic = actor.spells.find((s) => s.system.skill === "arcanelore")!;
                expect(relic.genesisSpell).to.include({ school: extra.school, grade: -1, value: extra.value });
                expect(spell.system.skillLevel).to.equal(2);
                expect(spell.costs).to.equal("");
                expect(spell.enoughFocus).to.equal(false);
                expect(await spell.roll({})).to.equal(false);
                const ticks = sinon.stub(actor, "addTicks").resolves();
                try {
                    await actor.preparedSpells.set(spell.id);
                    expect(ticks.called, "incomplete spell must not advance ticks").to.equal(false);
                    expect(actor.preparedSpells.preparedId).not.to.equal(spell.id);
                } finally {
                    ticks.restore();
                }

                const sheet = new SplittermondSpellSheet({ document: spell });
                await using _sheet = closeSheetsAfterTest(sheet);
                await sheet.render({ force: true });
                expect(sheet.element.querySelector(".genesis-spell-warning")?.textContent).to.include(partial.page);
                expect(sheet.element.querySelector(".genesis-spell-additional")).to.be.null;
                sheet.changeTab("properties", "primary");
                const field = (name: string) =>
                    sheet.element.querySelector<HTMLInputElement>(`[name="system.${name}"]`)!;
                const change = (name: string, value: string) => {
                    const input = field(name);
                    input.value = value;
                    input.dispatchEvent(new Event("change", { bubbles: true }));
                };
                expect(field("castDuration.innateDuration").value).to.equal("");
                change("costs", "3V1");
                await passesEventually(() => expect(spell.importIssues).to.deep.equal(["missingDuration"]));
                expect(spell.genesisSpell?.missingOptions).to.equal(true);
                expect(spell.degreeOfSuccessOptions.castDuration).to.equal(false);
                expect(field("castDuration.innateDuration").value).to.equal("");
                change("castDuration.innateDuration", "1T");
                await passesEventually(() => {
                    expect(spell.incomplete).to.equal(false);
                    expect(sheet.element.querySelector(".genesis-spell-warning")).to.equal(null);
                });
                expect(spell.costs).to.equal("3V1");
            })
        );

        it(
            "updates a separate relic in place when Genesis later also supplies the regular spell",
            withActor(async (actor) => {
                await actor.importFromJSON(source(extra), true);
                const [relic] = actor.spells;
                await relic.update({ "system.skillLevel": 3, "system.costType": null });
                await using entry = await createItemFixture(fireSpell);

                await actor.importFromJSON(source({ ...partial, name: entry.item.name }, extra), true);

                expect(relic.incomplete).to.equal(false);
                expect(relic.system.costs).to.equal(fireSpell.system.costs);
                expect(relic.system.damage.stringInput).to.equal("2W6");
                expect(relic.system.damageType).to.equal("fire");
                expect(relic.system.costType).to.equal(null);
                expect(relic.system.skill).to.equal("arcanelore");
                expect(relic.system.skillLevel).to.equal(3);
                expect(relic.genesisSpell?.grade).to.equal(-1);
                const regular = actor.spells.find((s) => s.system.skill === "shadowmagic")!;
                expect(regular.genesisSpell?.additional).to.equal(undefined);

                await actor.importFromJSON(source(extra, partial), true);

                expect(actor.spells.map((s) => s.id)).to.have.members([regular.id, relic.id]);
                expect(regular.genesisSpell?.additional).to.equal(undefined);
                expect(relic.system.skillLevel).to.equal(3);
            })
        );

        it(
            "keeps both schools on confirmed overwrite of a separate relic",
            withActor(async (actor) => {
                await actor.importFromJSON(source(extra), true);
                const prompt = sinon.stub(FoundryDialog, "prompt").resolves("overwrite");
                try {
                    await actor.importFromJSON(source(partial, extra), false);

                    expect(prompt.calledOnce).to.equal(true);
                    expect(actor.spells.map((s) => s.system.skill)).to.have.members(["shadowmagic", "arcanelore"]);
                    expect(actor.spells.find((s) => s.system.skill === "arcanelore")?.genesisSpell?.grade).to.equal(-1);
                } finally {
                    prompt.restore();
                }
            })
        );

        async function importPreviouslyLinkedSpell(actor: SplittermondActor) {
            await actor.importFromJSON(source(partial), true);
            const [regular] = actor.spells;
            await regular.update({
                "flags.splittermond.genesisSpell.additional": { school: extra.school, grade: -1, value: extra.value },
            });
            return regular;
        }

        it(
            "removes a previous school link when the relic becomes a separate spell",
            withActor(async (actor) => {
                const regular = await importPreviouslyLinkedSpell(actor);

                await actor.importFromJSON(source(partial, { ...extra, value: extra.value + 1 }), true);

                expect(actor.spells).to.have.length(2);
                expect(regular.genesisSpell?.additional).to.equal(undefined);
                const relic = actor.spells.find((s) => s.system.skill === "arcanelore")!;
                expect(relic.genesisSpell?.value).to.equal(extra.value + 1);
            })
        );

        it(
            "warns instead of choosing between separate relics for the same school",
            withActor(async (actor) => {
                await actor.importFromJSON(source(extra, { ...extra, value: extra.value + 1 }), true);
                const before = actor.spells.map((s) => s.toObject());
                const warnings = sinon.spy(foundryApi, "warnUser");
                try {
                    await actor.importFromJSON(source(partial, extra), true);

                    expect(warnings.calledWith("splittermond.genesisImport.ambiguousSpells")).to.equal(true);
                    expect(
                        actor.spells.filter((s) => s.system.skill === "arcanelore").map((s) => s.toObject())
                    ).to.deep.equal(before);
                } finally {
                    warnings.restore();
                }
            })
        );

        it(
            "keeps distinct Arcane Lore grades stable across reordered imports and a manual correction",
            withActor(async (actor) => {
                const graded = { ...extra, schoolGrade: 0, longDescription: "Eigener Zauber" };
                await actor.importFromJSON(source(graded), true);
                const [original] = actor.spells;
                await actor.importFromJSON(source(extra), true);
                expect(actor.spells).to.have.length(2);
                const relic = actor.spells.find((s) => s.id !== original.id)!;
                await relic.update({ "system.skillLevel": 3 });

                await actor.importFromJSON(source(extra, graded), true);
                await actor.importFromJSON(source(graded, extra), true);

                expect(actor.spells.map((s) => s.id)).to.have.members([original.id, relic.id]);
                expect(original.genesisSpell?.grade).to.equal(0);
                expect(relic.genesisSpell?.grade).to.equal(-1);
                expect(relic.system.skillLevel).to.equal(3);
            })
        );

        it(
            "warns and leaves ambiguous spell matches untouched instead of duplicating them",
            withActor(async (actor) => {
                await actor.importFromJSON(source(partial, { ...partial, longDescription: "Variante" }), true);
                const before = actor.spells.map((s) => s.toObject());
                const warnings = sinon.spy(foundryApi, "warnUser");
                try {
                    await actor.importFromJSON(source(complete), true);

                    expect(actor.spells.map((s) => s.toObject())).to.deep.equal(before);
                    expect(warnings.calledWith("splittermond.genesisImport.ambiguousSpells")).to.equal(true);
                } finally {
                    warnings.restore();
                }
            })
        );

        it(
            "rejects a mistyped duration without making the previous value replaceable on update",
            withActor(async (actor) => {
                await actor.importFromJSON(source(complete), true);
                const [spell] = actor.spells;
                const sheet = new SplittermondSpellSheet({ document: spell });
                const warning = sinon.spy(foundryApi, "warnUser");
                try {
                    await using _sheet = closeSheetsAfterTest(sheet);
                    await sheet.render({ force: true });
                    sheet.changeTab("properties", "primary");
                    const input = sheet.element.querySelector<HTMLInputElement>(
                        '[name="system.castDuration.innateDuration"]'
                    )!;
                    input.value = "7 TT";
                    input.dispatchEvent(new Event("change", { bubbles: true }));
                    await passesEventually(() =>
                        expect(warning.calledOnceWith("splittermond.message.castDurationParsingFailure")).to.equal(true)
                    );
                    expect(input.value).to.equal("7 TT");
                    expect(sheet.rendered).to.equal(true);
                } finally {
                    warning.restore();
                }
                expect(spell.incomplete).to.equal(false);

                await using entry = await createItemFixture(template);
                await actor.importFromJSON(source({ ...partial, name: entry.item.name }), true);
                expect(spell.castDuration.value).to.equal(7);
            })
        );

        it(
            "keeps a duration supplied by a direct item update",
            withActor(async (actor) => {
                await actor.importFromJSON(source({ ...complete, castDuration: "" }), true);
                const [spell] = actor.spells;
                await spell.update({ "system.castDuration.value": 6 });
                expect(spell.incomplete).to.equal(false);

                await using entry = await createItemFixture(template);
                await actor.importFromJSON(source({ ...partial, name: entry.item.name }), true);

                expect(spell.castDuration.value).to.equal(6);
            })
        );

        it(
            "uses a single tick and the sole release option from a compendium spell",
            withActor(async (actor) => {
                await using pack = await createItemPackFixture();
                {
                    await using entry = await createItemFixture(costsOnly);
                    await pack.pack.importDocument(entry.item);
                }
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                expect(spell.system.costs).to.equal("4");
                expect(spell.incomplete).to.equal(false);
                expect(spell.castDuration.value).to.equal(1);
                expect(spell.degreeOfSuccessOptions.castDuration).to.equal(true);
            })
        );

        it(
            "ignores a template explicitly marked as missing its duration",
            withActor(async (actor) => {
                await using entry = await createItemFixture({
                    ...costsOnly,
                    flags: { splittermond: { genesisSpell: { id: complete.id, grade: 1, missingDuration: true } } },
                });

                await actor.importFromJSON(source({ ...partial, name: entry.item.name }), true);

                expect(actor.spells[0].importIssues).to.deep.equal(["invalidFocusCosts", "missingDuration"]);
                expect(actor.spells[0].degreeOfSuccessOptions.castDuration).to.equal(false);
            })
        );

        it(
            "keeps the imported tick and does not reactivate disabled options on update",
            withActor(async (actor) => {
                await using entry = await createItemFixture(costsOnly);
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                expect(spell.system.costs).to.equal("4");
                expect(spell.importIssues).to.deep.equal([]);
                await spell.update({ "system.degreeOfSuccessOptions.castDuration": false });

                await actor.importFromJSON(
                    source({ ...complete, castDuration: "1T", enhancementOptions: "Auslösezeit" }),
                    true
                );
                await entry.item.update({ "system.castDuration.value": 6 });
                await actor.importFromJSON(source(partial), true);

                expect(spell.incomplete).to.equal(false);
                expect(spell.castDuration.value).to.equal(1);
                expect(spell.system.degreeOfSuccessOptions.castDuration).to.equal(false);
            })
        );

        it(
            "keeps legacy casting time, options and damage types on partial updates with and without a library spell",
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "spell",
                        name: complete.name,
                        system: {
                            skill: "shadowmagic",
                            skillLevel: 2,
                            costs: "4",
                            castDuration: { value: 1, unit: "T" },
                            degreeOfSuccessOptions: { castDuration: false },
                        },
                    },
                ]);
                const [spell] = actor.spells;

                await actor.importFromJSON(source(partial), true);
                expect(spell.incomplete).to.equal(false);
                expect(spell.castDuration.value).to.equal(1);

                await using entry = await createItemFixture(fireSpell);
                await actor.importFromJSON(source({ ...partial, name: entry.item.name }), true);
                expect(spell.castDuration.value).to.equal(1);
                expect(Object.values(spell.degreeOfSuccessOptions)).not.to.include(true);
                expect(spell.system.damageType).to.equal("physical");
                expect(spell.system.costType).to.equal("V");
            })
        );

        it(
            "waits for options when the library spell also lacks them",
            withActor(async (actor) => {
                await using entry = await createItemFixture({
                    ...template,
                    system: { ...template.system, degreeOfSuccessOptions: { castDuration: false } },
                    flags: { splittermond: { genesisSpell: { id: complete.id, missingOptions: true } } },
                });
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                expect(spell.incomplete).to.equal(false);

                await entry.item.update({ "system.degreeOfSuccessOptions.damage": true });
                await actor.importFromJSON(source(partial), true);

                expect(spell.degreeOfSuccessOptions.damage).to.equal(true);
            })
        );

        it(
            "respects a manual choice to turn every option off before the missing options arrive",
            withActor(async (actor) => {
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                {
                    const sheet = new SplittermondSpellSheet({ document: spell });
                    await using _sheet = closeSheetsAfterTest(sheet);
                    await sheet.render({ force: true });
                    sheet.changeTab("properties", "primary");
                    const range = () =>
                        sheet.element.querySelector<HTMLInputElement>('[name="system.degreeOfSuccessOptions.range"]')!;
                    range().click();
                    await passesEventually(() => expect(spell.degreeOfSuccessOptions.range).to.equal(true));
                    range().click();
                    await passesEventually(() => expect(spell.degreeOfSuccessOptions.range).to.equal(false));
                }

                await actor.importFromJSON(source(complete), true);

                expect(Object.values(spell.degreeOfSuccessOptions)).not.to.include(true);
            })
        );

        it(
            "fills empty costs on a legacy spell without replacing its known duration",
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "spell",
                        name: complete.name,
                        system: {
                            skill: "shadowmagic",
                            skillLevel: 2,
                            costs: "",
                            castDuration: { value: 6, unit: "T" },
                        },
                    },
                ]);

                await actor.importFromJSON(source({ ...partial, focus: "3V1" }), true);

                expect(actor.spells).to.have.length(1);
                expect(actor.spells[0].system.costs).to.equal("3V1");
                expect(actor.spells[0].castDuration.value).to.equal(6);
                expect(actor.spells[0].incomplete).to.equal(false);
            })
        );

        it(
            "labels a retained extra school until Genesis supplies it again",
            withActor(async (actor) => {
                const spell = await importPreviouslyLinkedSpell(actor);
                const warnings = sinon.spy(foundryApi, "warnUser");
                try {
                    await actor.importFromJSON(source(complete), true);
                    expect(spell.genesisSpell?.additional).to.include({
                        school: extra.school,
                        grade: -1,
                        retained: true,
                    });
                    expect(
                        warnings.calledWith("splittermond.genesisImport.retainedSchools", {
                            linked: "1",
                        })
                    ).to.equal(true);
                    await actor.importFromJSON(source(partial, extra), true);
                    expect(spell.genesisSpell?.additional).to.equal(undefined);
                    expect(actor.spells.map((s) => s.system.skill)).to.have.members(["shadowmagic", "arcanelore"]);
                } finally {
                    warnings.restore();
                }
            })
        );

        it(
            "drops a previous additional assignment only after a confirmed overwrite",
            withActor(async (actor) => {
                await importPreviouslyLinkedSpell(actor);
                const prompt = sinon.stub(FoundryDialog, "prompt").resolves("overwrite");
                try {
                    await actor.importFromJSON(source(complete), false);
                    expect(prompt.calledOnce).to.equal(true);
                    expect(actor.spells[0].genesisSpell?.additional).to.equal(undefined);
                } finally {
                    prompt.restore();
                }
            })
        );

        it(
            "keeps manual spell details and separate schools on repeated incomplete updates",
            withActor(async (actor) => {
                const other = { ...partial, school: "Lichtmagie", schoolGrade: 0, value: partial.value + 1 };
                await actor.importFromJSON(source(complete, other), true);
                const spell = actor.spells.find((s) => s.system.skillLevel === 2)!;
                await spell.update({ "system.description": "<p>Handarbeit</p>", "system.costs": "4" });
                await actor.importFromJSON(source(other, partial, extra), true);
                expect(actor.spells).to.have.length(3);
                expect(actor.spells.find((s) => s.system.skill === "lightmagic")?.system.skillLevel).to.equal(0);
                expect(spell.incomplete).to.equal(false);
                expect(spell.system.costs).to.equal("4");
                expect(spell.system.description).to.include("Handarbeit");
                expect(actor.spells.find((s) => s.system.skill === "arcanelore")?.genesisSpell?.grade).to.equal(-1);
            })
        );

        it(
            "keeps the matched spell's Genesis ID for template selection and later updates after a rename",
            withActor(async (actor) => {
                const arcane = { ...partial, school: "Arkane Kunde", schoolGrade: 0 };
                await actor.importFromJSON(source(arcane), true);
                const [spell] = actor.spells;
                await using compendium = await createItemPackFixture();
                await using world = await createItemFixture({
                    ...template,
                    flags: { splittermond: { genesisSpell: { id: arcane.id } } },
                });
                await compendium.pack.importDocument(world.item);
                await world.item.update({ "flags.splittermond.genesisSpell.id": "other", "system.costs": "9" });

                await actor.importFromJSON(source({ ...arcane, id: "" }), true);

                expect(spell.system.costs).to.equal(template.system.costs);
                expect(spell.genesisSpell?.id).to.equal(arcane.id);
                await spell.update({ name: "Mein Relikt" });
                await actor.importFromJSON(source(arcane), true);
                expect(actor.spells.map((item) => item.id)).to.deep.equal([spell.id]);
                expect(spell.name).to.equal("Mein Relikt");
            })
        );

        it(
            "matches an older item by name and school without overwriting a different Genesis ID",
            withActor(async (actor) => {
                const [existing] = await actor.createEmbeddedDocuments("Item", [
                    { type: "spell", name: complete.name, system: { skill: "shadowmagic", costs: "2", skillLevel: 2 } },
                ]);
                await actor.importFromJSON(source(partial), true);
                await actor.importFromJSON(source({ ...partial, id: "other" }), true);

                expect(actor.spells).to.have.length(2);
                const saved = actor.spells.find((s) => s.id === existing.id)!;
                expect(saved.genesisSpell?.id).to.equal(complete.id);
                expect(saved.system.costs).to.equal("2");
                expect(actor.spells.find((s) => s.id !== existing.id)?.genesisSpell?.id).to.equal("other");
            })
        );

        it(
            "keeps an unmatched negative grade unplayable after a native export and reimport",
            withActor(async (actor) => {
                await actor.importFromJSON(source({ ...complete, school: "Arkane Kunde", schoolGrade: -1 }), true);
                const json = JSON.stringify(actor.toObject());
                await actor.importFromJSON(json);
                const [spell] = actor.spells;
                expect(spell.genesisSpell?.grade).to.equal(-1);
                expect(spell.system.skillLevel).to.equal(null);
                expect(spell.importIssues).to.deep.equal(["invalidSkillLevel"]);
            })
        );

        it(
            "fills missing duration, focus and options in place on a full update",
            withActor(async (actor) => {
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                await actor.importFromJSON(source(complete), true);
                expect(actor.spells.map((s) => s.id)).to.deep.equal([spell.id]);
                expect(spell.incomplete).to.equal(false);
                expect(spell.system.costs).to.equal(complete.focus);
                expect(spell.castDuration.value).to.equal(7);
                expect(spell.degreeOfSuccessOptions).to.include({
                    castDuration: true,
                    consumedFocus: true,
                    exhaustedFocus: true,
                    range: true,
                });
            })
        );

        it(
            "uses template damage types for matching dice and keeps subsequent manual choices",
            withActor(async (actor) => {
                await using entry = await createItemFixture(fireSpell);
                const spellData = { ...complete, name: entry.item.name, longDescription: "2d6 Schaden" };

                await actor.importFromJSON(source(spellData), true);

                const [spell] = actor.spells;
                expect(spell.system.damage.stringInput).to.equal("2d6");
                expect(spell.system.damageType).to.equal("fire");
                expect(spell.system.costType).to.equal("E");

                await spell.update({ "system.damageType": "physical", "system.costType": "V" });
                await actor.importFromJSON(source(spellData), true);
                expect(spell.system.damageType).to.equal("physical");
                expect(spell.system.costType).to.equal("V");
            })
        );

        it(
            "fills both damage types when the first dice and matching template arrive together on update",
            withActor(async (actor) => {
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                await using entry = await createItemFixture(fireSpell);

                await actor.importFromJSON(
                    source({ ...complete, name: entry.item.name, longDescription: "2d6 Schaden" }),
                    true
                );

                expect(spell.system.damage.stringInput).to.equal("2d6");
                expect(spell.system.damageType).to.equal("fire");
                expect(spell.system.costType).to.equal("E");
            })
        );

        it(
            "keeps explicit defaults when a template supplies the first damage formula",
            withActor(async (actor) => {
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                await spell.update({ "system.damageType": "fire", "system.costType": "E" });
                await spell.update({ "system.damageType": "physical", "system.costType": "V" });
                await using entry = await createItemFixture(fireSpell);

                await actor.importFromJSON(source({ ...partial, name: entry.item.name }), true);

                expect(spell.system.damage.stringInput).to.equal("2W6");
                expect(spell.system.damageType).to.equal("physical");
                expect(spell.system.costType).to.equal("V");
            })
        );

        it(
            "keeps a damage type cleared on the sheet while filling the untouched damage category",
            withActor(async (actor) => {
                await actor.importFromJSON(source(partial), true);
                const [spell] = actor.spells;
                {
                    const sheet = new SplittermondSpellSheet({ document: spell });
                    await using _sheet = closeSheetsAfterTest(sheet);
                    await sheet.render({ force: true });
                    sheet.changeTab("properties", "primary");
                    const field = sheet.element.querySelector<HTMLSelectElement>('[name="system.damageType"]')!;
                    field.value = "null";
                    field.dispatchEvent(new Event("change", { bubbles: true }));
                    await passesEventually(() => expect(spell.system.damageType).to.equal(null));
                }
                await actor.importFromJSON(source(partial), true);
                await using entry = await createItemFixture(fireSpell);

                await actor.importFromJSON(source({ ...partial, name: entry.item.name }), true);

                expect(spell.system.damageType).to.equal(null);
                expect(spell.system.costType).to.equal("E");
            })
        );

        it(
            "ignores template damage types when the dice disagree",
            withActor(async (actor) => {
                await using entry = await createItemFixture(fireSpell);

                await actor.importFromJSON(
                    source({ ...complete, name: entry.item.name, longDescription: "3W6 Schaden" }),
                    true
                );

                const [spell] = actor.spells;
                expect(spell.system.damage.stringInput).to.equal("3W6");
                expect(spell.system.damageType).to.equal("physical");
                expect(spell.system.costType).to.equal("V");
            })
        );

        it(
            "warns before overwriting active options missing from an otherwise complete export",
            withActor(async (actor) => {
                await actor.importFromJSON(source(complete), true);
                const prompt = sinon.stub(FoundryDialog, "prompt").resolves("cancel");
                try {
                    await actor.importFromJSON(source({ ...complete, enhancementOptions: "" }), false);

                    expect(prompt.calledOnce).to.equal(true);
                    expect(prompt.firstCall.args[0].content).to.equal(
                        foundryApi.localize("splittermond.genesisImport.overwriteWarning")
                    );
                    expect(actor.spells[0].degreeOfSuccessOptions.range).to.equal(true);
                } finally {
                    prompt.restore();
                }
            })
        );

        it(
            "leaves the entire character untouched when cancelling a lossy overwrite",
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [{ type: "spell", name: "Manual" }]);
                const before = actor.toObject();
                const prompt = sinon.stub(FoundryDialog, "prompt").resolves("cancel");
                try {
                    await actor.importFromJSON(source(partial), false);
                    expect(prompt.calledOnce, "overwriting would remove a spell").to.equal(true);
                    expect(actor.toObject()).to.deep.equal(before);
                } finally {
                    prompt.restore();
                }
            })
        );
    });

    describe("Actor JSON imports", () => {
        const mastery = {
            name: "Quench Fokuskontrolle",
            id: "focuscontrol",
            level: 1,
            specialization: false,
            longDescription:
                "Du hast keine Lizenz beim Uhrwerk Verlag gekauft.\nKey: mastership.focuscontrol.desc\nsiehe Grundregelwerk, S.200",
        };
        const strength = {
            name: "Quench Robust",
            id: "sturdy",
            count: 2,
            longDescription:
                "Du hast keine Lizenz beim Uhrwerk Verlag gekauft.\nKey: power.sturdy.desc\nsiehe Grundregelwerk, S.73",
        };
        const character = {
            ...Cara_Aeternia,
            spells: [],
            powers: [strength],
            skills: ["shadowmagic", "watermagic"].map((id) => ({ id, points: 6, masterships: [mastery] })),
        };

        it(
            "uses default strength and mastery properties when no template matches",
            withActor(async (actor) => {
                const data = {
                    ...character,
                    powers: [{ ...strength, name: `${actor.id} Strength` }],
                    skills: [{ ...character.skills[0], masterships: [{ ...mastery, name: `${actor.id} Mastery` }] }],
                };

                await actor.importFromJSON(JSON.stringify(data), false);

                expect(actor.items.find((item) => item.type === "strength")?.system).to.deep.include({
                    level: 1,
                    quantity: 2,
                    modifier: "",
                    multiSelectable: false,
                    onCreationOnly: false,
                    origin: "",
                });
                expect(actor.items.find((item) => item.type === "mastery")?.system).to.deep.include({
                    modifier: "",
                    availableIn: "",
                    isGrandmaster: false,
                    isManeuver: false,
                });
            })
        );

        it(
            "keeps deliberately reset strength properties even while the description is still a fallback",
            withActor(async (actor) => {
                const data = JSON.stringify({
                    ...character,
                    skills: [],
                    powers: [{ ...strength, shortDescription: "Kurz" }],
                });
                await using entry = await createItemFixture({
                    name: strength.name,
                    type: "strength",
                    system: { level: 2, multiSelectable: true, onCreationOnly: true, source: "ABC 4" },
                });
                await actor.importFromJSON(data, false);
                const power = actor.items.find((i) => i.type === "strength")!;
                expect(power.system).to.deep.include({
                    level: 2,
                    multiSelectable: true,
                    onCreationOnly: true,
                    description: "Kurz",
                    source: "ABC 4",
                });
                await power.update({
                    "system.level": 1,
                    "system.multiSelectable": false,
                    "system.onCreationOnly": false,
                    "system.source": "",
                });

                await actor.importFromJSON(data, true);

                expect(power.system).to.deep.include({ level: 1, multiSelectable: false, onCreationOnly: false });
                expect(power.system).to.have.property("source", "");
                await entry.item.update({ "system.description": "<p>Lang</p>", "system.origin": "Vorlage" });
                await actor.importFromJSON(data, true);
                expect(power.system).to.deep.include({
                    description: "<p>Lang</p>",
                    origin: "Vorlage",
                    level: 1,
                    multiSelectable: false,
                });
            })
        );

        it(
            "fills late properties independently of full Genesis text and upgrades generated specialization text",
            withActor(async (actor) => {
                const emphasis = {
                    ...mastery,
                    name: "Quench Thema 1",
                    id: "topic",
                    specialization: true,
                    longDescription: null,
                };
                const data = JSON.stringify({
                    ...character,
                    powers: [{ ...strength, longDescription: "Lang", page: "ABC 3" }],
                    skills: [
                        {
                            id: "nature",
                            points: 6,
                            masterships: [emphasis, { ...mastery, longDescription: "Lang", page: "ABC 4" }],
                        },
                    ],
                });
                await actor.importFromJSON(data, true);
                const focus = actor.items.find((i) => i.name === emphasis.name)!;
                expect(focus.system).to.have.property("description", foundryApi.localize("splittermond.emphasis"));
                await using _topic = await createItemFixture({
                    type: "mastery",
                    name: emphasis.name,
                    system: { skill: "nature", description: "Details" },
                });
                await using _power = await createItemFixture({
                    type: "strength",
                    name: strength.name,
                    system: { level: 2, description: "Vorlage" },
                });
                await using _mastery = await createItemFixture({
                    type: "mastery",
                    name: mastery.name,
                    system: { skill: "nature", isManeuver: true },
                });

                await actor.importFromJSON(data, true);

                expect(focus.system).to.deep.include({
                    description: "Details",
                    modifier: 'nature emphasis="Quench Thema" +1',
                });
                expect(actor.items.find((i) => i.type === "strength")!.system).to.deep.include({
                    description: "Lang",
                    level: 2,
                });
                const maneuver = actor.items.find((i) => i.name === mastery.name)!;
                expect(maneuver.system).to.deep.include({ description: "Lang", isManeuver: true });
                await maneuver.update({ "system.isManeuver": false });
                await focus.update({ "system.description": "Notiz" });
                await actor.importFromJSON(data, true);
                expect(maneuver.system).to.have.property("isManeuver", false);
                expect(focus.system).to.have.property("description", "Notiz");
            })
        );

        it(
            "completes partial world traits from a pack without replacing world values or duplicating effects",
            withActor(async (actor) => {
                await using pack = await createItemPackFixture();
                {
                    await using power = await createItemFixture({
                        name: strength.name + " (2)",
                        type: "strength",
                        system: { description: "<p>Lang</p>", source: "Pack", level: 2, multiSelectable: true },
                    });
                    await pack.pack.importDocument(power.item);
                    await using entry = await createItemFixture({
                        name: mastery.name,
                        type: "mastery",
                        system: { skill: "watermagic", isManeuver: true, description: "Pack" },
                    });
                    await entry.item.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Wasser", type: "modifier", transfer: true },
                    ]);
                    await pack.pack.importDocument(entry.item);
                }
                await using _power = await createItemFixture({
                    type: "strength",
                    name: strength.name,
                    system: { source: "Welt" },
                });
                await using _mastery = await createItemFixture({
                    type: "mastery",
                    name: mastery.name,
                    system: { description: "Welt" },
                });
                const data = JSON.stringify(character);

                await actor.importFromJSON(data, true);
                await actor.importFromJSON(data, true);

                const power = actor.items.find((i) => i.type === "strength")!;
                expect(power.system).to.deep.include({
                    source: "Welt",
                    description: "<p>Lang</p>",
                    level: 2,
                    multiSelectable: true,
                    quantity: 2,
                });
                const water = actor.items.find(
                    (i) => i.system instanceof MasteryDataModel && i.system.skill === "watermagic"
                )!;
                const shadow = actor.items.find(
                    (i) => i.system instanceof MasteryDataModel && i.system.skill === "shadowmagic"
                )!;
                expect(water.system).to.deep.include({ description: "Welt", isManeuver: true });
                expect(water.effects.map((effect) => effect.name)).to.deep.equal(["Wasser"]);
                expect(shadow.system).to.deep.include({ description: "Welt", isManeuver: false });
                expect(shadow.effects.size).to.equal(0);
            })
        );

        it(
            "upgrades the recorded fallback when a later export omits the short text, preserving edits",
            withActor(async (actor) => {
                const initial = { ...mastery, shortDescription: "Kurz" };
                const data = (entry: typeof mastery) =>
                    JSON.stringify({
                        ...character,
                        powers: [],
                        skills: character.skills.map((skill) => ({ ...skill, masterships: [entry] })),
                    });
                await actor.importFromJSON(data(initial), false);
                const [unchanged, edited] = actor.items.filter((i) => i.type === "mastery");
                expect(unchanged.system).to.have.property("description", "Kurz");
                await edited.update({ "system.description": "Notiz" });

                await actor.importFromJSON(data({ ...mastery, longDescription: "Volltext" }), true);

                expect(unchanged.system).to.have.property("description", "Volltext");
                expect(edited.system).to.have.property("description", "Notiz");
                await actor.importFromJSON(data(initial), true);
                expect(unchanged.system).to.have.property("description", "Volltext");
            })
        );

        it(
            "keeps a removed template modifier cleared on subsequent imports",
            withActor(async (actor) => {
                const power = { ...strength, id: "custom", longDescription: "Text", count: 1 };
                const data = JSON.stringify({ ...character, powers: [power], skills: [] });
                await using _template = await createItemFixture({
                    name: strength.name,
                    type: "strength",
                    system: { modifier: "nature +1" },
                });
                const bonus = () =>
                    actor.modifier.getForId("nature").getModifiers().asProperty().summed().calculateSync();
                await actor.importFromJSON(data, false);
                const item = actor.items.find((i) => i.type === "strength")!;
                expect(bonus()).to.equal(1);
                await item.update({ "system.modifier": "" });
                expect(bonus()).to.equal(0);

                await actor.importFromJSON(data, true);

                expect(item.system).to.have.property("modifier", "");
                expect(bonus()).to.equal(0);
            })
        );

        it(
            "keeps a disabled template effect disabled and respects its subsequent deletion",
            withActor(async (actor) => {
                const data = JSON.stringify({ ...character, powers: [], skills: [character.skills[0]] });
                await actor.importFromJSON(data, true);
                const item = actor.items.find((i) => i.type === "mastery")!;
                await using entry = await createItemFixture({
                    name: mastery.name,
                    type: "mastery",
                    system: { skill: character.skills[0].id },
                });
                await entry.item.createEmbeddedDocuments("ActiveEffect", [
                    { name: "Test", type: "modifier", transfer: true },
                ]);
                await actor.importFromJSON(data, true);
                const [effect] = item.effects.contents;
                await effect.update({ disabled: true });
                await actor.importFromJSON(data, true);
                expect(item.effects.map((e) => [e.id, e.disabled])).to.deep.equal([[effect.id, true]]);

                await item.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
                await actor.importFromJSON(data, true);

                expect(item.effects.contents).to.have.length(0);
            })
        );

        it(
            "upgrades a short description and fills missing effects on reimport without duplicating them",
            withActor(async (actor) => {
                const power = {
                    ...strength,
                    id: "original",
                    longDescription: strength.longDescription.replace("sturdy", "original"),
                    shortDescription: "Kurz",
                    page: "ABC 12",
                };
                const data = JSON.stringify({ ...character, powers: [power], skills: [] });
                await actor.importFromJSON(data, false);
                const item = actor.items.find((i) => i.type === "strength")!;
                expect(item.system).to.deep.include({ description: "Kurz", source: "ABC 12" });
                await using entry = await createItemFixture({
                    name: strength.name,
                    type: "strength",
                    system: { description: "<p>Lang</p>", level: 2, multiSelectable: true, onCreationOnly: true },
                });
                const rawFragment = "nature +1";
                const modifier = Modifier.create("nature", of(1), { name: "Zusatz", type: "innate" });
                await entry.item.createEmbeddedDocuments("ActiveEffect", [
                    buildScalarEffectData(
                        [{ modifier, rawFragment, implementation: Modifier.key }],
                        entry.item.uuid,
                        rawFragment,
                        "modifier"
                    ),
                    { name: "Inaktiv", type: "modifier", transfer: false },
                ]);
                await actor.importFromJSON(data, true);
                expect(item.system).to.deep.include({
                    description: "<p>Lang</p>",
                    quantity: 2,
                    level: 2,
                    multiSelectable: true,
                    onCreationOnly: true,
                });
                const [effect] = item.effects.contents;
                expect(effect.origin).to.equal(item.uuid);
                expect(item.genesisTrait).to.deep.include({
                    source: true,
                    multiSelectable: true,
                    effects: true,
                });
                expect(effect.getFlag("splittermond", "rawInput")).to.equal(rawFragment);
                expect(actor.modifier.getForId("nature").getModifiers().asProperty().summed().calculateSync()).to.equal(
                    2
                );
                await item.update({
                    "system.description": "Notiz",
                    "system.level": 3,
                    "system.multiSelectable": false,
                    "system.source": "Eigene Quelle",
                });
                await actor.importFromJSON(data, true);
                expect(item.effects.map((e) => e.id)).to.deep.equal([effect.id]);
                expect(item.system).to.deep.include({
                    description: "Notiz",
                    level: 3,
                    multiSelectable: false,
                    source: "Eigene Quelle",
                });
            })
        );

        it(
            "keeps full Genesis text while adding only the matching mastery effect and properties",
            withActor(async (actor) => {
                const data = JSON.stringify({
                    ...character,
                    powers: [],
                    skills: character.skills.map((skill) => ({
                        ...skill,
                        masterships: [{ ...mastery, longDescription: "Lang", shortDescription: "Kurz", page: "GRW 9" }],
                    })),
                });
                await using entry = await createItemFixture({
                    name: mastery.name,
                    type: "mastery",
                    system: {
                        skill: "watermagic",
                        availableIn: "watermagic, shadowmagic",
                        isManeuver: true,
                        description: "<p>Vorlage</p>",
                    },
                });
                await entry.item.createEmbeddedDocuments("ActiveEffect", [
                    { name: "Wasser", type: "modifier", transfer: true },
                ]);
                await actor.importFromJSON(data, false);
                const water = actor.items.find(
                    (i) => i.system instanceof MasteryDataModel && i.system.skill === "watermagic"
                )!;
                expect(water.system).to.deep.include({
                    description: "Lang",
                    source: "GRW 9",
                    availableIn: "watermagic, shadowmagic",
                    isManeuver: true,
                    level: 1,
                });
                expect(water.effects.map((e) => e.name)).to.deep.equal(["Wasser"]);
                const shadow = actor.items.find(
                    (i) => i.system instanceof MasteryDataModel && i.system.skill === "shadowmagic"
                )!;
                expect(shadow.effects.contents).to.have.length(0);
                expect(shadow.system).to.deep.include({ skill: "shadowmagic", isManeuver: true });
            })
        );

        it(
            "fills licence notices from readable templates without replacing school-specific masteries or effects",
            withActor(async (actor) => {
                await using pack = await createItemPackFixture();
                {
                    await using power = await createItemFixture({
                        type: "strength",
                        name: strength.name,
                        system: { description: "<p>Stärke</p>", quantity: 5 },
                    });
                    await pack.pack.importDocument(power.item);
                    await using shadow = await createItemFixture({
                        type: "mastery",
                        name: mastery.name,
                        system: { availableIn: "shadowmagic, lightmagic", level: 1, description: "<p>Schatten</p>" },
                    });
                    await pack.pack.importDocument(shadow.item);
                }
                await using _water = await createItemFixture({
                    type: "mastery",
                    name: mastery.name,
                    system: { skill: "watermagic", level: 1, description: "<p>Wasser</p>" },
                });

                await actor.importFromJSON(JSON.stringify(character), false);

                const power = actor.items.find((i) => i.type === "strength")!;
                expect(power.system).to.deep.include({ description: "<p>Stärke</p>", quantity: 2 });
                expect(power.effects.contents).to.have.length(1);
                const masteries = actor.items.filter((i) => i instanceof SplittermondMasteryItem);
                expect(masteries).to.have.length(2);
                const shadow = masteries.find((item) => "skill" in item.system && item.system.skill === "shadowmagic")!;
                const waterMagic = masteries.find(
                    (item) => "skill" in item.system && item.system.skill === "watermagic"
                )!;
                expect(shadow.system).to.deep.include({ skill: "shadowmagic", description: "<p>Schatten</p>" });
                expect(waterMagic.system).to.deep.include({ skill: "watermagic", description: "<p>Wasser</p>" });

                await power.update({ "system.description": "<p>Eigene Stärke</p>" });
                await shadow.update({ "system.description": "<p>Meine Notiz</p>" });
                await actor.importFromJSON(
                    JSON.stringify({ ...character, skills: [...character.skills].reverse() }),
                    true
                );

                expect(actor.items.filter((i) => i.type === "mastery").map((i) => i.id)).to.have.members([
                    shadow.id,
                    waterMagic.id,
                ]);
                expect(shadow.system).to.deep.include({ skill: "shadowmagic", description: "<p>Meine Notiz</p>" });
                expect(waterMagic.system).to.deep.include({ skill: "watermagic", description: "<p>Wasser</p>" });
                expect(power.system).to.have.property("description", "<p>Eigene Stärke</p>");
                expect(power.effects.contents).to.have.length(1);
            })
        );

        it(
            "keeps the chosen specialization on a matching general mastery and its selectable bonus",
            withActor(async (actor) => {
                const name = mastery.name + " (Nebel)";
                const source = JSON.stringify({
                    ...character,
                    powers: [],
                    skills: character.skills.map((skill) => ({
                        ...skill,
                        masterships: [{ ...mastery, name, shortDescription: "Kurz" }],
                    })),
                });
                await actor.importFromJSON(source, false);
                const template = {
                    type: "mastery",
                    system: { skill: "watermagic", level: 1, description: "<p>Bonus</p>" },
                };
                await using _wrong = await createItemFixture({ ...template, name: mastery.name + " (Schwelle 2)" });
                await using _other = await createItemFixture({ ...template, name: mastery.name + " (Eis)" });
                await using entry = await createItemFixture({ ...template, name: mastery.name + " (Schwelle 1)" });
                const rawFragment = `watermagic emphasis="${mastery.name}" +3`;
                const attributes = { name: mastery.name, emphasis: mastery.name, type: "innate" } as const;
                const modifier = Modifier.create("watermagic", of(3), attributes, true);
                await entry.item.createEmbeddedDocuments("ActiveEffect", [
                    buildScalarEffectData(
                        [{ modifier, rawFragment, implementation: Modifier.key }],
                        entry.item.uuid,
                        rawFragment,
                        "modifier"
                    ),
                ]);

                await actor.importFromJSON(source, true);
                await actor.importFromJSON(source, true);

                const items = actor.items.filter((item) => item.name === name);
                expect(items).to.have.length(2);
                const water = items.find(
                    (item) => item.system instanceof MasteryDataModel && item.system.skill === "watermagic"
                )!;
                expect(water.system).to.have.property("description", "<p>Bonus</p>");
                expect(items.find((item) => item !== water)!.system).to.have.property("description", "Kurz");
                expect(water.effects.contents).to.have.length(1);
                expect(water.effects.contents[0].getFlag("splittermond", "rawInput")).to.equal(
                    `watermagic emphasis="${name}" +3`
                );
                const bonuses = actor.modifier.getForId("watermagic").selectable().getModifiers();
                expect(bonuses.map((mod) => mod.attributes.name)).to.include(name);
                expect(entry.item.effects.contents[0].getFlag("splittermond", "rawInput")).to.equal(rawFragment);
            })
        );

        const senses = { ...mastery, name: "QuenchSinne (Wald)", shortDescription: "Kurz" };
        const specialized = JSON.stringify({
            ...character,
            powers: [],
            skills: [{ id: "perception", points: 6, masterships: [senses] }],
        });
        const general = { type: "mastery", name: "QuenchSinne" };

        for (const rawFragment of [
            "perception emphasis='QuenchSinne' +3",
            "perception emphasis=QuenchSinne +3",
            "perception/QuenchSinne +3",
        ]) {
            it(
                `retains the specialization when parsing the imported effect again for ${rawFragment}`,
                withActor(async (actor) => {
                    await using entry = await createItemFixture({
                        ...general,
                        system: { skill: "perception", level: 1 },
                    });
                    const attributes = { name: general.name, emphasis: general.name, type: "innate" } as const;
                    const modifier = Modifier.create("perception", of(3), attributes, true);
                    await entry.item.createEmbeddedDocuments("ActiveEffect", [
                        buildScalarEffectData(
                            [{ modifier, rawFragment, implementation: Modifier.key }],
                            entry.item.uuid,
                            rawFragment,
                            "modifier"
                        ),
                    ]);

                    await actor.importFromJSON(specialized, false);

                    const item = actor.items.find((i) => i.name === senses.name)!;
                    const input = item.effects.contents[0].getFlag("splittermond", "rawInput");
                    const parsed = parseModifiers(String(input));
                    expect(parsed.errors).to.be.empty;
                    expect(parsed.modifiers[0].attributes).to.include({ emphasis: senses.name, value: 3 });
                    expect(entry.item.effects.contents[0].getFlag("splittermond", "rawInput")).to.equal(rawFragment);
                })
            );
        }

        it(
            "specializes only the matching emphasis in a legacy mastery modifier",
            withActor(async (actor) => {
                const modifier = "perception emphasis='QuenchSinne' +3, perception emphasis=Stadt +1";
                await using _entry = await createItemFixture({
                    ...general,
                    system: { skill: "perception", level: 1, modifier },
                });

                await actor.importFromJSON(specialized, false);
                await actor.importFromJSON(specialized, true);

                const bonuses = actor.modifier.getForId("perception").selectable().getModifiers();
                expect(bonuses.map((mod) => mod.attributes.name)).to.have.members([senses.name, "Stadt"]);
                expect(bonuses.asProperty().summed().calculateSync()).to.equal(4);
            })
        );

        it(
            "uses the listed threshold for the selected skill only when the mastery has no conflicting level",
            withActor(async (actor) => {
                const system = { skill: "perception", availableIn: "perception 1", description: "Vorlage" };
                await using entry = await createItemFixture({ ...general, system: { ...system, level: 2 } });
                await actor.importFromJSON(specialized, false);
                const item = actor.items.find((i) => i.name === senses.name)!;
                expect(item.system).to.have.property("description", "Kurz");

                await entry.item.update({ "system.level": 0 });
                await actor.importFromJSON(specialized, true);

                expect(item.system).to.deep.include({ description: "Vorlage", skill: "perception", level: 1 });
            })
        );

        const exactMastery = { type: "mastery", name: senses.name };
        const wrongThreshold = {
            ...exactMastery,
            system: { skill: "perception", availableIn: "perception 2, nature 1", description: "Andere Schwelle" },
        };

        it(
            "rejects an exact mastery name when the selected skill only lists a different threshold",
            withActor(async (actor) => {
                await using _wrong = await createItemFixture(wrongThreshold);

                await actor.importFromJSON(specialized, false);

                const item = actor.items.find((i) => i.name === senses.name)!;
                expect(item.system).to.deep.include({ description: "Kurz", level: 1 });
            })
        );

        it(
            "resolves same-name mastery templates by the listed threshold on reimport",
            withActor(async (actor) => {
                await actor.importFromJSON(specialized, false);
                const item = actor.items.find((i) => i.name === senses.name)!;
                await using _wrong = await createItemFixture(wrongThreshold);
                await using _right = await createItemFixture({
                    ...exactMastery,
                    system: { skill: "perception", availableIn: "perception 1", description: "Treffer" },
                });

                await actor.importFromJSON(specialized, true);

                expect(item.system).to.deep.include({ description: "Treffer", skill: "perception", level: 1 });
            })
        );

        it(
            "uses an explicit strength placeholder only when unique and behind a specific compendium entry",
            withActor(async (actor) => {
                const names = ["Quench Kind des Winterwinds", "Quench Kind des Nordwinds", "Quench Kind des Mondes"];
                const data = JSON.stringify({
                    ...character,
                    skills: [],
                    powers: names.map((name) => ({ ...strength, name, shortDescription: "Kurz" })),
                });
                const entry = (name: string, description: string) => ({
                    type: "strength",
                    name,
                    system: { description },
                });
                await using pack = await createItemPackFixture();
                {
                    await using exact = await createItemFixture(entry(names[1] + " (1)", "Genau"));
                    await pack.pack.importDocument(exact.item);
                }
                await using _general = await createItemFixture(entry("Quench Kind des ...winds (1*)", "Wind"));
                await using other = await createItemFixture(entry("Quench Kind …winds", "Andere"));

                await actor.importFromJSON(data, false);
                const descriptions = () =>
                    names.map((name) => {
                        const item = actor.items.find((item) => item.name === name)!;
                        return "description" in item.system && item.system.description;
                    });
                expect(descriptions()).to.deep.equal(["Kurz", "Genau", "Kurz"]);

                await other.item.update({ name: "Quench Kind des …des" });
                await actor.importFromJSON(data, true);
                expect(descriptions()).to.deep.equal(["Wind", "Genau", "Andere"]);
            })
        );

        it(
            "recognizes strength costs and mastery thresholds on reimport without dropping specializations",
            withActor(async (actor) => {
                const swift = {
                    name: "Quench Flink",
                    id: "swift",
                    count: 1,
                    longDescription: strength.longDescription.replace("sturdy", "swift"),
                };
                const data = JSON.stringify({ ...character, powers: [{ ...strength, count: 1 }, swift] });
                await actor.importFromJSON(data, false);
                const robust = actor.items.find((item) => item.name === strength.name)!;
                const flink = actor.items.find((item) => item.name === swift.name)!;
                await using pack = await createItemPackFixture();
                {
                    await using power = await createItemFixture({
                        type: "strength",
                        name: strength.name + " (2)",
                        system: { description: "<p>Robust</p>", level: 2 },
                    });
                    await pack.pack.importDocument(power.item);
                }
                await using _swift = await createItemFixture({
                    type: "strength",
                    name: swift.name + " (1*)",
                    system: { description: "<p>Flink</p>" },
                });
                const template = { type: "mastery", system: { description: "<p>Meisterschaft</p>" } };
                await using _match = await createItemFixture({
                    ...template,
                    name: mastery.name + " (Schwelle 1)",
                    system: { ...template.system, skill: "shadowmagic" },
                });
                await using _wrong = await createItemFixture({ ...template, name: mastery.name + " (Schwelle 2)" });
                await using _variant = await createItemFixture({ ...template, name: mastery.name + " (Eis)" });

                await actor.importFromJSON(data, true);

                expect(robust.system).to.deep.include({ description: "<p>Robust</p>", level: 2, quantity: 1 });
                expect(flink.system).to.have.property("description", "<p>Flink</p>");
                expect(flink.effects.contents).to.have.length(1);
                const masteries = actor.items.filter((item) => item.type === "mastery");
                expect(
                    masteries.map((item) => "description" in item.system && item.system.description)
                ).to.have.members(["<p>Meisterschaft</p>", mastery.longDescription]);
            })
        );

        it(
            "updates annotated traits in place without replacing their names, effects or text with licence notices",
            withActor(async (actor) => {
                const power = { type: "strength", name: strength.name + " (2)" };
                const focus = { type: "mastery", name: mastery.name + " (Schwelle 1)" };
                await actor.createEmbeddedDocuments("Item", [
                    { ...power, system: { description: "<p>Eigene Stärke</p>", quantity: 1 } },
                    { ...focus, system: { skill: "shadowmagic", level: 1, description: "<p>Regeltext</p>" } },
                    { ...focus, system: { skill: "watermagic", level: 1, description: mastery.longDescription } },
                ]);
                const robust = actor.items.find((item) => item.type === "strength")!;
                const shadow = actor.items.find(
                    (item) => "skill" in item.system && item.system.skill === "shadowmagic"
                )!;
                const water = actor.items.find((item) => "skill" in item.system && item.system.skill === "watermagic")!;
                const [effect] = await robust.createEmbeddedDocuments("ActiveEffect", [
                    { name: "Manual", type: "modifier" },
                ]);
                await using _power = await createItemFixture({ ...power, system: { description: "<p>Vorlage</p>" } });
                await using _focus = await createItemFixture({ ...focus, system: { description: "<p>Ergänzung</p>" } });

                await actor.importFromJSON(JSON.stringify(character), true);

                const traits = actor.items.filter((item) => item.type === "strength" || item.type === "mastery");
                expect(traits.map((item) => item.id)).to.have.members([robust.id, shadow.id, water.id]);
                expect(robust.name).to.equal(power.name);
                expect(robust.system).to.deep.include({ quantity: 2, description: "<p>Eigene Stärke</p>" });
                expect(robust.effects.map((item) => item.id)).to.deep.equal([effect.id]);
                expect(shadow.system).to.have.property("description", "<p>Regeltext</p>");
                expect(water.name).to.equal(focus.name);
                expect(water.system).to.have.property("description", "<p>Ergänzung</p>");
            })
        );

        it(
            "leaves equally matching actor strengths untouched instead of creating or updating one",
            withActor(async (actor) => {
                const power = { type: "strength", name: strength.name + " (1*)", system: { quantity: 1 } };
                const existing = await actor.createEmbeddedDocuments("Item", [
                    power,
                    { ...power, name: strength.name + " (2)" },
                ]);
                const warnings = sinon.spy(foundryApi, "warnUser");
                try {
                    await actor.importFromJSON(JSON.stringify({ ...character, skills: [] }), true);

                    const powers = actor.items.filter((item) => item.type === "strength");
                    expect(powers.map((item) => item.id)).to.have.members(existing.map((item) => item.id));
                    for (const item of powers) expect(item.system).to.have.property("quantity", 1);
                    expect(warnings.calledWith("splittermond.genesisImport.ambiguousTraits")).to.equal(true);
                } finally {
                    warnings.restore();
                }
            })
        );

        it(
            "prefers a dedicated mastery over listed skills and listed skills over unrestricted templates",
            withActor(async (actor) => {
                const template = { type: "mastery", name: mastery.name };
                await using _generic = await createItemFixture({
                    ...template,
                    system: { description: "<p>Allgemein</p>" },
                });
                await using _direct = await createItemFixture({
                    ...template,
                    name: mastery.name + " (Schwelle 1)",
                    system: { skill: "shadowmagic", description: "<p>Schatten</p>" },
                });
                await using _listed = await createItemFixture({
                    ...template,
                    system: {
                        skill: "arcanelore",
                        availableIn: "shadowmagic, watermagic",
                        description: "<p>Magie</p>",
                    },
                });

                await actor.importFromJSON(JSON.stringify({ ...character, powers: [] }), false);

                const masteries = actor.items
                    .map((item) => item.system)
                    .filter((system) => system instanceof MasteryDataModel);
                expect(masteries.map((system) => [system.skill, system.description])).to.have.deep.members([
                    ["shadowmagic", "<p>Schatten</p>"],
                    ["watermagic", "<p>Magie</p>"],
                ]);
            })
        );

        it(
            "only fills a mastery for its listed skill and level and keeps real Genesis text",
            withActor(async (actor) => {
                const scoped = {
                    ...mastery,
                    longDescription:
                        "Du hast keine Lizenz beim Uhrwerk Verlag gekauft.\nKey: mastership.shadowmagic.focuscontrol.desc\nsiehe Die Magie, S.46",
                };
                const template = { type: "mastery", name: mastery.name };
                await using _match = await createItemFixture({
                    ...template,
                    system: { skill: "arcanelore", availableIn: "shadowmagic 1", description: "<p>Treffer</p>" },
                });
                await using _wrongLevel = await createItemFixture({
                    ...template,
                    system: { skill: "shadowmagic", level: 2, description: "<p>Andere Stufe</p>" },
                });
                const data = {
                    ...character,
                    powers: [],
                    skills: [
                        { id: "shadowmagic", points: 6, masterships: [scoped] },
                        { id: "watermagic", points: 6, masterships: [mastery] },
                    ],
                };
                await actor.importFromJSON(JSON.stringify(data), true);
                const masteries = actor.items.filter((i) => i.type === "mastery");
                expect(masteries.map((i) => "description" in i.system && i.system.description)).to.have.members([
                    "<p>Treffer</p>",
                    mastery.longDescription,
                ]);

                scoped.longDescription += "\nPersönliche Ergänzung";
                await actor.importFromJSON(JSON.stringify(data), true);
                expect(masteries.map((i) => "description" in i.system && i.system.description)).to.have.members([
                    scoped.longDescription,
                    mastery.longDescription,
                ]);
            })
        );

        it(
            "keeps ambiguous strength notices until one usable template remains on update",
            withActor(async (actor) => {
                const data = JSON.stringify({ ...character, skills: [] });
                const template = { type: "strength", name: strength.name, system: { description: "<p>Vorlage</p>" } };
                await using _annotated = await createItemFixture({
                    ...template,
                    name: strength.name + " (2)",
                    system: { description: "<p>Alternative</p>" },
                });
                await using _entry = await createItemFixture(template);
                {
                    await using _duplicate = await createItemFixture(template);
                    await actor.importFromJSON(data, true);
                }
                const power = actor.items.find((i) => i.type === "strength")!;
                expect(power.system).to.have.property("description", strength.longDescription);
                await actor.importFromJSON(data, true);
                expect(power.system).to.have.property("description", "<p>Vorlage</p>");
            })
        );

        it(
            "updates matching equipment in place, keeps currency and applies effects to new strengths only once",
            withActor(async (actor) => {
                const img = "icons/svg/book.svg";
                const [existing] = await actor.createEmbeddedDocuments("Item", [
                    { type: "equipment", name: "Decke", img, system: { quantity: 1 } },
                ]);
                await actor.update({ "system.currency.L": 17 });
                const data = JSON.stringify({
                    ...Cara_Aeternia,
                    skills: [],
                    spells: [],
                    powers: Cara_Aeternia.powers.filter((power) => power.id === "addsplinter"),
                    items: [{ name: " DECKE ", count: 3 }],
                    telare: 12345,
                });

                await actor.importFromJSON(data, true);
                const strength = actor.items.find((item) => item.type === "strength")!;
                await passesEventually(() =>
                    expect(strength.effects.contents, "first import creates one effect").to.have.length(1)
                );
                const originalEffect = strength.effects.contents[0];
                await actor.importFromJSON(data, true);

                expect(actor.system.currency.L).to.equal(17);
                const equipment = actor.items.filter((item) => item.type === "equipment");
                expect(equipment).to.have.length(1);
                expect(equipment[0].id).to.equal(existing.id);
                expect(equipment[0].img).to.equal(img);
                expect(equipment[0].system).to.have.property("quantity", 3);
                const strengths = actor.items.filter((item) => item.type === "strength");
                expect(strengths).to.have.length(1);
                const effects = strengths[0].effects.filter((effect) => effect.type === "modifier");
                expect(effects).to.have.length(1);
                expect(effects[0].id).to.equal(originalEffect.id);
                expect(effects[0].system.modifiers[0].path).to.equal("actor.splinterpoints");
            })
        );

        it(
            "assigns a compendium effect by Genesis id when the item name is different",
            withActor(async (actor) => {
                const data = {
                    ...Cara_Aeternia,
                    skills: [],
                    spells: [],
                    powers: [{ id: "addsplinter", name: "Custom strength", count: 1, longDescription: "" }],
                };

                await actor.importFromJSON(JSON.stringify(data), true);

                const strength = actor.items.find((item) => item.name === "Custom strength");
                expect(strength?.effects.map((effect) => effect.getFlag("core", "sourceId"))).to.deep.equal([
                    modifiers.addsplinter,
                ]);
            })
        );

        it(
            "passes a native Foundry actor export through without Genesis conversion",
            withActor(async (actor) => {
                await actor.update({ "system.biography": "<p>Original</p>" });
                const json = JSON.stringify(actor.toObject());
                await actor.update({ "system.biography": "" });

                await actor.importFromJSON(json);

                expect(actor.system.biography).to.equal("<p>Original</p>");
            })
        );
    });

    describe("Actor rest methods update document", () => {
        let actor: SplittermondActor;
        let originalDialog: any;
        beforeEach(async () => {
            originalDialog = Dialog;
            actor = await actorCreator.createCharacter({ type: "character", name: "Rest Test", system: {} });
        });
        afterEach(async () => {
            if (actor && actor.id) await Actor.deleteDocuments([actor.id]);
            Dialog = originalDialog;
        });

        it(
            "shortRest persists replenishment of exhausted stats",
            withActor(async (actor) => {
                const systemCopy = new CharacterDataModel((actor.system as CharacterDataModel).toObject());
                systemCopy.focus.updateSource({ exhausted: { value: 10 } });
                systemCopy.health.updateSource({ exhausted: { value: 8 } });
                await actor.update({ system: systemCopy });

                await actor.shortRest();

                // Refetch actor from database to ensure update was persisted
                const updated = foundryApi.getActor(actor.id);
                expect(updated?.system.focus.exhausted.value).to.equal(0);
                expect(updated?.system.health.exhausted.value).to.equal(0);
            })
        );

        it("longRest persists replenishment of consumed stats", async () => {
            const systemCopy = new CharacterDataModel((actor.system as CharacterDataModel).toObject());
            systemCopy.focus.updateSource({ exhausted: { value: 10 } });
            systemCopy.health.updateSource({ exhausted: { value: 8 } });
            systemCopy.focus.updateSource({ consumed: { value: 10 } });
            systemCopy.health.updateSource({ consumed: { value: 8 } });
            systemCopy.updateSource({
                attributes: {
                    ...actor.system.attributes,
                    willpower: { species: 0, initial: 2, advances: 0 },
                    constitution: { species: 0, initial: 3, advances: 0 },
                },
            });
            await actor.update({ system: systemCopy });

            await actor.longRest(true, false);

            // Refetch actor from database to ensure update was persisted
            const updated = foundryApi.getActor(actor.id);
            expect(updated?.system.focus.exhausted.value).to.equal(0);
            expect(updated?.system.health.exhausted.value).to.equal(0);
            // Check that consumed values were reduced
            expect(updated?.system.focus.consumed.value).to.equal(6);
            expect(updated?.system.health.consumed.value).to.equal(2);
        });
    });

    describe("Import of Items into actor", () => {
        let actor: SplittermondActor;
        let originalDialogRender: any;
        let originalPrompt: any;
        let items: (SplittermondMasteryItem | SplittermondSpellItem)[] = [];

        beforeEach(async () => {
            originalDialogRender = foundry.applications.api.DialogV2.prototype.render;
            originalPrompt = FoundryDialog.prompt;
            actor = await actorCreator.createCharacter({ type: "character", name: "Rest Test", system: {} });
        });

        afterEach(async () => {
            foundry.applications.api.DialogV2.prototype.render = originalDialogRender;
            FoundryDialog.prompt = originalPrompt;
            if (actor && actor.id) await Actor.deleteDocuments([actor.id]);
            await Item.deleteDocuments(items.map((i) => i.id));
            items = [];
        });

        async function createSpell(item: Parameters<(typeof itemCreator)["createSpell"]>[0]) {
            const itemData = await itemCreator.createSpell(item);
            items.push(itemData);
            return itemData;
        }

        async function createMastery(item: Parameters<(typeof itemCreator)["createMastery"]>[0]) {
            const itemData = await itemCreator.createMastery(item);
            items.push(itemData);
            return itemData;
        }

        it("import spell without prompting if skill is set", async () => {
            const spell = await createSpell({
                type: "spell",
                name: "Test Spell",
                system: { skill: "deathmagic", skillLevel: 1 },
            });
            const underTest = new SplittermondActorSheet({ document: actor, editable: true });

            await underTest._onDropDocument(new DragEvent("drop"), spell);

            const itemOnActor = actor.items.find((i) => i.name === spell.name);
            expect(itemOnActor).to.exist;
            expect((itemOnActor?.system as SpellDataModel).skill).to.equal(spell.system.skill);
        });

        it("import mastery without prompting if skill is set", async () => {
            const mastery = await createMastery({
                type: "mastery",
                name: "Test Mastery",
                system: { skill: "deathmagic", level: 1 },
            });
            const underTest = new SplittermondActorSheet({ document: actor, editable: true });

            await underTest._onDropDocument(new DragEvent("drop"), mastery);

            const itemOnActor = actor.items.find((i) => i.name === mastery.name);
            expect(itemOnActor).to.exist;
            expect((itemOnActor?.system as MasteryDataModel).skill).to.equal(
                (mastery.system as MasteryDataModel).skill
            );
        });

        it("should prompt for skill if available skills are set", async () => {
            foundry.applications.api.DialogV2.prototype.render = function () {
                //Apparently, foundryvtt maps the list back into a record.
                //Beware, this is an implementation detail and subject to change.
                this.options.buttons.deathmagic.callback();
            };

            const spell = await createSpell({
                type: "spell",
                name: "Spell with School options",
                system: { availableIn: "deathmagic 1, lightmagic 2", skill: "arcanelore", skillLevel: 0 },
            });
            const underTest = new SplittermondActorSheet({ document: actor, editable: true });

            await underTest._onDropDocument(new DragEvent("drop"), spell);

            const itemOnActor = actor.items.find((i) => i.name === spell.name);
            expect(itemOnActor).to.exist;
            expect((itemOnActor?.system as SpellDataModel).skill).to.equal("deathmagic");
            expect((itemOnActor?.system as SpellDataModel).skillLevel).to.equal(1);
        });
    });

    describe("Actor functions", () => {
        it(
            "should hide level-zero status combat events and restore their original schedule when reactivated",
            withActor(async (actor) => {
                const [item] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Test combat event",
                        system: {
                            level: 1,
                            combatEvent: { startTick: 10, interval: 5, repeats: 2 },
                        },
                    },
                ]);
                const scheduledEvents = actor.getVirtualStatusTokens();
                expect(scheduledEvents).to.have.length(1);
                expect(scheduledEvents[0]).to.include({ statusId: item.id, startTick: 10, interval: 5, times: 2 });

                await item.update({ "system.level": 0 });

                expect(actor.getVirtualStatusTokens()).to.be.empty;
                expect(actor.items.get(item.id)).to.not.be.undefined;

                await item.update({ "system.level": 1 });

                expect(actor.getVirtualStatusTokens()).to.deep.equal(scheduledEvents);
            })
        );

        it(
            "should increase derived values on hero level up",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        experience: { spent: 101 },
                        species: { size: 5 },
                        attributes: {
                            mind: { species: 0, initial: 1, advances: 0 },
                            agility: { species: 0, initial: 2, advances: 0 },
                            strength: { species: 0, initial: 3, advances: 0 },
                            willpower: { species: 0, initial: 4, advances: 0 },
                            constitution: { species: 0, initial: 5, advances: 0 },
                        },
                    },
                });
                await actor.prepareBaseData();
                await actor.prepareDerivedData();
                expect((actor.system as CharacterDataModel).experience.heroLevel).to.equal(2);
                expect((actor.system as CharacterDataModel).experience.heroLevel).to.equal(2);
                expect(actor.derivedValues.size.value.display, "Size value").to.equal("5");
                expect(actor.derivedValues.defense.value.display, "Defense value").to.equal("19");
                expect(actor.derivedValues.bodyresist.value.display, "Bodyresist value").to.equal("23");
                expect(actor.derivedValues.mindresist.value.display, "Mindresist value").to.equal("19");
                expect(actor.splinterpoints.max, "Splinterpoints max value").to.equal(4);
            })
        );
    });

    describe("Actor sheet", () => {
        it(
            "should save acrobatics skill points from sheet",
            withActor(async (actor) => {
                await actor.update({ system: { skills: { acrobatics: { points: 5 } } } });
                const sheet = await new SplittermondCharacterSheet({ document: actor }).render({ force: true });

                const skillInput = sheet.element.querySelector(
                    "input[name='system.skills.acrobatics.points']"
                )! as HTMLInputElement;

                skillInput.value = "8";
                skillInput.dispatchEvent(new Event("input", { bubbles: true }));
                skillInput.dispatchEvent(new Event("change", { bubbles: true }));

                await passesEventually(() =>
                    expect((actor.system as CharacterDataModel).skills.acrobatics.points).to.equal(8)
                );
            })
        );

        it(
            "should post a damage message, on click",
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    {
                        name: "Test Attack",
                        type: "npcattack",
                        system: {
                            damage: { stringInput: "1W6+2" },
                            damageType: "physical",
                            costType: "V",
                            range: 0,
                            weaponSpeed: 5,
                        },
                    },
                ]);
                actor.modifier.addModifier(Modifier.create("item.damage", of(5), { name: "Test", type: "innate" }));
                const sheet = await new SplittermondCharacterSheet({ document: actor }).render({ force: true });

                let messageId: string | undefined;
                let hookId: number;
                const rendered = new Promise<FoundryChatMessage>((resolve) => {
                    hookId = foundryApi.hooks.once("renderChatMessageHTML", (message) => {
                        messageId = message.id;
                        resolve(message);
                    });
                });
                try {
                    const damageLink = sheet.element.querySelector(
                        'a.rollable[data-action="roll-damage"][data-damageimplements]'
                    );
                    expect(damageLink, "Sheet has a damage link").to.exist;
                    damageLink!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
                    const message = await rendered;
                    expect(message.type).to.equal("damageMessage");
                    expect((message.system as DamageMessage).damageEvent.formulaToDisplay).to.equal("1W6 + 7");
                } finally {
                    foundryApi.hooks.off("renderChatMessageHTML", hookId!);
                    await sheet.close();
                    if (messageId) await deleteTestMessages([messageId]);
                }
            })
        );
        it(
            "should drag an attack between actors",
            withActor(
                withActor(async (source, target) => {
                    const item: SplittermondWeaponItem = (
                        await source.createEmbeddedDocuments("Item", [
                            { type: "weapon", name: "Drag Test Weapon", system: { equipped: true } },
                        ])
                    )[0] as SplittermondWeaponItem;
                    source.prepareBaseData();
                    source.prepareEmbeddedDocuments();
                    source.prepareDerivedData();
                    const sourceSheet = await new SplittermondCharacterSheet({ document: source }).render({
                        force: true,
                    });
                    const targetSheet = await new SplittermondCharacterSheet({ document: target }).render({
                        force: true,
                    });

                    const dataTransfer = new DataTransfer();
                    const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                    const dragStop = new DragEvent("drop", { dataTransfer });
                    sourceSheet.element.querySelector(`[data-attack-id='${item.id}']`)?.dispatchEvent(dragStart);
                    targetSheet.element.dispatchEvent(dragStop);

                    await passesEventually(() => {
                        expect(target.items.map((i) => i.name)).to.include(item.name);
                    });

                    //Pure precaution. Foundry should remove them when the actors get deleted.
                    sourceSheet.close();
                    targetSheet.close();
                })
            )
        );
        it(
            "should drag an item between actors",
            withActor(
                withActor(async (source, target) => {
                    const item: SplittermondWeaponItem = (
                        await source.createEmbeddedDocuments("Item", [
                            { type: "weapon", name: "Drag Test Weapon", system: {} },
                        ])
                    )[0] as SplittermondWeaponItem;
                    const sourceSheet = await new SplittermondCharacterSheet({ document: source }).render({
                        force: true,
                    });
                    const targetSheet = await new SplittermondCharacterSheet({ document: target }).render({
                        force: true,
                    });

                    const dataTransfer = new DataTransfer();
                    const dragStart = new DragEvent("dragstart", { bubbles: true, dataTransfer, cancelable: true });
                    const dragStop = new DragEvent("drop", { dataTransfer });
                    sourceSheet.element.querySelector(`[data-item-id='${item.id}']`)?.dispatchEvent(dragStart);
                    targetSheet.element.dispatchEvent(dragStop);

                    await passesEventually(() => {
                        expect(target.items.find((i) => i.name === item.name)).to.exist;
                    });

                    //Pure precaution. Foundry should remove them when the actors get deleted.
                    sourceSheet.close();
                    targetSheet.close();
                })
            )
        );
        it(
            "should retain the hover state of health/focus on rerender",
            withActor(async (actor) => {
                const inputSelector = "input[name='system.health.consumed.value']";
                const sheet = await new SplittermondCharacterSheet({ document: actor }).render({ force: true });
                const healthElement = sheet.element.querySelector("#health")!;

                healthElement.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
                const inputButton = healthElement.querySelector<HTMLButtonElement>(
                    `${inputSelector}~button[data-action='inc-damage']`
                );
                inputButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

                await passesEventually(() => expect(actor.system.health.consumed.value).to.equal(1));
                expect(sheet.element.querySelector<HTMLInputElement>(inputSelector)?.value).to.equal("1");
                expect(
                    sheet.element
                        .querySelector("#health .health-focus-data")
                        ?.checkVisibility({ opacityProperty: true, visibilityProperty: true })
                ).to.be.true;
            })
        );

        it(
            "should sort items correctly in prepareContext",
            withActor(async (actor) => {
                // Create items with explicit sort values out of order
                const item1 = (
                    await actor.createEmbeddedDocuments("Item", [
                        { type: "equipment", name: "C Equipment", system: {}, sort: 300000 },
                    ])
                )[0];
                const item2 = (
                    await actor.createEmbeddedDocuments("Item", [
                        { type: "equipment", name: "A Equipment", system: {}, sort: 100000 },
                    ])
                )[0];
                const item3 = (
                    await actor.createEmbeddedDocuments("Item", [
                        { type: "equipment", name: "B Equipment", system: {}, sort: 200000 },
                    ])
                )[0];

                // Verify items were created with the expected sort values (out of order by name)
                expect(item1.sort, "Item1 sort").to.equal(300000);
                expect(item2.sort, "Item2 sort").to.equal(100000);
                expect(item3.sort, "Item3 sort").to.equal(200000);

                const sheet = new SplittermondCharacterSheet({ document: actor });
                const context = await sheet._prepareContext();
                if (!("itemsByType" in context)) {
                    throw new Error("itemsByType not in context");
                }

                // Check that itemsByType.equipment is sorted by the sort property
                expect(context.itemsByType, "Context should have itemsByType").to.exist;
                const equipmentItems = (context.itemsByType as any).equipment;
                expect(equipmentItems, "Should have equipment items").to.exist;
                expect(equipmentItems).to.have.lengthOf(3);

                // Items should be in sort order: item2 (100k), item3 (200k), item1 (300k)
                expect(equipmentItems[0]._id, "First item should be item2").to.equal(item2.id);
                expect(equipmentItems[1]._id, "Second item should be item3").to.equal(item3.id);
                expect(equipmentItems[2]._id, "Third item should be item1").to.equal(item1.id);

                // Verify the sort values are in ascending order
                expect(equipmentItems[0].sort, "First item sort").to.be.lessThan(equipmentItems[1].sort);
                expect(equipmentItems[1].sort, "Second item sort").to.be.lessThan(equipmentItems[2].sort);
            })
        );

        it(
            "should sort spells correctly in prepareContext",
            withActor(async (actor) => {
                // Create items with explicit sort values out of order
                const item1 = (
                    await actor.createEmbeddedDocuments("Item", [
                        { type: "spell", name: "C Spell", system: { skill: "combatmagic" }, sort: 100 },
                    ])
                )[0];
                const item2 = (
                    await actor.createEmbeddedDocuments("Item", [
                        { type: "spell", name: "A Spell", system: { skill: "arcanelore" }, sort: 100000 },
                    ])
                )[0];
                const item3 = (
                    await actor.createEmbeddedDocuments("Item", [
                        { type: "spell", name: "B spell", system: { skill: "arcanelore" }, sort: 200000 },
                    ])
                )[0];

                // Verify items were created with the expected sort values (out of order by name)
                expect(item1.sort, "Item1 sort").to.equal(100);
                expect(item2.sort, "Item2 sort").to.equal(100000);
                expect(item3.sort, "Item3 sort").to.equal(200000);

                const sheet = new SplittermondCharacterSheet({ document: actor });
                const context = await sheet._prepareContext();
                if (
                    !("spellsBySkill" in context) ||
                    !context.spellsBySkill ||
                    typeof context.spellsBySkill !== "object"
                ) {
                    expect.fail("Context should have spellsBySkill");
                    throw new Error("Should have spellsBySkill"); //Satisfy compiler
                }

                const skills = Object.keys(context.spellsBySkill);
                const arcaneLoreSpells = (context.spellsBySkill as Record<string, any>).arcanelore.spells;

                expect(skills[0]).equal("arcanelore");
                expect(skills[1]).equal("combatmagic");
                expect(arcaneLoreSpells[0]._id).to.equal(item2.id);
                expect(arcaneLoreSpells[1]._id).to.equal(item3.id);
            })
        );

        it(
            "should switch the status tab effects between default view and all view",
            withActor(async (actor) => {
                const [statusItem] = await actor.createEmbeddedDocuments("Item", [
                    { type: "statuseffect", name: "Test Status Effect", system: { modifier: "", level: 1 } },
                ]);
                await statusItem.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Status Generated",
                        type: "autoGenerated",
                        system: { modifiers: [], costModifiers: [] },
                        transfer: true,
                    },
                    { name: "Status Handcrafted", type: "modifier", transfer: true },
                ]);
                const [weapon] = await actor.createEmbeddedDocuments("Item", [
                    { type: "weapon", name: "Test Weapon", system: { equipped: true } },
                ]);
                await weapon.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Weapon Generated",
                        type: "autoGenerated",
                        system: { modifiers: [], costModifiers: [] },
                        transfer: true,
                    },
                ]);
                await actor.createEmbeddedDocuments("ActiveEffect", [
                    { name: "Direct Disabled", type: "modifier", disabled: true },
                ]);
                await actor.createEmbeddedDocuments("ActiveEffect", [
                    { name: "Timed", type: "modifier", flags: { splittermond: { durationMode: "timed" } } },
                ]);

                actor.prepareData();

                const effectNames = (activeEffects: unknown): string[] => {
                    if (!Array.isArray(activeEffects)) {
                        expect.fail("Context should have activeEffects");
                        throw new Error("Should have activeEffects"); //Satisfy compiler
                    }
                    return activeEffects.map((e) => String((e as { name: unknown }).name));
                };

                const sheet = await new SplittermondCharacterSheet({ document: actor }).render({ force: true });
                try {
                    const defaultContext = await sheet._prepareContext();
                    const defaultNames = effectNames(defaultContext.activeEffects);
                    expect(defaultNames, "Default view shows a manual effect from a statuseffect item").to.include(
                        "Status Handcrafted"
                    );
                    expect(defaultNames, "Default view shows disabled actor-owned effects").to.include(
                        "Direct Disabled"
                    );
                    expect(defaultNames, "Default view shows timed actor-owned effects").to.include("Timed");
                    expect(defaultNames, "Default view hides auto-generated statuseffect effects").to.not.include(
                        "Status Generated"
                    );
                    expect(
                        defaultNames,
                        "Default view hides auto-generated effects from equipped items"
                    ).to.not.include("Weapon Generated");
                    expect(defaultContext.showAllEffects, "Default view flag").to.be.false;

                    const statusSection = sheet.element.querySelector('section[data-tab="status"]');
                    expect(statusSection, "Layer 1: status tab part container is rendered").to.exist;
                    expect(
                        statusSection!.querySelector(".active-effects .list-header"),
                        "Layer 2: active effects list header is rendered"
                    ).to.exist;
                    expect(
                        statusSection!.querySelector('button[data-action="show-hide-inactive-effects"]'),
                        "Layer 3: no pre-change eye button in the DOM (it would mean a stale compiled status-tab template — restart the Foundry world)"
                    ).to.be.null;
                    const toggleButton = statusSection!.querySelector<HTMLButtonElement>(
                        'button[data-action="toggle-show-all-effects"]'
                    );
                    expect(toggleButton, "Layer 4: the show-all eye button is rendered").to.exist;

                    const toggleAction = sheet.options.actions["toggle-show-all-effects"];
                    if (typeof toggleAction !== "function") {
                        expect.fail("toggle-show-all-effects action should be registered");
                        throw new Error("toggle-show-all-effects action should be registered"); //Satisfy compiler
                    }
                    await toggleAction(new PointerEvent("click"), toggleButton!);

                    const allContext = await sheet._prepareContext();
                    const allNames = effectNames(allContext.activeEffects);
                    expect(allNames, "All view shows every applicable effect").to.include.members([
                        "Status Generated",
                        "Status Handcrafted",
                        "Weapon Generated",
                        "Direct Disabled",
                        "Timed",
                    ]);
                    expect(allContext.showAllEffects, "All view flag").to.be.true;
                } finally {
                    await sheet.close();
                }
            })
        );
    });
}
