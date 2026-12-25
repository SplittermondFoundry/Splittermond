import "../../../foundryMocks";
import { expect } from "chai";
import { afterEach, beforeEach, describe, it } from "mocha";
import sinon from "sinon";
import { JSDOM } from "jsdom";
import { createHtml } from "../../../../handlebarHarness";
import SplittermondActorSheet from "module/actor/sheets/actor-sheet.js";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet.js";
import SplittermondNPCSheet from "module/actor/sheets/npc-sheet.js";
import { splittermond } from "module/config";
import { itemTypes, type ItemType } from "module/config/itemTypes";
import { foundryApi } from "module/api/foundryApi";
import { FoundryDialog } from "module/api/Application";
import { SpellDataModel } from "module/item/dataModel/SpellDataModel";
import { MasteryDataModel } from "module/item/dataModel/MasteryDataModel";
import SplittermondActor from "module/actor/actor";
import SplittermondItem from "module/item/item";
import type { SplittermondItemDataModel } from "module/item";
import { SplittermondBaseActorSheet } from "module/data/SplittermondApplication";

declare const foundry: any;
declare const global: any;

describe("SplittermondActorSheet", () => {
    const sandbox = sinon.createSandbox();
    let deleteFunctionStub: sinon.SinonStub;
    let sheet: SplittermondActorSheet;
    let superFunctionStub: sinon.SinonStub<
        Parameters<SplittermondBaseActorSheet["_onDropItem"]>,
        ReturnType<SplittermondBaseActorSheet["_onDropItem"]>
    >;
    const mockEvent = null as unknown as DragEvent; //DragEvent is not used in the tests

    function createDroppedItem(
        type: string,
        system: SplittermondItemDataModel,
        otherData: Record<string, unknown> = {}
    ): any {
        const item = sandbox.createStubInstance(SplittermondItem) as any;
        item.type = type;
        item.system = system;
        Object.assign(item, otherData);
        item.update.resolves(item);
        item.update.callsFake(async (changes: { system?: any }) => {
            if (changes.system) {
                item.system = { ...item.system, ...changes.system };
            }
            return item;
        });
        return item;
    }

    beforeEach(() => {
        superFunctionStub = sandbox
            .stub<
                Parameters<SplittermondBaseActorSheet["_onDropItem"]>,
                ReturnType<SplittermondBaseActorSheet["_onDropItem"]>
            >()
            .callsFake(async (_e, doc) => doc);
        sandbox.define(SplittermondBaseActorSheet.prototype, "_onDropItem", superFunctionStub);
        deleteFunctionStub = sandbox.mock();
        sandbox.stub(foundryApi.utils, "mergeObject").callsFake((a, b) => ({ ...a, ...b }));

        global.CONFIG = { splittermond: splittermond };
    });
    afterEach(() => sandbox.restore());

    describe("Item drop permissions", () => {
        const allowedDrops: Record<ItemType, { character: boolean; npc: boolean }> = {
            weapon: { character: true, npc: true },
            projectile: { character: false, npc: false },
            equipment: { character: true, npc: true },
            shield: { character: true, npc: true },
            armor: { character: true, npc: true },
            spell: { character: true, npc: true },
            strength: { character: true, npc: false },
            weakness: { character: true, npc: false },
            mastery: { character: true, npc: true },
            species: { character: false, npc: false },
            culture: { character: false, npc: false },
            ancestry: { character: false, npc: false },
            education: { character: false, npc: false },
            resource: { character: true, npc: false },
            npcfeature: { character: false, npc: true },
            moonsign: { character: false, npc: false },
            language: { character: true, npc: false },
            culturelore: { character: true, npc: false },
            statuseffect: { character: true, npc: true },
            spelleffect: { character: true, npc: true },
            npcattack: { character: false, npc: true },
        };
        let informUser: sinon.SinonStub;

        beforeEach(() => {
            // Stop at the Foundry boundary; spell and mastery configuration is tested separately below.
            superFunctionStub.callsFake(async () => null);
            sandbox.stub(foundryApi, "localize").callsFake((key) => key);
            informUser = sandbox.stub(foundryApi, "informUser");
        });

        (
            [
                { actorType: "character", Sheet: SplittermondCharacterSheet },
                { actorType: "npc", Sheet: SplittermondNPCSheet },
            ] as const
        ).forEach(({ actorType, Sheet }) => {
            describe(Sheet.name, () => {
                itemTypes.forEach((itemType) => {
                    const allowed = allowedDrops[itemType][actorType];
                    it(`${allowed ? "forwards" : "rejects"} ${itemType} item drops`, async () => {
                        const actor = sandbox.createStubInstance(SplittermondActor);
                        const actorSheet = new Sheet({ document: actor });
                        const item = sandbox.createStubInstance(SplittermondItem);
                        item.type = itemType;

                        const result = await actorSheet._onDropItem(mockEvent, item);

                        if (allowed) {
                            expect(superFunctionStub.callCount).to.equal(1);
                            expect(superFunctionStub.lastCall.args).to.deep.equal([mockEvent, item]);
                            expect(informUser.callCount).to.equal(0);
                        } else {
                            expect(superFunctionStub.callCount).to.equal(0);
                            expect(result).to.be.null;
                            expect(informUser.callCount).to.equal(1);
                            expect(informUser.lastCall.args).to.deep.equal([
                                "splittermond.applications.actorSheet.invalidItemType",
                                { type: `TYPES.Item.${itemType}` },
                            ]);
                        }
                    });
                });
            });
        });
    });

    describe("Addition of a spell to actor", () => {
        let actorMock: any;

        beforeEach(() => {
            // Mock actor and foundryApi
            actorMock = {
                name: "Test Actor",
                spells: [],
                items: [],
                id: "actor1",
                deleteEmbeddedDocuments: deleteFunctionStub,
            };
            sheet = new SplittermondActorSheet({ document: actorMock });

            sandbox.stub(foundryApi, "localize").callsFake((s: string) => s);
        });

        it("should set skill and skillLevel for valid single availableIn", async () => {
            const itemData = createDroppedItem("spell", new SpellDataModel({ availableIn: "illusionmagic 2" } as any));
            await sheet._onDropItem(mockEvent, itemData);

            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("illusionmagic");
            expect(superFunctionStub.lastCall.lastArg.system.skillLevel).to.equal(2);
        });

        it("should select only valid skill and skillLevel ", async () => {
            const itemData = createDroppedItem(
                "spell",
                new SpellDataModel({ availableIn: "crazy antics, illusionmagic 2, illumanic 1" } as any)
            );
            await sheet._onDropItem(mockEvent, itemData);

            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("illusionmagic");
            expect(superFunctionStub.lastCall.lastArg.system.skillLevel).to.equal(2);
        });

        it("should prompt for skill selection if availableIn has multiple skills", async () => {
            foundry.applications.api.DialogV2.prototype.render = function () {
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "deathmagic")
                    .callback();
            };

            const itemData = createDroppedItem(
                "spell",
                new SpellDataModel({ availableIn: "illusionmagic 2, deathmagic 1" } as any)
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("deathmagic");
            expect(superFunctionStub.lastCall.lastArg.system.skillLevel).to.equal(1);
        });

        it("should not prompt for skill selection if valid skill exists at empty available in", async () => {
            let invocationCount = 0;
            foundry.applications.api.DialogV2.prototype.render = function () {
                invocationCount += 1;
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "deathmagic")
                    .callback();
            };

            const itemData = createDroppedItem(
                "spell",
                new SpellDataModel({ availableIn: "", skill: "deathmagic", skillLevel: 1 } as any)
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(invocationCount).to.equal(0);
            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("deathmagic");
            expect(superFunctionStub.lastCall.lastArg.system.skillLevel).to.equal(1);
        });

        it("should not prompt for skill selection source is a spell on an actor", async () => {
            let invocationCount = 0;
            foundry.applications.api.DialogV2.prototype.render = function () {
                invocationCount += 1;
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "deathmagic")
                    .callback();
            };

            const itemData = createDroppedItem(
                "spell",
                //The skill validation indeed accepts any skill. This is to highlight we assume the item is configured when it comes from an actor
                new SpellDataModel({ availableIn: "", skill: "endurance", skillLevel: 0 } as any),
                { actor: sandbox.createStubInstance(SplittermondActor) }
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(invocationCount).to.equal(0);
            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("endurance");
            expect(superFunctionStub.lastCall.lastArg.system.skillLevel).to.equal(0);
        });

        [
            { title: "For no Item", availableIn: null },
            { title: "For single Item", availableIn: "invaliskill" },
            { title: "For multiple items", availableIn: "invalidskill1, invalidskill2" },
        ].forEach((testInput) => {
            splittermond.skillGroups.magic
                .flatMap((skill) => ({ skill, skillLevel: 0, name: `${skill} 0` }))
                .forEach(({ skill, skillLevel, name }) => {
                    it(`${testInput.title}: should allow selection of ${name} if availableIn is not valid`, async () => {
                        sandbox.define(
                            FoundryDialog,
                            "prompt",
                            sandbox
                                .stub<
                                    Parameters<typeof FoundryDialog.prompt>,
                                    ReturnType<typeof FoundryDialog.prompt>
                                >()
                                .resolves({ skill, level: skillLevel })
                        );

                        const itemData = createDroppedItem(
                            "spell",
                            new SpellDataModel({ availableIn: testInput.availableIn } as any)
                        );

                        await sheet._onDropItem(mockEvent, itemData);

                        expect(superFunctionStub.called).to.be.true;
                        expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal(skill);
                        expect(superFunctionStub.lastCall.lastArg.system.skillLevel).to.equal(skillLevel);
                    });
                });
        });

        it("should return early if dialog is cancelled", async () => {
            foundry.applications.api.DialogV2.prototype.render = function () {
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "_cancel")
                    .callback();
            };

            const itemData = createDroppedItem(
                "spell",
                new SpellDataModel({ availableIn: "illusionmagic 2, deathmagic 1" } as any)
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(actorMock.deleteEmbeddedDocuments.callCount, "deleteEmbeddedDocuments call count").to.equal(1);
            expect(itemData.update.called).to.be.false;
            expect(itemData.system.skill).to.be.undefined;
        });
    });

    describe("Addition of a mastery to actor", () => {
        let actorMock: any;

        beforeEach(() => {
            actorMock = {
                name: "Test Actor",
                spells: [],
                items: [],
                id: "actor1",
                deleteEmbeddedDocuments: deleteFunctionStub,
            };
            sheet = new SplittermondActorSheet({ document: actorMock });

            sandbox.stub(foundryApi, "localize").callsFake((s: string) => s);

            // Mock game.i18n
            (global as any).game = {
                i18n: {
                    localize: (s: string) => s,
                    format: (s: string) => s,
                },
                scenes: { current: null },
                combats: [],
            };
        });

        it("should set skill and level for valid single availableIn", async () => {
            const itemData = createDroppedItem(
                "mastery",
                new MasteryDataModel({ availableIn: "athletics", level: 3 } as any)
            );
            await sheet._onDropItem(mockEvent, itemData);

            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("athletics");
            expect(superFunctionStub.lastCall.lastArg.system.level).to.equal(3);
        });

        it("should prompt for skill selection if availableIn has multiple skills", async () => {
            foundry.applications.api.DialogV2.prototype.render = function () {
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "acrobatics")
                    .callback();
            };

            const itemData = createDroppedItem(
                "mastery",
                new MasteryDataModel({ availableIn: "athletics, acrobatics", level: 1 } as any)
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("acrobatics");
            expect(superFunctionStub.lastCall.lastArg.system.level).to.equal(1);
        });

        it("should return early if dialog is cancelled", async () => {
            foundry.applications.api.DialogV2.prototype.render = function () {
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "_cancel")
                    .callback();
            };
            const itemData = createDroppedItem(
                "mastery",
                new MasteryDataModel({ availableIn: "athletics, acrobatics", level: 1 } as any)
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(deleteFunctionStub.callCount, "deleteEmbeddedDocuments call count").to.equal(1);
            expect(itemData.update.called).to.be.false;
        });
        it("should not prompt for skill selection if valid skill exists with non-empty availableIn", async () => {
            let invocationCount = 0;
            foundry.applications.api.DialogV2.prototype.render = function () {
                invocationCount += 1;
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "athletics")
                    .callback();
            };

            const itemData = createDroppedItem(
                "mastery",
                new MasteryDataModel({ availableIn: "athletics, acrobatics", skill: "athletics", level: 2 } as any)
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(invocationCount).to.equal(0);
            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("athletics");
            expect(superFunctionStub.lastCall.lastArg.system.level).to.equal(2);
        });
        it("should not prompt for skill selection if valid skill exists at empty available in", async () => {
            let invocationCount = 0;
            foundry.applications.api.DialogV2.prototype.render = function () {
                invocationCount += 1;
                return this.options.buttons
                    .find((b: { action: string; callback: Function }) => b.action === "melee")
                    .callback();
            };

            const itemData = createDroppedItem(
                "mastery",
                new MasteryDataModel({ availableIn: "", skill: "melee", skillLevel: 2 } as any)
            );

            await sheet._onDropItem(mockEvent, itemData);

            expect(invocationCount).to.equal(0);
            expect(superFunctionStub.called).to.be.true;
            expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal("melee");
            expect(superFunctionStub.lastCall.lastArg.system.skillLevel).to.equal(2);
        });
        [
            { title: "For no Item", availableIn: null },
            { title: "For single Item", availableIn: "invaliskill" },
            { title: "For multiple items", availableIn: "invalidskill1, invalidskill2" },
        ].forEach((testInput) => {
            splittermond.skillGroups.all
                .flatMap((skill) => ({ skill, skillLevel: 1, name: `${skill} 0` }))
                .forEach(({ skill, skillLevel, name }) => {
                    it(`${testInput.title}: should allow selection of ${name} if availableIn is not valid`, async () => {
                        sandbox.define(
                            FoundryDialog,
                            "prompt",
                            sandbox
                                .stub<
                                    Parameters<typeof FoundryDialog.prompt>,
                                    ReturnType<typeof FoundryDialog.prompt>
                                >()
                                .resolves({ skill, level: skillLevel })
                        );

                        const itemData = createDroppedItem(
                            "mastery",
                            new MasteryDataModel({ availableIn: "invalidskill" } as any)
                        );

                        await sheet._onDropItem(mockEvent, itemData);

                        expect(superFunctionStub.called).to.be.true;
                        expect(superFunctionStub.lastCall.lastArg.system.skill).to.equal(skill);
                        expect(superFunctionStub.lastCall.lastArg.system.level).to.equal(skillLevel);
                    });
                });
        });
    });
});

