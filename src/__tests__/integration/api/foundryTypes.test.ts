import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";
import { actorCreator } from "module/data/EntityCreator";
import { ChatMessage, type FoundryChatMessage } from "../../../module/api/ChatMessage";
import { fields } from "module/data/SplittermondDataModel";
import SplittermondCombat from "module/combat/combat";
import { CharacterDataModel } from "module/actor/dataModel/CharacterDataModel";
import SplittermondCharacterSheet from "../../../module/actor/sheets/character-sheet";
import { Modifier } from "module/activeEffect";
import { of } from "module/modifiers/expressions/scalar";
import {
    deleteTestCombats,
    deleteTestMessages,
    withActiveEffect,
    withActor,
    withPlayer,
    withScene,
    withUnlinkedToken,
} from "../fixtures";
import { type FoundryCombatant, type FoundryScene, User } from "module/api/foundryTypes";
import type SplittermondActor from "module/actor/actor";

declare const game: any;
declare const Combat: any;
declare const Combatant: {
    new (data?: Partial<FoundryCombatant>): FoundryCombatant;
    defineSchema(): Record<string, unknown>;
};
declare const ActiveEffect: any;
declare const Macro: any;
declare const canvas: { ready: boolean };

export function foundryTypeDeclarationsTest(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach, before, after } = context;

    describe("ChatMessage", () => {
        let message: FoundryChatMessage;
        before(async () => {
            message = await foundryApi.createChatMessage({ type: "base", content: "Quench API message" });
        });
        after(async () => {
            if (message) await deleteTestMessages([message.id]);
        });
        it("should be a class", () => {
            expect(typeof ChatMessage).to.equal("function");
        });
        it("searches live chat documents by predicate", () => {
            expect(foundryApi.messages.some((entry) => entry === message)).to.equal(true);
            expect(foundryApi.messages.some(() => false)).to.equal(false);
        });

        (
            [
                ["id", "string"],
                ["content", "string"],
                ["type", "string"],
                ["uuid", "string"],
                ["system", "object"],
                ["whisper", "object"],
                ["isOwner", "boolean"],
                ["visible", "boolean"],
                ["hasPlayerOwner", "boolean"],
                ["timestamp", "number"],
            ] as const
        ).forEach(([property, type]) => {
            it(`should have a ${type} property ${property}`, () => {
                expect(message, `Chat message ${message.id} does not have ${property}`).to.have.property(property);
                expect(typeof message[property], `chat message property ${property} is not ${type}`).to.equal(type);
            });
        });

        ["prepareBaseData", "prepareDerivedData", "toObject", "getFlag", "updateSource", "applyRollMode"].forEach(
            (property) => {
                it(`should have a method ${property}`, () => {
                    expect(ChatMessage.prototype, `Chat message prototype does not have ${property}`).to.have.property(
                        property
                    );
                    expect(
                        typeof ChatMessage.prototype[property as keyof typeof ChatMessage.prototype],
                        `chat message property ${property} is not a function`
                    ).to.equal("function");
                });
            }
        );
        ([["timestamp", fields.NumberField]] as const).forEach(([name, type]) => {
            it("should have a schema property ${name}", () => {
                expect(ChatMessage.defineSchema(), `Item schema contains ${name}`).to.have.property(name);
                expect((ChatMessage.defineSchema() as any)[name], `${name} is of correct type`).to.be.instanceOf(type);
            });
        });
    });
    describe("Item", () => {
        let item: FoundryDocument;
        before(async () => {
            item = await Item.create({ type: "weapon", name: "Quench API item" });
        });
        after(async () => {
            if (item) await Item.deleteDocuments([item.id]);
        });
        it("should be a class", () => {
            expect(typeof Item).to.equal("function");
        });

        (
            [
                ["img", "string"],
                ["name", "string"],
                ["type", "string"],
                ["uuid", "string"],
                ["system", "object"],
                ["folder", "object"],
                ["isOwner", "boolean"],
                ["visible", "boolean"],
                ["hasPlayerOwner", "boolean"],
            ] as const
        ).forEach(([property, type]) => {
            it(`should have a ${type} property ${property}`, () => {
                expect(item, `Item ${item.id} does not have ${property}`).to.have.property(property);
                expect(typeof item[property as keyof typeof item], `item property ${property} is not ${type}`).to.equal(
                    type
                );
            });
        });

        ["prepareBaseData", "prepareDerivedData", "toObject", "getFlag", "setFlag", "updateSource"].forEach(
            (property) => {
                it(`should have a method ${property}`, () => {
                    expect(Item.prototype, `Item prototype does not have ${property}`).to.have.property(property);
                    expect(
                        typeof Item.prototype[property as keyof typeof Item.prototype],
                        `item property ${property} is not a function`
                    ).to.equal("function");
                });
            }
        );

        (
            [
                ["sort", fields.NumberField],
                ["type", fields.StringField],
            ] as const
        ).forEach(([name, type]) => {
            it("should have a schema property ${name}", () => {
                expect(Item.defineSchema(), `Item schema contains ${name}`).to.have.property(name);
                expect((Item.defineSchema() as any)[name], `${name} is of correct type`).to.be.instanceOf(type);
            });
        });
    });

    describe("Actor", () => {
        let actor: SplittermondActor;
        before(async () => {
            actor = await actorCreator.createCharacter({
                type: "character",
                name: "Test Character",
                system: {},
            });
        });
        after(async () => {
            await Actor.deleteDocuments([actor.id]);
        });
        (
            [
                ["img", "string"],
                ["name", "string"],
                ["type", "string"],
                ["uuid", "string"],
                ["folder", "object"],
                ["inCombat", "boolean"],
                ["isToken", "boolean"],
                ["isOwner", "boolean"],
                ["visible", "boolean"],
                ["hasPlayerOwner", "boolean"],
            ] as const
        ).forEach(([property, type]) => {
            it(`should have a property ${property} of type ${type}`, () => {
                expect(actor, `Actor ${actor.id} does not have ${property}`).to.have.property(property);
                expect(typeof actor[property], `Wrong type of actor property ${property}`).to.equal(type);
            });
        });
        (
            [
                ["system", CharacterDataModel],
                ["sheet", SplittermondCharacterSheet],
            ] as const
        ).forEach(([property, type]) => {
            it(`should have property ${property} of complex type`, () => {
                expect(actor, `Actor ${actor.id} does not have ${property}`).to.have.property(property);
                expect(actor[property], `actor property ${property} is not an object`).to.be.instanceof(type);
            });
        });
        [
            "prepareBaseData",
            "prepareDerivedData",
            "toObject",
            "setFlag",
            "getFlag",
            "updateSource",
            "testUserPermission",
            "applyActiveEffects",
            "allApplicableEffects",
        ].forEach((property) => {
            it(`should have a method ${property}`, () => {
                expect(actor, `Actor prototype does not have ${property}`).to.have.property(property);
                expect(typeof actor[property], `actor property ${property} is not a function`).to.equal("function");
            });
        });
    });

    describe("Compendium Packs", () => {
        it("should have well formed compendium data", function () {
            const underTest = foundryApi.collections.packs;
            if (underTest.size === 0) {
                this.skip();
            }
            underTest.forEach((pack) => {
                expect(pack.name, `Pack does not have a name`).to.be.a("string");
                expect(pack.metadata, `Pack ${pack.name} does not have metadata`).to.be.a("object");
                expect(pack.index, `Pack ${pack.name} does not have an index`).to.be.a("Map");
                expect(pack.documentName, `Pack ${pack.name}index does not have a documentName`).to.be.a("string");
            });
        });

        it("should have a method called getIndex", () => {
            expect(
                game.packs.find(() => true),
                `compendium collection prototype does not have getIndex`
            ).to.have.property("getIndex");
            expect(game.packs.find(() => true).getIndex).to.be.a("function");
        });

        it("should expose locked and title accessors and a getDocuments method on every pack", () => {
            foundryApi.collections.packs.forEach((pack) => {
                expect(pack.locked, `Pack ${pack.name} does not have a 'locked' accessor`).to.be.a("boolean");
                expect(pack.title, `Pack ${pack.name} does not have a 'title' accessor`).to.be.a("string");
                expect(pack.getDocuments, `Pack ${pack.name} does not have a 'getDocuments' method`).to.be.a(
                    "function"
                );
            });
        });
    });

    describe("ActiveEffect", () => {
        it(
            "exposes the configured defeated status on the actor's effect",
            withActiveEffect(
                { name: "Defeated", statuses: [CONFIG.specialStatusEffects.DEFEATED] },
                async (effect, actor) => {
                    expect(foundryApi.defeatedStatusId).to.be.a("string").and.not.empty;
                    expect(effect.statuses.has(foundryApi.defeatedStatusId)).to.be.true;
                    expect(effect.parent).to.equal(actor);
                }
            )
        );

        const activeEffectData = {
            name: "Integration Test Effect",
            type: "modifier",
            system: {
                modifiers: [
                    Modifier.init("skills", of(1), {
                        name: "Integration Test",
                        type: "innate",
                        skill: "acrobatics",
                    }),
                ],
                costModifiers: [],
            },
        };

        it("should be a class", () => {
            expect(typeof ActiveEffect).to.equal("function");
        });

        it(
            "should have declared properties",
            withActiveEffect(activeEffectData, async (effect) => {
                ["id", "uuid", "name", "origin", "transfer", "disabled", "changes"].forEach((property) => {
                    expect(effect, `ActiveEffect does not have ${property}`).to.have.property(property);
                });
                expect(effect.transfer).to.be.a("boolean");
                expect(effect.disabled).to.be.a("boolean");
                expect(effect.changes).to.be.an("array");
                expect(typeof effect.id).to.equal("string");
                expect(typeof effect.uuid).to.equal("string");
                expect(typeof effect.name).to.equal("string");
            })
        );

        it(
            "should expose declared accessors",
            withActiveEffect(activeEffectData, async (effect) => {
                expect(effect.isSuppressed).to.be.a("boolean");
                expect(effect.item).to.be.null;
                expect(effect.actor).to.be.instanceOf(Actor);
            })
        );

        it(
            "should have declared methods",
            withActiveEffect(activeEffectData, async (effect) => {
                ["getFlag", "setFlag", "update"].forEach((method) => {
                    expect(effect, `ActiveEffect does not have ${method}`).to.have.property(method);
                    expect(typeof effect[method as keyof typeof effect], `${method} is not a function`).to.equal(
                        "function"
                    );
                });
            })
        );

        it(
            "should have inherited document methods",
            withActiveEffect(activeEffectData, async (effect) => {
                ["prepareBaseData", "prepareDerivedData", "updateSource", "toObject"].forEach((method) => {
                    expect(effect, `ActiveEffect does not have ${method}`).to.have.property(method);
                    expect(typeof effect[method as keyof typeof effect], `${method} is not a function`).to.equal(
                        "function"
                    );
                });
            })
        );

        it(
            "should return a drag-data object with type and uuid via toDragData",
            withActiveEffect(activeEffectData, async (effect) => {
                const dragData = effect.toDragData() as { type: string; uuid: string };
                expect(dragData).to.be.an("object");
                expect(dragData).to.not.be.null;
                expect(dragData.type, "drag data type is ActiveEffect").to.equal("ActiveEffect");
                expect(dragData.uuid, "drag data uuid is the effect uuid").to.equal(effect.uuid);
            })
        );

        it("should provide static defineSchema with expected keys", () => {
            expect(ActiveEffect, "ActiveEffect class does not have defineSchema").to.have.property("defineSchema");
            expect(ActiveEffect.defineSchema, "ActiveEffect.defineSchema is not a function").to.be.a("function");
            const schema = ActiveEffect.defineSchema();
            ["disabled", "duration", "transfer"].forEach((key) => {
                expect(schema, `ActiveEffect schema does not contain ${key}`).to.have.property(key);
            });
        });
        describe("ActiveEffect duration", () => {
            (
                [
                    ["expired", fields.BooleanField],
                    ["expiry", fields.StringField],
                    ["units", fields.StringField],
                ] as const
            ).forEach(([key, type]) => {
                it(`should provide duration with ${key}`, () => {
                    expect(ActiveEffect, "ActiveEffect class does not have defineSchema").to.have.property(
                        "defineSchema"
                    );
                    expect(ActiveEffect.defineSchema, "ActiveEffect.defineSchema is not a function").to.be.a(
                        "function"
                    );
                    const schema = ActiveEffect.defineSchema().duration.fields; //Schema field types store their fields in a "fields" property
                    expect(schema, `ActiveEffect schema does not contain ${key}`).to.have.property(key);
                    expect((schema as any)[key], `${key} is not of type`).to.be.instanceOf(type);
                });
            });
            it(
                "should have a property called label",
                withActiveEffect(activeEffectData, async (effect) => {
                    expect(effect.duration.label).be.a("string").with.length.greaterThan(0);
                })
            );

            it(
                "should have a property called remaining",
                withActiveEffect(activeEffectData, async (effect) => {
                    expect(effect.duration.remaining).to.equal(Number.POSITIVE_INFINITY);
                })
            );
        });

        describe("ActiveEffect start", () => {
            it("should provide a top-level start schema field", () => {
                expect(ActiveEffect, "ActiveEffect class does not have defineSchema").to.have.property("defineSchema");
                expect(ActiveEffect.defineSchema, "ActiveEffect.defineSchema is not a function").to.be.a("function");
                const schema = ActiveEffect.defineSchema();
                expect(schema, "ActiveEffect schema does not contain start").to.have.property("start");
            });

            (
                [
                    ["combat", fields.StringField],
                    ["combatant", fields.StringField],
                    ["initiative", fields.NumberField],
                    ["round", fields.NumberField],
                    ["time", fields.NumberField],
                    ["turn", fields.NumberField],
                ] as const
            ).forEach(([key, type]) => {
                it(`should provide start with ${key}`, () => {
                    expect(ActiveEffect, "ActiveEffect class does not have defineSchema").to.have.property(
                        "defineSchema"
                    );
                    expect(ActiveEffect.defineSchema, "ActiveEffect.defineSchema is not a function").to.be.a(
                        "function"
                    );
                    const schema = ActiveEffect.defineSchema().start.fields;
                    expect(schema, `ActiveEffect start schema does not contain ${key}`).to.have.property(key);
                    expect((schema as any)[key], `${key} is not of type`).to.be.instanceOf(type);
                });
            });

            it(
                "should have a method called updateDuration",
                withActiveEffect(activeEffectData, async (effect) => {
                    expect(effect.updateDuration, "ActiveEffect does not have updateDuration").to.be.a("function");
                    const duration = effect.updateDuration();
                    expect(duration, "updateDuration result does not have remaining").to.have.property("remaining");
                    expect(typeof duration.remaining, "updateDuration remaining is not a number").to.equal("number");
                    expect(duration, "updateDuration result does not have expired").to.have.property("expired");
                    expect(duration, "updateDuration result does not have label").to.have.property("label");
                    expect(duration, "updateDuration result does not have value").to.have.property("value");
                    expect(duration, "updateDuration result does not have units").to.have.property("units");
                })
            );
        });
    });

    describe("Scene", () => {
        it(
            "resolves view with the requested scene's canvas ready",
            withScene(async (scene) => {
                await scene.view();

                expect(foundryApi.currentScene?.id, "The requested scene is viewed").to.equal(scene.id);
                expect(canvas.ready, "The canvas is ready when view resolves").to.be.true;
            })
        );

        it(
            "provides finite positive canvas dimensions before the scene is viewed",
            withScene(async (scene) => {
                expect(foundryApi.currentScene?.id, "The fixture scene has not been viewed").not.to.equal(scene.id);

                const { width, height } = scene.dimensions;

                expect(width, "Unviewed scene canvas width").to.be.a("number").and.finite.and.greaterThan(0);
                expect(height, "Unviewed scene canvas height").to.be.a("number").and.finite.and.greaterThan(0);
            })
        );
    });

    describe("Token", () => {
        it("should be a class", () => {
            expect(typeof Token).to.equal("function");
        });

        ["document", "controlled"].forEach((property) => {
            it(
                `should have a property called ${property}`,
                withUnlinkedToken(async (sampleToken) => {
                    await (sampleToken.parent as FoundryScene).view();
                    const token = sampleToken.object;
                    expect(token, "Token is drawn on its scene").to.exist;
                    expect(token, `Token does not have ${property}`).to.have.property(property);
                    expect(
                        typeof token[property as keyof typeof token],
                        `Token property ${property} is a function`
                    ).to.not.equal("function");
                })
            ).timeout(5000);
        });

        ["_onHoverOut", "_onHoverIn", "control"].forEach((property) => {
            it(`should have a method called ${property}`, () => {
                expect(Token.prototype, `Token prototype does not have ${property}`).to.have.property(property);
                expect(
                    typeof Token.prototype[property as keyof typeof Token.prototype],
                    `Token property ${property} is not a function`
                ).to.equal("function");
            });
        });
    });

    describe("TokenDocument", () => {
        it("should have accessor property object", () => {
            expect(TokenDocument.prototype.object).to.not.be.undefined;
        });

        (
            [
                ["x", fields.NumberField],
                ["y", fields.NumberField],
            ] as const
        ).forEach(([key, type]) => {
            it(`should define a property ${key} in defineSchema`, () => {
                expect(TokenDocument.defineSchema(), `Did not find key ${key} in schema`).to.have.property(key);
                expect((TokenDocument.defineSchema() as any)[key], `${key} is not of type`).to.be.instanceOf(type);
            });
        });
    });

    describe("User", () => {
        it("provides the requesting user independently of the query data", async () => {
            const name = `splittermond.test.${crypto.randomUUID()}`;
            foundryApi.queries[name] = async (_data, { user }) => user?.id;
            try {
                const sender = await foundryApi.currentUser.query(name, { userId: "other" });

                expect(sender).to.equal(foundryApi.currentUser.id);
            } finally {
                delete foundryApi.queries[name];
            }
        });

        ["isGM", "active", "id", "targets", "name"].forEach((property) => {
            it(`should have a property called ${property}`, () => {
                expect(foundryApi.currentUser, `User does not have ${property}`).to.have.property(property);
                expect(
                    typeof foundryApi.currentUser[property as keyof typeof foundryApi.currentUser],
                    `User property ${property} is a function`
                ).to.not.equal("function");
            });
        });

        it(
            "should return null for an unset character",
            withPlayer(async (player) => {
                expect(player.character).to.be.null;
            })
        );

        it(
            "should return an actor for a set character",
            withPlayer(
                withActor(async (testActor, nonGM: User) => {
                    await (nonGM as unknown as FoundryDocument).update({
                        character: testActor,
                    });
                    expect(nonGM.character).to.be.instanceof(Actor);
                })
            )
        );
    });

    describe("CONFIG", () => {
        it("should have a property called Item", () => {
            expect(CONFIG, "CONFIG does not have a property called Item").to.have.property("Item");
        });

        it("should have a property called Actor", () => {
            expect(CONFIG, "CONFIG does not have a property called Actor").to.have.property("Actor");
        });

        it("should have a property called ChatMessage", () => {
            expect(CONFIG, "CONFIG does not have a property called ChatMessage").to.have.property("ChatMessage");
        });

        it("should have a property called Combat", () => {
            expect(CONFIG, "CONFIG does not have a property called Combat").to.have.property("Combat");
        });

        it("combat should have fallbackTurnMarker", () => {
            expect(CONFIG.Combat, "CONFIG.Combat does not have a property called fallbackTurnMarker").to.have.property(
                "fallbackTurnMarker"
            );
        });

        it("should have a property called Dice", () => {
            expect(CONFIG, "CONFIG does not have a property called Dice").to.have.property("Dice");
        });

        it("should have required Item properties", () => {
            expect(CONFIG.Item.dataModels, "CONFIG.Item is not initialized").to.deep.contain.keys([
                "education",
                "resource",
                "ancestry",
                "culturelore",
            ]);
        });

        it("should have required ChatMessage properties", () => {
            expect(CONFIG.ChatMessage.dataModels, "CONFIG.ChatMessage is not initialized").to.deep.contain.keys([
                "spellRollMessage",
            ]);
        });

        it("should have a property called ActiveEffect", () => {
            expect(CONFIG, "CONFIG does not have a property called ActiveEffect").to.have.property("ActiveEffect");
        });

        it("should have required ActiveEffect properties", () => {
            expect(CONFIG.ActiveEffect, "CONFIG.ActiveEffect does not have documentClass").to.have.property(
                "documentClass"
            );
            expect(CONFIG.ActiveEffect.documentClass, "CONFIG.ActiveEffect.documentClass is not a function").to.be.a(
                "function"
            );
            expect(CONFIG.ActiveEffect, "CONFIG.ActiveEffect does not have dataModels").to.have.property("dataModels");
            expect(CONFIG.ActiveEffect.dataModels, "CONFIG.ActiveEffect.dataModels is not an object").to.be.an(
                "object"
            );
        });

        it("should have splittermond properties", () => {
            const underTest = CONFIG.splittermond;
            expect(underTest, "CONFIG does not have a property called splittermond").to.be.an("object");
            expect(
                underTest instanceof Object && "Item" in underTest && underTest.Item,
                "CONFIG.splittermond does not have a property called splittermond"
            ).to.be.an("object");
        });
    });

    describe("Folder", () => {
        let createdFolders = [] as Folder[];

        afterEach(async () => {
            await Folder.deleteDocuments(createdFolders.map((folder) => folder.id));
            createdFolders = [];
        });

        //the folder property allows setting the parent folder
        async function createFolder(data: Partial<Folder & { folder?: string }>) {
            const folder = (await Folder.create(data)) as Folder;
            createdFolders.push(folder);
            return folder;
        }

        it("should only return Item folders when requested", async () => {
            const itemFolder = await createFolder({
                name: "Test Item Folder",
                type: "Item",
            });
            const actorFolder = await createFolder({
                name: "Test Actor Folder",
                type: "Actor",
            });

            const folders = foundryApi.getFolders("Item");

            expect(folders.map((folder) => folder.id)).to.contain(itemFolder.id);
            expect(folders.map((folder) => folder.id)).to.not.contain(actorFolder.id);
        });

        it("should only return Actor folders when requested", async () => {
            const itemFolder = await createFolder({
                name: "Test Item Folder",
                type: "Item",
            });
            const actorFolder = await createFolder({
                name: "Test Actor Folder",
                type: "Actor",
            });

            const folders = foundryApi.getFolders("Actor");

            expect(folders.map((folder) => folder.id)).to.not.contain(itemFolder.id);
            expect(folders.map((folder) => folder.id)).to.contain(actorFolder.id);
        });

        it("should return all folders when no type is specified", async () => {
            const itemFolder = await createFolder({
                name: "Test Item Folder",
                type: "Item",
            });
            const actorFolder = await createFolder({
                name: "Test Actor Folder",
                type: "Actor",
            });

            const folders = foundryApi.getFolders();

            expect(folders.map((folder) => folder.id)).to.contain(itemFolder.id);
            expect(folders.map((folder) => folder.id)).to.contain(actorFolder.id);
        });

        it("should return parent and child folders flattened", async () => {
            const parent = await createFolder({
                name: "Test Item Folder",
                type: "Item",
            });
            const child = await createFolder({
                name: "Test Actor Folder",
                type: "Item",
                folder: parent.id,
            });

            const folders = foundryApi.getFolders("Item");

            expect(
                folders.map((folder) => folder.id),
                "Parent folder not included"
            ).to.contain(parent.id);
            expect(
                folders.map((folder) => folder.id),
                "Child folder not included"
            ).to.contain(child.id);
        });
    });

    describe("Combat", () => {
        let combat: foundry.documents.Combat;
        before(async () => {
            combat = await Combat.create({});
        });
        after(async () => {
            if (combat) await deleteTestCombats([combat.id]);
        });
        ["type", "uuid"].forEach((property) => {
            it(`should have a string property ${property}`, () => {
                expect(combat, `Combat ${combat.id} does not have ${property}`).to.have.property(property);
                expect(
                    typeof combat[property as keyof typeof combat],
                    `combat property ${property} is not a string`
                ).to.equal("string");
            });
        });
        ["system", "turns", "current", "scene"].forEach((property) => {
            it(`should have an object property ${property}`, () => {
                expect(combat, `Combat ${combat.id} does not have ${property}`).to.have.property(property);
                expect(
                    typeof combat[property as keyof typeof combat],
                    `combat property ${property} is not an object`
                ).to.equal("object");
            });
        });
        [
            "prepareBaseData",
            "prepareDerivedData",
            "toObject",
            "setFlag",
            "getFlag",
            "updateSource",
            "startCombat",
            "resetAll",
            "rollInitiative",
            "nextRound",
            "setupTurns",
        ].forEach((property) => {
            it(`should have a method ${property}`, () => {
                expect(Combat.prototype, `Combat prototype does not have ${property}`).to.have.property(property);
                expect(
                    typeof Combat.prototype[property as keyof typeof Combat.prototype],
                    `combat property ${property} is not a function`
                ).to.equal("function");
            });
        });

        ([["round", fields.NumberField]] as const).forEach(([key, type]) => {
            it(`should have a schema property ${key}`, () => {
                expect(Combat.defineSchema(), `Did not find key ${key} in schema`).to.have.property(key);
                expect((Combat.defineSchema() as any)[key], `${key} is not of type`).to.be.instanceOf(type);
            });
        });

        ["isActive", "started"].forEach((property) => {
            it(`should have a boolean property ${property}`, () => {
                expect(combat, `Combat ${combat.id} does not have ${property}`).to.have.property(property);
                expect(
                    typeof combat[property as keyof typeof combat],
                    `combat property ${property} is not a boolean`
                ).to.equal("boolean");
            });
        });

        (
            [
                ["scene", fields.StringField], //technically ForeignDocument but we don't have that class here
                ["turn", fields.NumberField],
                ["combatants", fields.ArrayField], //technically EmbeddedCollectionField but we don't have that class here,
            ] as const
        ).forEach(([key, type]) => {
            it(`should have a schema property ${key}`, () => {
                expect(SplittermondCombat.defineSchema(), `Did not find key ${key} in schema`).to.have.property(key);
                expect((SplittermondCombat.defineSchema() as any)[key], `${key} is not of type`).to.be.instanceOf(type);
            });
        });
    });

    describe("Combatant", () => {
        const TestCombatant = class extends Combatant {};
        it(
            "resolves the assigned actor and returns null without one",
            withActor(async (actor) => {
                expect(new Combatant({ actorId: actor.id }).actor).to.equal(actor);
                expect(new Combatant().actor).to.be.null;
            })
        );

        it("exposes the combatant's own defeated flag", () => {
            expect(new Combatant({ defeated: true }).defeated).to.be.true;
            expect(new Combatant().defeated).to.be.false;
        });

        (
            [
                ["type", fields.StringField], //technically ForeignDocument but we don't have that class here
                ["system", fields.ObjectField],
            ] as const
        ).forEach(([key, type]) => {
            it(`should have a schema property ${key}`, () => {
                const schema = Combatant.defineSchema();
                expect(schema, `Did not find key ${key} in schema`).to.have.property(key);
                expect(schema[key], `${key} is not of type`).to.be.instanceOf(type);
            });
        });
        ["combat", "visible", "token"].forEach((property) => {
            it(`should have an accessor property ${property}`, () => {
                const combatant = new Combatant();
                expect(combatant, `Combatant does not have accessor ${property}`).to.have.property(property);
                expect(combatant[property as keyof typeof combatant], `Combatant accessor ${property} is defined`).not
                    .to.be.undefined;
            });
        });
        ["prepareBaseData", "prepareDerivedData", "toObject", "setFlag", "getFlag", "updateSource"].forEach(
            (property) => {
                it(`should have a method ${property}`, () => {
                    expect(TestCombatant.prototype, `Combatant prototype does not have ${property}`).to.have.property(
                        property
                    );
                    expect(
                        typeof TestCombatant.prototype[property as keyof typeof TestCombatant.prototype],
                        `item property ${property} is not a function`
                    ).to.equal("function");
                });
            }
        );
        ["isDefeated", "visible"].forEach((property) => {
            it(`should have a boolean property ${property}`, () => {
                expect(TestCombatant.prototype, `Combatant prototype does not have ${property}`).to.have.property(
                    property
                );
                expect(
                    typeof TestCombatant.prototype[property as keyof typeof TestCombatant.prototype],
                    `combatant property ${property} is not a boolean`
                ).to.equal("boolean");
            });
        });
        (
            [
                ["initiative", fields.NumberField],
                ["tokenId", fields.StringField], //ForeignDocumentField but we don't have that class here
                ["sceneId", fields.StringField], //ForeignDocumentField but we don't have that class here
                ["actorId", fields.StringField], //ForeignDocumentField but we don't have that class here
            ] as const
        ).forEach(([key, type]) => {
            it(`should have a schema property ${key}`, () => {
                const schema = Combatant.defineSchema();
                expect(schema, `Did not find key ${key} in schema`).to.have.property(key);
                expect(schema[key], `${key} is not of type`).to.be.instanceOf(type);
            });
        });
    });

    describe("Collection", () => {
        it("should have a contents getter that returns an array", () => {
            const packs = foundryApi.collections.packs;
            expect(packs).to.have.property("contents");
            expect(packs.contents).to.be.an("array");
        });
        it("should have a visibility setting on compendium packs", () => {
            const packs = foundryApi.collections.packs;
            packs.forEach((pack) => {
                expect(pack, `Pack ${pack.name} does not have a 'visible' property`).to.have.property("visible");
                expect(pack.visible).to.be.a("boolean");
            });
        });
    });

    describe("Macro", () => {
        const createdMacros: any[] = [];

        afterEach(async () => {
            if (createdMacros.length) {
                await Macro.deleteDocuments(createdMacros.map((m: { id: string }) => m.id));
                createdMacros.length = 0;
            }
        });

        async function createTestMacro() {
            const macro = (await Macro.create({
                name: "Test Macro",
                type: "script",
                command: "() => {}",
            })) as any;
            createdMacros.push(macro);
            return macro;
        }

        it("should create a macro document", async () => {
            const macro = await createTestMacro();
            expect(macro).to.not.be.null;
        });

        it("should have a string property name", async () => {
            const macro = await createTestMacro();
            expect(macro, "Macro does not have name").to.have.property("name");
            expect(typeof macro.name, "Macro name is not a string").to.equal("string");
        });

        it("should have a boolean property canExecute", async () => {
            const macro = await createTestMacro();
            expect(macro, "Macro does not have canExecute").to.have.property("canExecute");
            expect(typeof macro.canExecute, "Macro canExecute is not a boolean").to.equal("boolean");
        });

        it("should have a function property execute", async () => {
            const macro = await createTestMacro();
            expect(macro, "Macro does not have execute").to.have.property("execute");
            expect(typeof macro.execute, "Macro execute is not a function").to.equal("function");
        });

        it("should have a string property uuid", async () => {
            const macro = await createTestMacro();
            expect(macro, "Macro does not have uuid").to.have.property("uuid");
            expect(typeof macro.uuid, "Macro uuid is not a string").to.equal("string");
        });
    });
}
