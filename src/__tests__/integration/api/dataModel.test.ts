import { AgentReference } from "module/data/references/AgentReference";
import { foundryApi } from "module/api/foundryApi";
import { ItemReference } from "module/data/references/ItemReference";
import { OnAncestorReference } from "module/data/references/OnAncestorReference";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import type SplittermondItem from "module/item/item";
import type SplittermondSpellItem from "module/item/spell";
import { withActor, withUnlinkedToken } from "../fixtures";
import { fields } from "module/data/SplittermondDataModel";

declare const DataModelValidationError: any;
declare namespace foundry {
    const data: any;
    namespace abstract {
        class DataModel {
            constructor(data: any, context?: any);
            static defineSchema(): any;
            static migrateData(source: object): object;
            toObject(): any;
            getFlag(): any;
            updateSource(data: object): object;
            parent: any;
            [x: string]: any;
        }
    }
}

export function dataModelTest(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;
    let createdSpells: string[] = [];

    async function createSpell() {
        const spell = await Item.create({ type: "spell", name: "Test Spell" });
        createdSpells.push(spell.id);
        return spell as SplittermondSpellItem;
    }

    afterEach(async () => {
        await Item.deleteDocuments(createdSpells);
        createdSpells = [];
    });

    describe("foundry data model API", () => {
        const TestChild = class extends foundry.abstract.DataModel {
            static defineSchema() {
                return {
                    name: new foundry.data.fields.StringField({ required: true, blank: false }),
                };
            }

            static migrateData(source: { name?: string; legacyName?: string }) {
                if ("legacyName" in source) {
                    source.name = source.legacyName;
                    delete source.legacyName;
                }
                return source;
            }
        };
        const TestParent = class extends foundry.abstract.DataModel {
            static defineSchema() {
                return {
                    child: new foundry.data.fields.EmbeddedDataField(TestChild, { required: true, blank: false }),
                };
            }
        };

        it("migrates embedded model data before cleaning and validation during construction", () => {
            const underTest = new TestParent({ child: { legacyName: "Migrated name" } });

            expect(underTest.child.name).to.equal("Migrated name");
            expect(underTest.child.toObject()).to.deep.equal({ name: "Migrated name" });
        });

        it("migrates embedded model updateSource deltas before cleaning and validation", () => {
            const underTest = new TestParent({ child: { name: "Original name" } });

            underTest.updateSource({ child: { legacyName: "Updated name" } });

            expect(underTest.child.name).to.equal("Updated name");
            expect(underTest.child.toObject()).to.deep.equal({ name: "Updated name" });
        });

        it("honors initial and nullable options for number fields", () => {
            const Test = class extends foundry.abstract.DataModel {
                static defineSchema() {
                    return {
                        number: new fields.NumberField({ required: true, nullable: false, initial: 7 }),
                    };
                }
            };

            expect(new Test({}).number).to.equal(7);
            expect(Test.defineSchema().number.validate(null)).to.exist;
            expect(Test.defineSchema().number.validate(0)).to.be.undefined;
        });

        it("injects a parent into embedded data", () => {
            const underTest = new TestParent({ child: { name: "test" } });

            expect(underTest.child.parent).to.equal(underTest);
        });

        it("restores embedded data", async () => {
            const underTest = new TestParent({ child: { name: "test" } });

            const objectifiedMessage = underTest.toObject();
            const restoredMessage = new TestParent(objectifiedMessage);

            expect(restoredMessage.child).to.be.instanceOf(TestChild);
            expect(restoredMessage.child.name).to.equal("test");
            expect(restoredMessage.child.parent).to.equal(restoredMessage);
        });

        it("validates numbers if validation is demanded", () => {
            const Test = class extends foundry.abstract.DataModel {
                static defineSchema() {
                    return {
                        number: new foundry.data.fields.NumberField({
                            required: true,
                            blank: false,
                            validate: (value: number) => {
                                if (value <= 0) throw new DataModelValidationError();
                            },
                        }),
                    };
                }
            };

            expect(() => new Test({ number: 0 })).to.throw();
        });

        it("honors required option", () => {
            expect(() => new TestParent({})).to.throw();
        });

        it("honors blank option", () => {
            expect(() => new TestChild({ name: " " })).to.throw();
        });

        it("converts serializable members to objects", () => {
            const child = new TestChild({ name: "test" });
            const testParent = new TestParent({ child });
            const objectified = testParent.toObject();

            expect(objectified).to.deep.equal({ child }); //don't ask me why an embedded data type is not serializable
        });
    });

    describe("references API", () => {
        it(
            "should get an actor by id",
            withActor(async (sampleActor) => {
                const fromApi = foundryApi.getActor(sampleActor.id);

                expect(fromApi).to.equal(sampleActor);
            })
        );

        it("should return undefined for nonsense id", () => {
            const fromAPI = foundryApi.getActor("nonsense");

            expect(fromAPI).to.be.undefined;
        });

        it(
            "preserves the synthetic actor UUID when restoring an unlinked token",
            withUnlinkedToken(async (token) => {
                const original = token.actor;
                await original.update({ name: "Local name" });

                const restored = await token.delta!.restore();

                expect(restored).to.equal(token.actor);
                expect(restored.uuid).to.equal(original.uuid);
                expect(restored.name).to.equal(foundryApi.getActor(original.id)?.name);
            })
        );

        it(
            "should get a token by id and scene",
            withUnlinkedToken(async (sampleToken) => {
                const sceneId = sampleToken.parent.id;
                const fromAPI = foundryApi.getToken(sceneId, sampleToken.id);

                expect(sampleToken).to.equal(fromAPI);
            })
        );

        it("should return undefined for nonsense id", () => {
            const fromAPI = foundryApi.getToken("nonsense", "bogus");

            expect(fromAPI).to.be.undefined;
        });
    });

    describe("getDocumentSource", () => {
        it("returns the persisted plain source data for a world document", async () => {
            const item = (await Item.create({
                name: "Test Source Item",
                type: "mastery",
                system: { availableIn: "endurance, strength" },
            })) as FoundryDocument;
            createdSpells.push(item.id);

            const source = foundryApi.getDocumentSource(item);

            expect(source.system).to.be.an("object");
            expect(source.system["availableIn"]).to.equal("endurance, strength");
            expect(source.system).to.not.equal(item.system);
        });
    });

    describe("ItemReference", () => {
        it("should find an item in a top level collection", async () => {
            const sampleItem = (await createSpell()) as SplittermondSpellItem;

            const underTest = ItemReference.initialize(sampleItem);

            expect(underTest.getItem()).to.equal(sampleItem);
        });

        it(
            "should find an item in an actor's collection",
            withActor(async (sampleActor) => {
                const itemOnActor = await sampleActor
                    .createEmbeddedDocuments("Item", [{ type: "spell", name: "Test Spell on Actor" }])
                    .then((a) => a[0] as SplittermondItem);

                const underTest = ItemReference.initialize(itemOnActor);

                expect(underTest.getItem()).to.equal(itemOnActor);
            })
        );
    });

    describe("AgentReference", () => {
        it(
            "should return an actor from a reference",
            withActor(async (sampleActor) => {
                const reference = AgentReference.initialize(sampleActor);

                expect(reference.getAgent()).to.equal(sampleActor);
            })
        );

        it(
            "should return a token from an actor reference",
            withUnlinkedToken(async (sampleToken) => {
                const reference = AgentReference.initialize(sampleToken.actor);

                expect(reference.getAgent()).to.equal(sampleToken.actor);
            })
        );

        it(
            "should return a actor from a token input",
            withUnlinkedToken(async (sampleToken) => {
                expect(sampleToken.actorLink).to.equal(false);
                const reference = AgentReference.initialize(sampleToken);

                expect(reference.getAgent()).to.equal(sampleToken.actor);
            })
        );

        it(
            "should be able to read the document type from the document name field",
            withUnlinkedToken(
                withActor(async (actor, unlinkedToken) => {
                    expect(actor.documentName).to.equal("Actor");
                    expect(unlinkedToken.documentName).to.equal("Token");
                })
            )
        );
    });

    describe("OnAncestorReference", () => {
        const TestChild = class extends foundry.abstract.DataModel {
            static defineSchema() {
                return {
                    name: new foundry.data.fields.StringField({ required: true, blank: false }),
                    ref: new foundry.data.fields.EmbeddedDataField(OnAncestorReference, {
                        required: true,
                        nullable: false,
                    }),
                };
            }
        };
        const TestParent = class extends foundry.abstract.DataModel {
            static defineSchema() {
                return {
                    child: new foundry.data.fields.EmbeddedDataField(TestChild, { required: true, blank: false }),
                    value: new foundry.data.fields.StringField({ required: true, blank: false }),
                    id: new foundry.data.fields.StringField({ required: true, blank: false }),
                };
            }
        };

        it("should return the value on the parent", () => {
            const reference = OnAncestorReference.for(TestParent)
                .identifiedBy("id", "1")
                .references("value")
                .toObject();

            const child = new TestChild({ name: "test", ref: reference }).toObject();
            const parent = new TestParent({ child, value: "I want to read this", id: "1" });

            expect(parent.child.ref.get()).to.equal(parent.value);
        });

        it("should track changes on the references", () => {
            const reference = OnAncestorReference.for(TestParent).identifiedBy("id", "1").references("value");
            const parent = new TestParent({
                child: { name: "test", ref: reference },
                value: "I want to read this",
                id: "1",
            });

            parent.value = "I want to read this too";

            expect(parent.child.ref.get()).to.equal(parent.value);
        });
    });
}