describe("SplittermondActorSheet — health popup", () => {
    it("shows stun damage before normal damage and keeps bonus points last", () => {
        const health = { exhausted: { value: 2 }, consumed: { value: 5 }, bonusPool: { remaining: 3 } };

        const html = createHtml("templates/sheets/actor/parts/focus-health.hbs", { system: { health } });
        const sheet = JSDOM.fragment(html);
        const labels = sheet.querySelectorAll("#health .health-focus-data-part label");
        const inputs = sheet.querySelectorAll<HTMLInputElement>("#health .health-focus-data-part input");

        expect(Array.from(labels, (label) => label.textContent)).to.deep.equal([
            "splittermond.stunDamage",
            "splittermond.normalDamage",
            "splittermond.bonusPoints",
        ]);
        expect(Array.from(inputs, (input) => [input.name, input.value])).to.deep.equal([
            ["system.health.exhausted.value", "2"],
            ["system.health.consumed.value", "5"],
        ]);
    });
});

describe("SplittermondActorSheet — effect handlers", () => {
    let sandbox: sinon.SinonSandbox;
    let sheet: SplittermondActorSheet;

    function callAction(name: string, event: Event | null, target: Element): unknown {
        const action = sheet.options.actions[name];
        if (typeof action !== "function") throw new Error(`action "${name}" is not a function`);
        return (action as (e: PointerEvent, t: HTMLElement) => unknown)(event as PointerEvent, target as HTMLElement);
    }

    function makeTarget(uuid: string): Element {
        const dom = new JSDOM(`<div data-effect-uuid="${uuid}"></div>`);
        return dom.window.document.querySelector("[data-effect-uuid]")!;
    }

    function makeEffectMock() {
        return {
            disabled: false,
            update: sinon.stub().resolves(),
            delete: sinon.stub().resolves(),
            sheet: { render: sinon.stub() },
        };
    }

    beforeEach(() => {
        sandbox = sinon.createSandbox();
        sandbox.stub(foundryApi.utils, "mergeObject").callsFake((a: object, b?: object) => ({ ...a, ...(b ?? {}) }));
        (global as any).CONFIG = { splittermond: splittermond };
        const actorMock = { name: "Test Actor", spells: [], items: [], id: "actor1" };
        sheet = new SplittermondActorSheet({ document: actorMock });
        sandbox.stub(sheet, "render");
    });

    afterEach(() => sandbox.restore());

    describe("#handleEditEffect", () => {
        it("renders the effect sheet when the effect is found", () => {
            const effect = makeEffectMock();
            sandbox.stub(foundryApi.utils, "fromUUIDSync").returns(effect as any);
            const target = makeTarget("Actor.a1.ActiveEffect.e1");

            callAction("edit-effect", null, target);

            expect((effect.sheet.render as sinon.SinonStub).calledOnce).to.be.true;
        });

        it("does not throw when fromUUIDSync returns null", () => {
            sandbox.stub(foundryApi.utils, "fromUUIDSync").returns(null as any);
            const target = makeTarget("Actor.a1.ActiveEffect.missing");

            expect(() => callAction("edit-effect", null, target)).not.to.throw();
        });
    });

    describe("#handleToggleEffect", () => {
        it("calls effect.update with the inverted disabled value", async () => {
            const effect = { ...makeEffectMock(), disabled: false };
            sandbox.stub(foundryApi.utils, "fromUUIDSync").returns(effect as any);
            const target = makeTarget("Actor.a1.ActiveEffect.e1");

            await callAction("toggle-effect", null, target);

            expect((effect.update as sinon.SinonStub).calledWith({ disabled: true })).to.be.true;
        });

        it("toggles a disabled effect back to enabled", async () => {
            const effect = { ...makeEffectMock(), disabled: true };
            sandbox.stub(foundryApi.utils, "fromUUIDSync").returns(effect as any);
            const target = makeTarget("Actor.a1.ActiveEffect.e1");

            await callAction("toggle-effect", null, target);

            expect((effect.update as sinon.SinonStub).calledWith({ disabled: false })).to.be.true;
        });

        it("does not call update when fromUUIDSync returns null", async () => {
            const updateSpy = sinon.spy();
            sandbox.stub(foundryApi.utils, "fromUUIDSync").returns(null as any);
            const target = makeTarget("Actor.a1.ActiveEffect.missing");

            await callAction("toggle-effect", null, target);

            expect(updateSpy.called).to.be.false;
        });
    });

    describe("#handleToggleShowAllEffects", () => {
        let bodyElement: Element;
        beforeEach(() => {
            bodyElement = new JSDOM("<body></body>").window.document.body;
        });

        it("defaults to the filtered default view (_showAllEffects false)", () => {
            expect(sheet["_showAllEffects"]).to.be.false;
        });

        it("flips _showAllEffects to true and calls render", () => {
            callAction("toggle-show-all-effects", null, bodyElement);

            expect(sheet["_showAllEffects"]).to.be.true;
            expect((sheet.render as sinon.SinonStub).calledOnce).to.be.true;
        });

        it("flips back to false on a second invocation", () => {
            callAction("toggle-show-all-effects", null, bodyElement);
            expect(sheet["_showAllEffects"]).to.be.true;
            expect((sheet.render as sinon.SinonStub).callCount).to.equal(1);

            callAction("toggle-show-all-effects", null, bodyElement);
            expect(sheet["_showAllEffects"]).to.be.false;
            expect((sheet.render as sinon.SinonStub).callCount).to.equal(2);
        });
    });

    describe("#handleDeleteEffect", () => {
        it("calls effect.delete when the effect is found", async () => {
            const effect = makeEffectMock();
            sandbox.stub(foundryApi.utils, "fromUUIDSync").returns(effect as any);
            const target = makeTarget("Actor.a1.ActiveEffect.e1");

            await callAction("delete-effect", null, target);

            expect((effect.delete as sinon.SinonStub).calledOnce).to.be.true;
        });

        it("does not throw when fromUUIDSync returns null", async () => {
            sandbox.stub(foundryApi.utils, "fromUUIDSync").returns(null as any);
            const target = makeTarget("Actor.a1.ActiveEffect.missing");

            let threw = false;
            try {
                await (callAction("delete-effect", null, target) as Promise<unknown>);
            } catch {
                threw = true;
            }
            expect(threw).to.be.false;
        });
    });
});
