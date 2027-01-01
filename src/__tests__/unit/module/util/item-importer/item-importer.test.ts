import ItemImporter from "../../../../../module/util/item-importer";
import * as Machtexplosion from "../../../../resources/importSamples/GRW/spells/Machtexplosion.resource";
import * as Maskerade from "../../../../resources/importSamples/GRW/spells/Maskerade.resource";
import * as Stahlhaut from "../../../../resources/importSamples/GRW/spells/Stahlhaut.resource";
import * as Bannmagie from "../../../../resources/importSamples/GRW/masteries/Bannmagie.resource";
import * as BannendeHand from "../../../../resources/importSamples/GRW/masteries/BannendeHand.resource";
import * as Baumwandler from "../../../../resources/importSamples/GRW/NSC/Baumwandler.resource";
import * as Oger from "../../../../resources/importSamples/GRW/NSC/Oger.resource";
import * as Orkspaeher from "../../../../resources/importSamples/GRW/NSC/Orkspaeher.resource";
import * as Vorarbeiter from "../../../../resources/importSamples/Hexenkönigin/Vorarbeiter.resource";
import * as Regenbogenschwinge from "../../../../resources/importSamples/Hexenkönigin/Regenbogenschwinge.resource";
import * as Schuppenruestung from "../../../../resources/importSamples/GRW/armor/Schuppenrüstung.resource";
import { describe, it } from "mocha";
import sinon, { SinonSandbox, SinonStub } from "sinon";
import { actorCreator, itemCreator } from "module/data/EntityCreator";
import { expect } from "chai";
import { foundryApi } from "module/api/foundryApi";
import { initLocalizer } from "./poorMansLocalizer";
import SplittermondCompendium from "../../../../../module/util/compendium";
import { clearAvailabilityParserCache } from "module/item/availabilityParser";
import type { SplittermondItemDataModelType } from "module/item";
import type { PartialItemData } from "module/util/item-importer/types";

type ImportedItem = PartialItemData<SplittermondItemDataModelType>;
type CompendiumItem = { toObject(): ImportedItem };

