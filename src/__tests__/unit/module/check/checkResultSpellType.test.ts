import { expect } from "chai";
import sinon from "sinon";
import { foundryApi } from "module/api/foundryApi";
import { CheckModifierHandler } from "module/check/CheckModifierHandler";
import { ModifierRegistry } from "module/modifiers/ModifierRegistry";
import { initAddModifier } from "module/modifiers/modifierAddition";
import { clearMappers } from "module/modifiers/parsing/normalizer";
import type { FocusModifier, ScalarModifier } from "module/modifiers/parsing";
import SplittermondItem from "module/item/item";
import { stubRollApi } from "../../RollMock";
import german from "../../../../../public/lang/de.json";

describe("check.result spellType parsing", () => {
    const sandbox = sinon.createSandbox();
    const registry = new ModifierRegistry<ScalarModifier>();
    registry.addHandler("check", CheckModifierHandler);
    const addModifier = initAddModifier(registry, new ModifierRegistry<FocusModifier>());

    beforeEach(() => {
        clearMappers();
        stubRollApi(sandbox);
        sandbox.stub(foundryApi, "localize").callsFake((key) => {
            const value = key.split(".").reduce<unknown>((entry, part) => {
                return typeof entry === "object" && entry !== null && part in entry
                    ? Reflect.get(entry, part)
                    : undefined;
            }, german);
            return typeof value === "string" ? value : key;
        });
        sandbox.stub(foundryApi, "format").callsFake((key) => key);
    });

    afterEach(() => {
        sandbox.restore();
        clearMappers();
    });

    for (const key of ["spellType", "spelltype", "Zaubertyp", "Zaubertypus"]) {
        it(`preserves the ${key} filter in a localized check.result modifier`, () => {
            const source = sandbox.createStubInstance(SplittermondItem);
            const input = `check.result Kategorie=Gelungen Fertigkeit=Heilungsmagie Typus=Zauber ${key}=" ScHaDeN " +1`;

            const result = addModifier(source, input, "innate");

            expect(result.diagnostics).to.be.empty;
            expect(result.modifiers).to.have.length(1);
            expect(result.modifiers[0].modifier.attributes).to.include({
                category: "success",
                skill: "healmagic",
                checkType: "spell",
                spellType: "schaden",
            });
        });
    }

    it("rejects a numeric spell type instead of producing an unrestricted bonus", () => {
        const source = sandbox.createStubInstance(SplittermondItem);

        const result = addModifier(source, "check.result category=success spellType=3 +1", "innate");

        expect(result.diagnostics).to.have.length(1);
        expect(result.diagnostics[0]).to.include({ scope: "attribute", attribute: "spellType" });
        expect(result.modifiers).to.be.empty;
    });

    it("rejects a blank spell type instead of producing an unrestricted bonus", () => {
        const source = sandbox.createStubInstance(SplittermondItem);

        const result = addModifier(source, 'check.result category=success spellType="   " +1', "innate");

        expect(result.diagnostics).to.have.length(1);
        expect(result.diagnostics[0]).to.include({ scope: "attribute", attribute: "spellType" });
        expect(result.modifiers).to.be.empty;
    });
});
