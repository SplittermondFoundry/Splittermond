import { expect } from "chai";
import { attributeField } from "module/modifierHelper/attributeField";
import { buildModifier, readModifierInput } from "module/modifierHelper/buildModifier";
import { definition, definitions, localize, module, setupModifierHelperTests, source } from "./testUtils";

describe("Check-result spell type in the modifier helper", () => {
    setupModifierHelperTests();

    it("offers an optional free-text filter with check-specific guidance", () => {
        const entry = definition("check.result");

        const field = attributeField(entry, "spellType", "", "spell-type");

        expect(entry.optionalAttributes).to.have.property("spellType");
        expect(field.required).to.be.false;
        expect(field.select).to.be.false;
        expect(field.label).to.equal(localize("splittermond.modifiers.keys.spellType"));
        expect(field.hint).to.equal(localize("splittermond.modifierHelper.attributes.checkResultSpellType"));
        expect(field.hint).not.to.include("splittermond.");
    });

    it("builds and restores the filter through the production parser and check handler", () => {
        const input = {
            value: "1",
            attributes: { category: "success", skill: "healmagic", type: "spell", spellType: " ScHaDeN " },
        };

        const raw = buildModifier(definition("check.result"), input);
        expect(raw).to.include('spellType="ScHaDeN"');
        const result = module.addModifier(source, raw!, "innate");

        expect(result.diagnostics).to.be.empty;
        expect(result.modifiers).to.have.length(1);
        expect(result.modifiers[0].modifier.attributes).to.include({
            category: "success",
            skill: "healmagic",
            checkType: "spell",
            spellType: "schaden",
        });
        expect(readModifierInput(raw!, definitions)?.input.attributes.spellType).to.equal("ScHaDeN");
    });

    it("leaves a blank optional filter unrestricted", () => {
        const raw = buildModifier(definition("check.result"), {
            value: "1",
            attributes: { category: "success", spellType: "   " },
        });

        const result = module.addModifier(source, raw!, "innate");

        expect(raw).not.to.include("spellType");
        expect(result.diagnostics).to.be.empty;
        expect(result.modifiers).to.have.length(1);
        expect(result.modifiers[0].modifier.attributes.spellType).to.be.undefined;
    });

    it("rejects a numeric filter at its input field", () => {
        const errors: string[] = [];

        const raw = buildModifier(
            definition("check.result"),
            {
                value: "1",
                attributes: { category: "success", spellType: "3" },
            },
            (attribute) => errors.push(attribute)
        );

        expect(raw).to.be.null;
        expect(errors).to.deep.equal(["spellType"]);
    });
});