global.ClipboardEvent = class {
    constructor(private text: string) {}

    public clipboardData = {
        getData: () => this.text,
    };
} as any;
describe("ItemImporter", () => {
    let sandbox: SinonSandbox;
    let findItem: SinonStub<Parameters<typeof SplittermondCompendium.findItem>, Promise<CompendiumItem | null>>;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        clearAvailabilityParserCache();
        sandbox.stub(foundryApi, "localize").callsFake(initLocalizer());
        sandbox.stub(foundryApi, "format").callsFake(initLocalizer());
        sandbox.stub(foundryApi, "informUser");
        sandbox.stub(foundryApi, "warnUser");
        findItem = sandbox.stub(SplittermondCompendium, "findItem");
        findItem.callsFake((type, name) => {
            if (name === "Körper") {
                return Promise.resolve(null);
            }
            const fakeItem = { _id: 1, type, name, system: {} };
            return Promise.resolve({ ...fakeItem, toObject: () => fakeItem });
        });
    });
    afterEach(() => {
        sandbox.restore();
    });

    describe("Imports from the core rulebook", () => {
        describe("Armor imports", () => {
            let armorCreationStub: SinonStub;
            beforeEach(() => {
                armorCreationStub = sandbox.stub(itemCreator, "createArmor").returns(Promise.resolve({} as any));
                sandbox.stub(ItemImporter, "_folderDialog").returns(Promise.resolve("folderId"));
            });

            it(`should import armor ${Schuppenruestung.testname}`, async () => {
                const text = Schuppenruestung.input;

                await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                expect(armorCreationStub.calledOnce).to.be.true;
                expect(armorCreationStub.lastCall.args[0]).to.deep.equal(Schuppenruestung.expected);
            });
        });
        describe("Spell imports", () => {
            let spellCreationStub: SinonStub;
            beforeEach(() => {
                spellCreationStub = sandbox.stub(itemCreator, "createSpell");
                sandbox.stub(ItemImporter, "_folderDialog").returns(Promise.resolve("folderId"));
                sandbox.stub(ItemImporter, "_skillDialog").returns(Promise.resolve("fightmagic"));
            });

            [Machtexplosion, Maskerade, Stahlhaut].forEach((resource) => {
                it(`should import spell '${resource.testname}'`, async () => {
                    const text = resource.input;

                    await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                    expect(spellCreationStub.calledOnce).to.be.true;
                    expect(spellCreationStub.getCalls()[0].args[0]).to.deep.equal({
                        folder: "folderId",
                        ...resource.expected,
                    });
                });
            });
        });

        describe("Mastery imports", () => {
            let masteryCreationStub: SinonStub;
            beforeEach(() => {
                masteryCreationStub = sandbox.stub(itemCreator, "createMastery").returns(Promise.resolve({} as any));
                sandbox.stub(ItemImporter, "_folderDialog").returns(Promise.resolve("folderId"));
                sandbox.stub(ItemImporter, "_skillDialog").returns(Promise.resolve("fightmagic"));
            });

            it(`should import ${Bannmagie.testname}`, async () => {
                const text = Bannmagie.input;

                await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                expect(masteryCreationStub.calledTwice).to.be.true;
                expect(masteryCreationStub.getCalls()[0].args[0]).to.deep.equal({
                    folder: "folderId",
                    ...Bannmagie.expected[0],
                    system: { availableIn: "fightmagic", skill: "fightmagic", ...Bannmagie.expected[0].system },
                });
                expect(masteryCreationStub.getCalls()[1].args[0]).to.deep.equal({
                    folder: "folderId",
                    ...Bannmagie.expected[1],
                    system: { availableIn: "fightmagic", skill: "fightmagic", ...Bannmagie.expected[1].system },
                });
            });

            it(`should import mastery '${BannendeHand.testname}'`, async () => {
                const text = BannendeHand.input;

                await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                expect(masteryCreationStub.calledOnce).to.be.true;
                expect(masteryCreationStub.getCalls()[0].args[0]).to.deep.equal({
                    folder: "folderId",
                    ...BannendeHand.expected,
                    system: { availableIn: "fightmagic", skill: "fightmagic", ...BannendeHand.expected.system },
                });
            });
        });

        describe("Npc imports", () => {
            type ImportedNpc = Parameters<typeof actorCreator.createNpc>[0] & { items: ImportedItem[] };
            type NpcCreator = { createNpc(data: ImportedNpc): ReturnType<typeof actorCreator.createNpc> };
            let npcCreationStub: sinon.SinonStubbedMember<NpcCreator["createNpc"]>;
            beforeEach(() => {
                npcCreationStub = sandbox.stub<NpcCreator, "createNpc">(actorCreator, "createNpc");
                sandbox.stub(foundryApi, "reportError").callsFake(() => {});
                sandbox.stub(ItemImporter, "_folderDialog").returns(Promise.resolve("folderId"));
                sandbox.stub(ItemImporter, "_skillDialog").returns(Promise.resolve("fightmagic"));
            });
            afterEach(() => sandbox.restore());

            [Baumwandler, Oger, Orkspaeher].forEach((resource) => {
                it(`should import npc ${resource.testname}`, async () => {
                    const text = resource.input;

                    await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                    expect(npcCreationStub.calledOnce).to.be.true;
                    expect(npcCreationStub.lastCall.args[0].system).to.deep.equal(resource.expected.system);
                    expect(npcCreationStub.lastCall.args[0].items).to.deep.equal(resource.expected.items);
                });
            });

            const npc = `Jäger
AUS BEW INT KON MYS STÄ VER WIL
1 4 3 2 1 3 3 2
Fertigkeiten: Athletik 12`;
            const weapons = `Waffen Wert Schaden WGS Reichw. INI Merkmale
Kurzbogen 11 1W10+1 5 Ticks 20 m 7-1W6 Zweihändig
Speer 9 1W6+4 8 Ticks – 7-1W6 Scharf 2`;
            const loot = "Beute: Kurzbogen (8 L), Seil (2 L), Speer (8 L)";

            function importedItems() {
                return npcCreationStub.lastCall.args[0].items.map(({ type, name }) => [type, name]);
            }

            it("keeps ordinary loot alongside weapons listed in both sections", async () => {
                await ItemImporter.pasteEventhandler(new ClipboardEvent(`${npc}\n${weapons}\n${loot}`));

                expect(importedItems()).to.deep.equal([
                    ["weapon", "Kurzbogen"],
                    ["weapon", "Speer"],
                    ["equipment", "Seil"],
                ]);
                expect(npcCreationStub.lastCall.args[0].items[2].system).to.include({ price: "2 L", quantity: 1 });
            });

            it("keeps loot when the weapon lookup only produces NPC attacks", async () => {
                findItem.withArgs("weapon").resolves(null);

                await ItemImporter.pasteEventhandler(new ClipboardEvent(`${npc}\n${weapons}\n${loot}`));

                expect(importedItems()).to.deep.equal([
                    ["npcattack", "Kurzbogen"],
                    ["npcattack", "Speer"],
                    ["equipment", "Kurzbogen"],
                    ["equipment", "Seil"],
                    ["equipment", "Speer"],
                ]);
            });

            it("matches only actual weapons even when loot precedes the weapon table", async () => {
                findItem.withArgs("weapon", "Speer").resolves(null);

                await ItemImporter.pasteEventhandler(new ClipboardEvent(`${npc}\n${loot}\n${weapons}`));

                expect(importedItems()).to.deep.equal([
                    ["equipment", "Seil"],
                    ["equipment", "Speer"],
                    ["weapon", "Kurzbogen"],
                    ["npcattack", "Speer"],
                ]);
            });

            it("matches the full name of the retrieved weapon ignoring case and repeated whitespace", async () => {
                findItem.withArgs("weapon", "Speer").resolves({
                    toObject: () => ({ type: "weapon", name: "Speer der Jagd", system: { price: "15 L" } }),
                });
                const text = `${npc}
Waffen Wert Schaden WGS INI Merkmale
Speer 9 1W6+4 8 Ticks 7-1W6 Scharf 2
Beute: Speer (8 L), Speer der Jagdgilde (12 L), SPEER   der Jagd (8 L)`;

                await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                expect(importedItems()).to.deep.equal([
                    ["weapon", "Speer der Jagd"],
                    ["equipment", "Speer"],
                    ["equipment", "Speer der Jagdgilde"],
                ]);
                expect(npcCreationStub.lastCall.args[0].items[0].system).to.include({ price: "15 L", damage: "1W6+4" });
            });

            it("removes only one matching loot entry per imported weapon", async () => {
                const text = `${npc}
${weapons}
Speer 10 1W6+5 8 Ticks – 7-1W6 Scharf 2
Beute: Speer (8 L), Speer (8 L), Speer (3 L)`;

                await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                expect(importedItems()).to.deep.equal([
                    ["weapon", "Kurzbogen"],
                    ["weapon", "Speer"],
                    ["weapon", "Speer"],
                    ["equipment", "Speer"],
                ]);
                expect(npcCreationStub.lastCall.args[0].items[3].system).to.include({ price: "3 L" });
            });
        });
    });

    describe("Imports from adventure books", () => {
        let npcCreationStub: SinonStub;
        beforeEach(() => {
            npcCreationStub = sandbox.stub(actorCreator, "createNpc").returns(Promise.resolve({} as any));
            sandbox.stub(foundryApi, "reportError").callsFake(() => {});
            sandbox.stub(ItemImporter, "_folderDialog").returns(Promise.resolve("folderId"));
            sandbox.stub(ItemImporter, "_skillDialog").returns(Promise.resolve("fightmagic"));
        });
        afterEach(() => sandbox.restore());

        //This input comes with a mangled attribute table. We cannot reliably reconstruct the attributes and derived
        //attributes here.
        [Vorarbeiter, Regenbogenschwinge].forEach((resource) => {
            it(`should import npc ${resource.testname}`, async () => {
                const text = resource.input;

                await ItemImporter.pasteEventhandler(new ClipboardEvent(text));

                expect(npcCreationStub.calledOnce).to.be.true;
                expect(npcCreationStub.lastCall.args[0].system.biography).equals(resource.expected.system.biography);
                expect(
                    Object.values(npcCreationStub.lastCall.args[0].system.attributes).map((a: any) => a.value)
                ).not.all.members([0]);
                expect(
                    Object.values(npcCreationStub.lastCall.args[0].system.derivedAttributes).map((a: any) => a.value)
                ).not.all.members([0]);
                expect(npcCreationStub.lastCall.args[0].system.skills).to.deep.equal(resource.expected.system.skills);
                expect(npcCreationStub.lastCall.args[0].items).to.deep.equal(resource.expected.items);
            });
        });
    });
});
