import { expect } from "chai";
import { DisposableJSDOM } from "__tests__/unit/DisposableJSDOM";
import { initializeModifiers } from "module/modifiers";
import { makeConfig } from "module/modifiers/ModifierConfig";
import { buildModifierCatalogue, attributeChoices, modifierDescription } from "module/modifierHelper/catalogue";
import { buildModifier, readModifierInput } from "module/modifierHelper/buildModifier";
import { ModifierHelper } from "module/modifierHelper/ModifierHelper";
import {
    canonicalDefinition,
    modifierGroups,
    modifierPathSteps,
    modifierCategories,
} from "module/modifierHelper/modifierGroups";
import { serialize } from "module/modifiers/expressions/scalar/serialization";
import { skillGroups } from "module/config/skillGroups";
import { createHtml } from "../../../handlebarHarness";
import { BarebonesModifierHandler } from "module/actor/modifiers/BarebonesModifierHandler";
import { SkillFilterHandler } from "module/actor/modifiers/ActorModifierHandlers";
import { damageTypes } from "module/config/damageTypes";
import { source, modifierModule, definitions, definition, sampleValue, setupModifierHelperTests } from "./testUtils";

describe("Modifier helper", () => {
    const sandbox = setupModifierHelperTests();

    for (const entry of definitions) {
        it(`describes, builds and restores the registered modifier ${entry.path}`, async () => {
            expect(entry.description, entry.path).to.be.a("string");
            expect(modifierDescription(entry)).not.to.include("splittermond.");
            const attributes = Object.fromEntries(
                Object.keys(entry.requiredAttributes)
                    .filter((key) => key !== "value")
                    .map((key) => [key, attributeChoices(entry, key)[0]?.value ?? "test"])
            );
            const raw = buildModifier(entry, { value: sampleValue(entry), attributes });
            expect(raw, entry.path).not.to.be.null;
            const result = modifierModule.addModifier(source, raw!, "innate");
            expect(result.diagnostics, raw!).to.be.empty;
            expect(result.modifiers.length + result.costModifiers.length, raw!).to.be.greaterThan(0);
            expect(result.costModifiers.length > 0).to.equal(entry.isCostModifier);
            const canonical = canonicalDefinition(entry, definitions);
            const group = modifierGroups(definitions).find((candidate) =>
                candidate.entries.some((leaf) => leaf.definition === canonical)
            )!;
            const leaf = group.entries.find((candidate) => candidate.definition === canonical)!;
            const steps = modifierPathSteps(group, leaf.path);
            expect(steps.every((step) => step.choices.filter((choice) => choice.selected).length === 1)).to.equal(true);
            if (steps.length)
                expect(steps[steps.length - 1].choices.find((choice) => choice.selected)?.value).to.equal(leaf.path);
            const helper = new ModifierHelper({ definitions, initial: raw!, validate: () => [], apply: () => true });
            const context = await helper._prepareContext({});
            expect(context.selectedPath).to.equal(group.path);
            expect(context.preview).to.equal(buildModifier(canonical, { value: sampleValue(entry), attributes }));
        });

        for (const key of Object.keys({ ...entry.requiredAttributes, ...entry.optionalAttributes }).filter(
            (key) => key !== "value"
        )) {
            const choices = attributeChoices(entry, key);
            if (!choices.length) continue;
            it(`offers accepted ${key} choices for ${entry.path}`, () => {
                for (const choice of choices) {
                    const attributes = Object.fromEntries(
                        Object.keys(entry.requiredAttributes)
                            .filter((key) => key !== "value")
                            .map((required) => [required, attributeChoices(entry, required)[0]?.value ?? "test"])
                    );
                    attributes[key] = choice.value;
                    const raw = buildModifier(entry, { value: sampleValue(entry), attributes });
                    expect(raw, `${entry.path} ${key}=${choice.value}`).not.to.be.null;
                    const result = modifierModule.addModifier(source, raw!, "innate");
                    expect(result.diagnostics, raw!).to.be.empty;
                }
            });
        }
    }

    it("discovers later handler registrations and nested attributes without a helper entry", () => {
        const added = initializeModifiers();
        const Handler = BarebonesModifierHandler({
            topLevelPath: "extension",
            hasEffect: false,
            subSegments: {
                nested: {
                    requiredAttributes: { newRequired: null },
                    optionalAttributes: { newOptional: null },
                },
            },
        });
        added.modifierRegistry.addHandler("extension", Handler);
        const discovered = buildModifierCatalogue(
            added.modifierRegistry.getConfigurations({ global: () => {}, forAttribute: () => {} }, source, null),
            []
        );
        expect(discovered.map((entry) => entry.path)).to.deep.equal(["extension.nested"]);
        expect(discovered[0].requiredAttributes).to.deep.equal({ newRequired: null });
        expect(discovered[0].optionalAttributes).to.deep.equal({ newOptional: null });
        expect(discovered[0].requiredAttributes).not.to.have.property("value");
    });

    it("does not inherit parent attributes onto a subpath", () => {
        const entries = buildModifierCatalogue(
            [
                makeConfig({
                    topLevelPath: "test",
                    requiredAttributes: { value: null, parentOnly: null },
                    subSegments: { child: {} },
                }),
            ],
            []
        );
        expect(entries[1].requiredAttributes).to.deep.equal({ value: null });
    });

    it("keeps existing skill filters valid when the helper suggests only spell skills", () => {
        const duration = definition("item.castDuration");
        expect(attributeChoices(duration, "skill").map((choice) => choice.value)).not.to.include("athletics");

        const result = modifierModule.addModifier(source, 'item.castDuration unit="T" skill="athletics" +1', "innate");

        expect(result.diagnostics).to.deep.equal([]);
        expect(result.modifiers[0].modifier.attributes.skill).to.equal("athletics");
    });

    it("uses a registered skill restriction for both helper choices and handler diagnostics", () => {
        const added = initializeModifiers();
        added.modifierRegistry.addHandler(
            "extension",
            SkillFilterHandler({
                topLevelPath: "extension",
                optionalAttributes: {
                    skill: { values: [{ value: "firemagic", label: "splittermond.skillLabel.firemagic" }] },
                },
            })
        );
        const [entry] = buildModifierCatalogue(
            added.modifierRegistry.getConfigurations({ global: () => {}, forAttribute: () => {} }, source, "innate"),
            []
        );

        const accepted = added.addModifier(source, 'extension skill="firemagic" +1', "innate");
        const rejected = added.addModifier(source, 'extension skill="watermagic" +1', "innate");

        expect(attributeChoices(entry, "skill").map((choice) => choice.value)).to.deep.equal(["firemagic"]);
        expect(accepted.diagnostics).to.deep.equal([]);
        expect(rejected.diagnostics).to.have.length(1);
        expect(rejected.diagnostics[0]).to.include({ scope: "attribute", attribute: "skill" });
    });

    it("rejects a non-magic focus skill even though it is a known skill elsewhere", () => {
        const reduction = definition("focus.reduction");
        expect(attributeChoices(reduction, "skill").map((choice) => choice.value)).not.to.include("athletics");

        const result = modifierModule.addModifier(source, 'focus.reduction skill="athletics" 1', "innate");

        expect(result.diagnostics).not.to.be.empty;
        expect(result.diagnostics).to.have.length(1);
        expect(result.diagnostics[0]).to.include({ scope: "attribute", attribute: "skill" });
        expect(result.costModifiers[0].modifier.attributes.skill).to.equal("athletics");
    });

    describe("progressive path selection", () => {
        for (const [path, initial, field] of [
            ["check.require", 'check.require rollType="standard"', "rollType"],
            ["check.result", 'check.result category="success" +1', "category"],
        ]) {
            it(`offers ${path} directly under Other without a check parent or variant step`, async () => {
                const groups = modifierGroups(definitions);
                const group = groups.find((entry) => entry.path === path);
                expect(group, path).not.to.equal(undefined);
                expect(group!.category).to.equal("other");
                expect(groups.some((entry) => entry.path === "check")).to.equal(false);
                const helper = new ModifierHelper({ definitions, initial, validate: () => [], apply: () => true });
                const context = await helper._prepareContext({});
                expect(context.selectedPath).to.equal(path);
                expect(context.pathSteps).to.be.empty;
                expect(context.fields.find((entry) => entry.key === field)).to.include({
                    required: true,
                    select: true,
                });
                expect(context.requiresValue).to.equal(path === "check.result");
                expect(context.preview).to.equal(initial);
            });
        }

        for (const [path, category] of [
            ["actor.skills", "general"],
            ["actor.skills.general", "general"],
            ["actor.skills.social", "general"],
            ["actor.skills.magic", "magic"],
            ["actor.skills.fighting", "fighting"],
        ]) {
            it(`offers ${path} directly in the ${category} category without a variant step`, async () => {
                const groups = modifierGroups(definitions);
                const group = groups.find((entry) => entry.path === path);
                expect(group, path).not.to.equal(undefined);
                expect(group!.category).to.equal(category);
                expect(group!.entries.map((entry) => entry.path)).to.deep.equal([path]);
                expect(modifierPathSteps(group!, path)).to.be.empty;
                const helper = new ModifierHelper({
                    definitions,
                    initial: `${path.replace(/^actor\./, "")} +2`,
                    validate: () => [],
                    apply: () => true,
                });
                const restored = await helper._prepareContext({});
                expect(restored.selectedPath).to.equal(path);
                expect(restored.preview).to.equal(`${path} +2`);
            });
        }

        it("places both attribute filters before the skill filter in the rendered actor.skills form", async () => {
            const helper = new ModifierHelper({
                definitions,
                initial: 'actor.skills skill="acrobatics" attribute1="agility" attribute2="strength" +2',
                validate: () => [],
                apply: () => true,
            });
            const context = await helper._prepareContext({});
            using dom = new DisposableJSDOM(createHtml("templates/apps/modifier-helper.hbs", context));
            const fields = [...dom.window.document.querySelectorAll<HTMLSelectElement>("[data-attribute]")];
            expect(fields.map((field) => field.dataset.attribute)).to.deep.equal([
                "attribute1",
                "attribute2",
                "skill",
                "emphasis",
            ]);
            expect(fields.map((field) => field.value)).to.deep.equal(["agility", "strength", "acrobatics", ""]);
        });

        it("lists item functions directly while retaining cast-duration variants", () => {
            const groups = modifierGroups(definitions);
            expect(groups.map((group) => group.path)).to.include.members([
                "item.damage",
                "item.addFeature",
                "item.mergeFeature",
                "item.castDuration",
                "item.weaponspeed",
                "item.defenseTickCost",
            ]);
            expect(groups.map((group) => group.path)).not.to.include("item");
            const duration = groups.find((group) => group.path === "item.castDuration")!;
            expect(duration.category).to.equal("other");
            expect(
                modifierPathSteps(duration, "item.castDuration")[0].choices.map((choice) => choice.value)
            ).to.deep.equal(["item.castDuration", "item.castDuration.multiplier"]);
            expect(
                modifierPathSteps(
                    groups.find((group) => group.path === "item.damage")!,
                    "item.damage"
                )
            ).to.be.empty;
        });

        it("offers families instead of suffixes or duplicate aliases", () => {
            expect(definitions.map((entry) => entry.path)).not.to.include.members(["item", "focus", "check"]);
            const paths = modifierGroups(definitions).map((group) => group.path);
            expect(paths).to.include.members(["actor.woundmalus", "focuspoints", "focus", "handicap"]);
            expect(paths).not.to.include.members([
                "woundmalus",
                "actor.focuspoints",
                "handicap.mod",
                "handicap.armor",
                "focus.reduction",
                "item",
            ]);
        });

        it("requires a wound variant instead of offering the ineffective base value", async () => {
            const helper = new ModifierHelper({ definitions, initial: "", validate: () => [], apply: () => true });
            const context = await helper._prepareContext({});
            using dom = new DisposableJSDOM(createHtml("templates/apps/modifier-helper.hbs", context));
            Object.defineProperty(helper, "element", { value: dom.window.document.body });
            sandbox.stub(helper, "render").resolves(helper);
            await helper._onRender(context);
            helper.element.querySelector<HTMLButtonElement>('[data-category-heading="other"]')!.click();
            helper.element.querySelector<HTMLElement>('[data-modifier-path="actor.woundmalus"]')!.click();
            const selected = await helper._prepareContext({});
            expect(selected.selectedPath).to.equal("actor.woundmalus");
            expect(selected.pathSteps[0].value).to.equal("");
            expect(selected.pathSteps[0].label).to.equal("Bitte auswählen");
            expect(selected.pathSteps[0].choices.map((choice) => choice.value)).to.deep.equal([
                "actor.woundmalus.levelmod",
                "actor.woundmalus.mod",
                "actor.woundmalus.nbrLevels",
            ]);
            expect(selected.pathSteps[0].choices.some((choice) => choice.selected)).to.equal(false);
            expect(selected.requiresValue).to.equal(false);
            expect(selected.preview).to.equal("");
            for (const path of ["woundmalus", "actor.woundmalus"]) {
                expect(definitions.some((entry) => entry.path === path)).to.equal(false);
                expect(modifierModule.addModifier(source, `${path} +1`, "innate").diagnostics).to.be.empty;
            }
        });

        for (const path of ["initiativewoundmalus", "actor.initiativewoundmalus"]) {
            it(`omits the ineffective ${path} choice but still accepts existing input`, () => {
                const result = modifierModule.addModifier(source, `${path} +1`, "innate");

                expect(definitions.map((entry) => entry.path)).not.to.include(path);
                expect(result.diagnostics).to.be.empty;
                expect(result.modifiers.map(({ modifier }) => modifier.groupId)).to.deep.equal([
                    "actor.initiativewoundmalus",
                ]);
            });
        }

        for (const entry of definitions.filter((entry) => entry.helperAlias)) {
            it(`preserves the handler result when replacing alias ${entry.path}`, () => {
                const canonical = canonicalDefinition(entry, definitions);
                expect(canonical.path.toLowerCase()).to.equal(entry.helperAlias!.toLowerCase());
                const process = (path: string) =>
                    modifierModule
                        .addModifier(source, `${path} +2`, "innate")
                        .modifiers.map(({ modifier, implementation }) => ({
                            implementation,
                            groupId: modifier.groupId,
                            attributes: modifier.attributes,
                            selectable: modifier.selectable,
                            value: serialize(modifier.value),
                        }));
                const original = process(entry.path);
                expect(original).not.to.be.empty;
                expect(process(canonical.path)).to.deep.equal(original);
            });
        }

        it("derives all skill categories from the existing system configuration", () => {
            const groups = modifierGroups(definitions);
            for (const category of modifierCategories.filter((entry) => entry !== "other")) {
                expect(
                    groups
                        .filter((group) => group.category === category)
                        .map((group) => group.path)
                        .filter((path) => !path.startsWith("actor.skills"))
                        .sort()
                ).to.deep.equal([...skillGroups[category]].sort());
            }
            expect(groups.find((group) => group.path === "handicap")?.category).to.equal("other");
        });

        it("discovers new nested variants without maintaining a second list", () => {
            const entries = buildModifierCatalogue(
                [
                    makeConfig({
                        topLevelPath: "extension",
                        hasEffect: false,
                        subSegments: {
                            nested: {
                                subSegments: { future: { requiredAttributes: { value: null, newField: null } } },
                            },
                        },
                    }),
                ],
                []
            );
            const group = modifierGroups(entries)[0];
            expect(group.path).to.equal("extension");
            expect(
                modifierPathSteps(group, "extension.nested.future").map(
                    (step) => step.choices.find((choice) => choice.selected)?.value
                )
            ).to.deep.equal(["extension.nested", "extension.nested.future"]);
            expect(
                group.entries.find((entry) => entry.path === "extension.nested.future")?.definition.requiredAttributes
            ).to.deep.equal({ value: null, newField: null });
        });

        it("discovers future item functions and their nested variants as separate families", () => {
            const entries = buildModifierCatalogue(
                [
                    makeConfig({
                        topLevelPath: "item",
                        hasEffect: false,
                        subSegments: { future: { subSegments: { multiplier: {} } } },
                    }),
                ],
                []
            );
            const [group] = modifierGroups(entries);
            expect(group.path).to.equal("item.future");
            expect(group.category).to.equal("other");
            expect(
                modifierPathSteps(group, "item.future.multiplier")[0].choices.map((choice) => choice.value)
            ).to.deep.equal(["item.future", "item.future.multiplier"]);
        });

        it("keeps an alias visible if its target is not registered", () => {
            const entries = buildModifierCatalogue(
                [makeConfig({ topLevelPath: "extension", helperAlias: "missing" })],
                []
            );
            expect(modifierGroups(entries)[0].entries[0].definition).to.equal(entries[0]);
        });
    });

    for (const family of ["resistance", "weakness"]) {
        it(`groups ${family} damage types into one entry with every registered choice`, () => {
            expect(
                definitions.filter((entry) => entry.path.startsWith(family)).map((entry) => entry.path)
            ).to.deep.equal([family]);
            expect(attributeChoices(definition(family), "damageType").map((choice) => choice.value)).to.deep.equal(
                damageTypes
            );
            expect(modifierDescription(definition(family))).not.to.include(family);
        });

        for (const damageType of damageTypes) {
            it(`builds and restores ${family}.${damageType} through the grouped selection`, () => {
                const entry = definition(family);
                const raw = buildModifier(entry, { value: "2", attributes: { damageType } });
                expect(raw).to.equal(`${family}.${damageType} +2`);
                expect(modifierModule.addModifier(source, raw!, "innate").diagnostics).to.be.empty;
                const restored = readModifierInput(raw!, definitions)!;
                expect(restored.definition.path).to.equal(family);
                expect(restored.input.attributes).to.deep.equal({ damageType });
                expect(buildModifier(restored.definition, restored.input)).to.equal(raw);
            });
        }

        it(`requires a registered damage type for ${family}`, () => {
            for (const damageType of ["", "unknown", "cold +2, defense"]) {
                expect(buildModifier(definition(family), { value: "2", attributes: { damageType } })).to.equal(null);
            }
        });
    }

    it("discovers new grouped variants from handler metadata rather than a fixed helper list", () => {
        const entries = buildModifierCatalogue(
            [
                makeConfig({
                    topLevelPath: "extension.newType",
                    helperGroup: {
                        path: "extension",
                        attribute: "kind",
                        choice: { value: "newType", label: "New type" },
                    },
                }),
            ],
            []
        );
        expect(entries.map((entry) => entry.path)).to.deep.equal(["extension"]);
        expect(buildModifier(entries[0], { value: "2", attributes: { kind: "newType" } })).to.equal(
            "extension.newType +2"
        );
    });

    it("uses the most specific registration regardless of registration order", () => {
        const entries = buildModifierCatalogue(
            [
                makeConfig({ topLevelPath: "test.child", requiredAttributes: { value: null, specific: null } }),
                makeConfig({ topLevelPath: "test", subSegments: { child: { optionalAttributes: { general: null } } } }),
            ],
            []
        );
        expect(entries.find((entry) => entry.path === "test.child")?.requiredAttributes).to.deep.equal({
            value: null,
            specific: null,
        });
    });

    it("describes newly registered paths even without a translation", () => {
        expect(
            modifierDescription({ ...definition("defense"), description: "splittermond.missingDescription" })
        ).not.to.include("splittermond.");
    });
});
