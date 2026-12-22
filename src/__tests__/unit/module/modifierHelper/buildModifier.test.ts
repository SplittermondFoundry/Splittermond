import { expect } from "chai";
import sinon from "sinon";
import { buildModifier, readModifierInput } from "module/modifierHelper/buildModifier";
import { parseModifiers } from "module/modifiers/parsing";
import { parseFeatures } from "module/item/dataModel/propertyModels/ItemFeaturesModel";
import { syncEvaluate } from "module/modifiers/expressions/scalar";
import { source, modifierModule, definitions, localize, definition, setupModifierHelperTests } from "./testUtils";

describe("Modifier helper", () => {
    setupModifierHelperTests();

    it("preserves commas, spaces and an embedded quote in a text attribute", () => {
        const text = 'Schwert "Nord", alt';
        const raw = buildModifier(definition("item.damage"), { value: "2", attributes: { item: text } });
        expect(raw).not.to.be.null;
        const parsed = parseModifiers(raw!);
        expect(parsed.errors).to.deep.equal([]);
        expect(parsed.modifiers).to.have.length(1);
        expect(parsed.modifiers[0].attributes.item).to.equal(text);
    });

    for (const path of ["item.addFeature", "item.mergeFeature"]) {
        for (const value of ["-2", "1.5", "-0.5", "0"]) {
            it(`rejects the unsupported literal feature level ${path} ${value}`, () => {
                const error = sinon.spy();
                expect(buildModifier(definition(path), { value, attributes: { feature: "Scharf" } }, error)).to.equal(
                    null
                );
                expect(
                    error.calledOnceWithExactly("value", "splittermond.modifierHelper.errors.featureLevel")
                ).to.equal(true);
                expect(localize(error.firstCall.args[1])).not.to.include("splittermond.");
            });
        }

        for (const value of ["1", "2", "+3", "3.0"]) {
            it(`retains the literal feature level ${path} ${value} through the feature consumer`, () => {
                const raw = buildModifier(definition(path), { value, attributes: { feature: "Scharf" } });
                expect(raw).not.to.equal(null);
                const result = modifierModule.addModifier(source, raw!, "innate");
                expect(result.diagnostics).to.be.empty;
                const modifier = result.modifiers[0].modifier;
                expect(parseFeatures(`${modifier.attributes.feature} ${syncEvaluate(modifier.value)}`)).to.deep.equal([
                    { name: "Scharf", value: Number(value) },
                ]);
            });
        }

        it(`preserves a deferred feature reference for ${path}`, () => {
            const value = "${attributes.strength.value}";
            const raw = buildModifier(definition(path), { value, attributes: { feature: "Scharf" } });
            expect(raw).to.equal(`${path} feature="Scharf" ${value}`);
            expect(modifierModule.addModifier(source, raw!, "innate").diagnostics).to.be.empty;
        });
    }

    for (const [path, reason] of [
        ["item.addFeature", "featureLevel"],
        ["item.mergeFeature", "featureLevel"],
        ["lowerfumbleresult", "fumbleLevels"],
    ]) {
        for (const value of ["NaN", "Infinity", "+Infinity", "-Infinity", "1e309", "-1e309"]) {
            it(`rejects the non-finite level ${value} on ${path} at the value field`, () => {
                const error = sinon.spy();
                const raw = buildModifier(definition(path), { value, attributes: { feature: "Scharf" } }, error);

                expect(raw).to.equal(null);
                expect(error.calledOnceWithExactly("value", `splittermond.modifierHelper.errors.${reason}`)).to.equal(
                    true
                );
            });
        }
    }

    for (const value of ["1.5", "-0.5", "+2.25", "1e-1"]) {
        it(`rejects fractional magic fumble table steps: ${value}`, () => {
            const error = sinon.spy();
            expect(buildModifier(definition("lowerfumbleresult"), { value, attributes: {} }, error)).to.equal(null);
            expect(error.calledOnceWithExactly("value", "splittermond.modifierHelper.errors.fumbleLevels")).to.equal(
                true
            );
            expect(localize(error.firstCall.args[1])).not.to.include("splittermond.");
        });
    }

    for (const value of ["1", "-2", "+3", "3.0", "${attributes.strength.value}", "1W6"]) {
        it(`preserves supported magic fumble values: ${value}`, () => {
            const raw = buildModifier(definition("lowerfumbleresult"), { value, attributes: { skill: "arcanelore" } });
            expect(raw).not.to.equal(null);
            expect(modifierModule.addModifier(source, raw!, "innate").diagnostics).to.be.empty;
        });
    }

    for (const value of ["", "2, defense 99", "2 skill=acrobatics", '"2" emphasis="hidden"']) {
        it(`rejects missing values or injected modifiers: ${value}`, () => {
            expect(buildModifier(definition("defense"), { value, attributes: {} })).to.equal(null);
        });
    }

    for (const item of ["both \" and '", "key=value", "two\nlines", "123"]) {
        it(`rejects attributes which cannot round-trip through the parser: ${JSON.stringify(item)}`, () => {
            expect(buildModifier(definition("item.damage"), { value: "2", attributes: { item } })).to.equal(null);
        });
    }

    for (const [path, value, attributes, attribute] of [
        ["resistance", "2", {}, "damageType"],
        ["check.require", "", {}, "rollType"],
        ["defense", "", {}, "value"],
        ["defense", "2, defense 99", {}, "value"],
        ["focus.reduction", "K1V5", {}, "value"],
        ["lowerfumbleresult", "1.5", {}, "value"],
        ["item.damage", "2", { item: "123" }, "item"],
    ] as const) {
        it(`locates an unrepresentable ${path} input in the ${attribute} field`, () => {
            const error = sinon.spy();
            expect(buildModifier(definition(path), { value, attributes }, error)).to.equal(null);
            expect(error.calledOnce).to.equal(true);
            expect(error.firstCall.args[0]).to.equal(attribute);
            expect(localize(error.firstCall.args[1])).not.to.include("splittermond.");
        });
    }

    it("requires mandatory attributes and omits the value for check.require", () => {
        expect(buildModifier(definition("check.require"), { value: "2", attributes: {} })).to.equal(null);
        const raw = buildModifier(definition("check.require"), {
            value: "ignored",
            attributes: { rollType: "standard" },
        });
        expect(parseModifiers(raw!).modifiers[0].attributes).to.deep.equal({ rollType: "standard" });
    });

    for (const [path, value, expected] of [
        ["defense", "2", "defense +2"],
        ["defense", "-2", "defense -2"],
        ["defense", "-0.5", "defense -0.5"],
        ["speed.multiplier", "0.5", "speed.multiplier 0.5"],
        ["focus.reduction", "K1V1", "focus.reduction K1V1"],
        ["item.damage", "2W6+1", "item.damage 2W6+1"],
    ]) {
        it(`uses the familiar trailing value notation for ${path} ${value}`, () => {
            const raw = buildModifier(definition(path), { value, attributes: {} });
            expect(raw).to.equal(expected);
            expect(modifierModule.addModifier(source, raw!, "innate").diagnostics).to.be.empty;
        });
    }

    for (const value of ["0", "2", "4", "-1", "3.5", "1+2", "${attributes.strength.value}"]) {
        it(`rejects unsupported helper input ${value} on both aliases`, () => {
            for (const path of ["woundmalus.nbrLevels", "actor.woundmalus.nbrLevels"]) {
                const errors = sinon.spy();
                expect(buildModifier(definition(path), { value, attributes: {} }, errors)).to.equal(null);
                expect(errors.calledWith("value", "splittermond.modifierHelper.errors.valueChoice")).to.equal(true);
            }
        });
    }

    for (const value of ["nonsense", "K1V5", "K0", "1V3"]) {
        it(`rejects malformed cost input instead of silently producing zero: ${value}`, () => {
            expect(buildModifier(definition("focus.reduction"), { value, attributes: {} })).to.equal(null);
        });
    }

    it("restores scalar, dice, cost and reference inputs for editing", () => {
        for (const value of ["-2", "2W6+1", "${attributes.strength.value}"]) {
            const entry = definition("item.damage");
            const raw = buildModifier(entry, { value, attributes: { item: "Test sword" } })!;
            const restored = readModifierInput(raw, definitions)!;
            expect(restored.definition.path).to.equal("item.damage");
            expect(restored.input.attributes.item).to.equal("Test sword");
            const rebuilt = buildModifier(entry, restored.input);
            expect(rebuilt).not.to.equal(null);
            expect(parseModifiers(rebuilt).errors).to.deep.equal([]);
        }
        expect(readModifierInput('focus.reduction skill="firemagic" value=K1V1', definitions)?.input.value).to.equal(
            "K1V1"
        );
        expect(readModifierInput("defense +2, speed +1", definitions)).to.equal(null);
    });
});
