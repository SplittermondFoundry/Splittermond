import { parseModifiers, stringifyModifier } from "module/modifiers/parsing";
import { expect } from "chai";
import sinon, { SinonSandbox } from "sinon";
import { clearMappers } from "module/modifiers/parsing/normalizer";
import { foundryApi } from "module/api/foundryApi";
import { stubRollApi } from "../../../RollMock";
import type { Die, FoundryRoll } from "module/api/Roll";

describe("Modifier Parser", () => {
    let sandbox: SinonSandbox;

    beforeEach(() => {
        sandbox = sinon.createSandbox();
        clearMappers();
        stubRollApi(sandbox);
        sandbox.stub(foundryApi, "format").callsFake((key: string) => key);
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => key);
    });

    afterEach(() => {
        sandbox.restore();
    });

    for (const input of [
        "defense +2",
        "bonuscap -1.5",
        "speed.multiplier 0.5",
        "actor.skills.magic +3",
        "skills.general/Focus +1",
        "item.damage item='Sword \"North\", old' +2",
        'item.damage item="Hero\'s sword" damageType="cold" -2',
        'check.require rollType="standard" skill="acrobatics"',
        'focus.reduction skill="firemagic" value=K1V1',
        "defense ${attributes.strength.value}",
        "defense value=-${attributes.strength.value}",
        "defense value=-${Geschichte und Mythen}",
        'defense value="Geschichte und Mythen"',
    ]) {
        it(`round-trips the meaning of ${input} independently of the original fragment`, () => {
            const original = parseModifiers(input);
            expect(original.errors).to.be.empty;
            const [modifier] = original.modifiers;

            const result = stringifyModifier({ path: modifier.path, attributes: modifier.attributes });
            if ("invalidAttribute" in result)
                throw new Error(`Unexpected invalid attribute ${result.invalidAttribute}`);
            const restored = parseModifiers(result.text);

            expect(restored.errors).to.be.empty;
            expect(restored.modifiers).to.deep.equal([{ ...modifier, rawFragment: result.text }]);
            expect(modifier.rawFragment).to.equal(input);
        });
    }

    it("round-trips the dice formula without evaluating either roll", () => {
        const [modifier] = parseModifiers("item.damage 2W6+1").modifiers;

        const result = stringifyModifier(modifier);
        if ("invalidAttribute" in result) throw new Error(`Unexpected invalid attribute ${result.invalidAttribute}`);
        const restored = parseModifiers(result.text);

        expect(restored.errors).to.be.empty;
        expect(restored.modifiers).to.have.length(1);
        expect(restored.modifiers[0].path).to.equal("item.damage");
        expect(modifier.attributes.value).to.include({ formula: "2d6 + 1", _evaluated: false });
        expect(restored.modifiers[0].attributes.value).to.include({ formula: "2d6 + 1", _evaluated: false });
    });

    for (const item of ["123", "${attributes.strength.value}", "key=value", "both \" and '", "two\nlines"]) {
        it(`reports the field when a descriptor cannot round-trip as text: ${JSON.stringify(item)}`, () => {
            const result = stringifyModifier({ path: "item.damage", attributes: { item, value: 2 } });

            expect(result).to.deep.equal({ invalidAttribute: "item" });
        });
    }

    (
        [
            ["AUS +1", { path: "AUS", attributes: { value: 1 }, rawFragment: "AUS +1" }],
            ["bonuscap -1", { path: "bonuscap", attributes: { value: -1 }, rawFragment: "bonuscap -1" }],
            [
                "speed.multiplier 2",
                { path: "speed.multiplier", attributes: { value: 2 }, rawFragment: "speed.multiplier 2" },
            ],
            ["gsw.mult 0", { path: "gsw.mult", attributes: { value: 0 }, rawFragment: "gsw.mult 0" }],
            [
                "generalskills.firemagic/Schaden +2",
                {
                    path: "generalskills.firemagic",
                    attributes: { emphasis: "Schaden", value: 2 },
                    rawFragment: "generalskills.firemagic/Schaden +2",
                },
            ],
        ] as const
    ).forEach(([input, expected]) => {
        it(`should parse the old style ${input}`, () => {
            const parseResult = parseModifiers(input);
            expect(parseResult.modifiers).to.deep.equal([expected]);
        });
    });

    (
        [
            ["AUS +1", { path: "AUS", attributes: { value: 1 }, rawFragment: "AUS +1" }],
            ["bonuscap -1", { path: "boNuscap", attributes: { value: -1 }, rawFragment: "boNuscap -1" }],
            [
                "speed.multiplier 2",
                {
                    path: "spEed.multiplier",
                    attributes: { value: 2 },
                    rawFragment: "spEed.multiplier 2",
                },
            ],
            [
                "generalskills.firemagic/Schaden +2",
                {
                    path: "geNeralskills.firemagic",
                    attributes: { emphasis: "Schaden", value: 2 },
                    rawFragment: "geNeralskills.firemagic/Schaden +2",
                },
            ],
        ] as const
    ).forEach(([input, expected]) => {
        it(`should parse ${input} with random capitalization`, () => {
            const enlargedPath = input.substring(0, 2) + input[2].toUpperCase() + input.substring(3);
            const parseResult = parseModifiers(enlargedPath);
            expect(parseResult.modifiers).to.deep.equal([expected]);
        });
    });
    (
        [
            [
                "AUS value=${GSW}",
                {
                    path: "AUS",
                    attributes: { value: { propertyPath: "GSW", sign: 1, original: "GSW" } },
                    rawFragment: "AUS value=${GSW}",
                },
            ],
            [
                "AUS value=-${GSW}",
                {
                    path: "AUS",
                    attributes: { value: { propertyPath: "GSW", sign: -1, original: "GSW" } },
                    rawFragment: "AUS value=-${GSW}",
                },
            ],
            [
                "AUS value=+${GSW}",
                {
                    path: "AUS",
                    attributes: { value: { propertyPath: "GSW", sign: 1, original: "GSW" } },
                    rawFragment: "AUS value=+${GSW}",
                },
            ],
            [
                "AUS ${GSW}",
                {
                    path: "AUS",
                    attributes: { value: { propertyPath: "GSW", sign: 1, original: "GSW" } },
                    rawFragment: "AUS ${GSW}",
                },
            ],
            [
                "AUS -${GSW}",
                {
                    path: "AUS",
                    attributes: { value: { propertyPath: "GSW", sign: -1, original: "GSW" } },
                    rawFragment: "AUS -${GSW}",
                },
            ],
            [
                "AUS +${GSW}",
                {
                    path: "AUS",
                    attributes: { value: { propertyPath: "GSW", sign: 1, original: "GSW" } },
                    rawFragment: "AUS +${GSW}",
                },
            ],
            [
                "AUS +${Geschichte und Mythen}",
                {
                    path: "AUS",
                    attributes: {
                        value: { propertyPath: "Geschichte und Mythen", sign: 1, original: "Geschichte und Mythen" },
                    },
                    rawFragment: "AUS +${Geschichte und Mythen}",
                },
            ],
            [
                "AUS value=-${Geschichte und Mythen}",
                {
                    path: "AUS",
                    attributes: {
                        value: { propertyPath: "Geschichte und Mythen", sign: -1, original: "Geschichte und Mythen" },
                    },
                    rawFragment: "AUS value=-${Geschichte und Mythen}",
                },
            ],
            [
                "AUS value='-${Geschichte und Mythen}'",
                {
                    path: "AUS",
                    attributes: {
                        value: { propertyPath: "Geschichte und Mythen", sign: -1, original: "Geschichte und Mythen" },
                    },
                    rawFragment: "AUS value='-${Geschichte und Mythen}'",
                },
            ],
            [
                "damage weapon='Fulnisches Doppelschwert' +1",
                {
                    path: "damage",
                    attributes: { weapon: "Fulnisches Doppelschwert", value: 1 },
                    rawFragment: "damage weapon='Fulnisches Doppelschwert' +1",
                },
            ],
            [
                "generalSkills.firemagic emphasis=Schaden value=2",
                {
                    path: "generalSkills.firemagic",
                    attributes: { value: 2, emphasis: "Schaden" },
                    rawFragment: "generalSkills.firemagic emphasis=Schaden value=2",
                },
            ],
            [
                'handicap.shield.mod value="3"',
                { path: "handicap.shield.mod", attributes: { value: 3 }, rawFragment: 'handicap.shield.mod value="3"' },
            ],
            [
                'item.defenseTickCost defenseType="vtd" -1',
                {
                    path: "item.defenseTickCost",
                    attributes: { defenseType: "vtd", value: -1 },
                    rawFragment: 'item.defenseTickCost defenseType="vtd" -1',
                },
            ],
            [
                'item.defenseTickCost defenseType="br" -1',
                {
                    path: "item.defenseTickCost",
                    attributes: { defenseType: "br", value: -1 },
                    rawFragment: 'item.defenseTickCost defenseType="br" -1',
                },
            ],
        ] as const
    ).forEach(([input, expected]) => {
        it(`should parse the new style mod '${input}'`, () => {
            const parseResult = parseModifiers(input);
            expect(parseResult.modifiers).to.deep.equal([expected]);
        });
    });

    ["", null, undefined].forEach((input) => {
        it(`should return empty array for empty input '${input}'`, () => {
            const parseResult = parseModifiers(input);
            expect(parseResult).to.deep.equal({ modifiers: [], errors: [] });
        });
    });

    [
        "AUS a='b\" 1",
        "AUS a='=' 1",
        "AUS ==1 1",
        "AUS",
        "AUS=1",
        'damage/Sehr gute Handschuhe damageType="fire" value=1',
        "item.defenseTickCost vtd -1",
    ].forEach((input) => {
        it(`should return error for invalid modifier format ${input}`, () => {
            const result = parseModifiers(input);
            expect(result.errors).to.deep.equal(["splittermond.modifiers.parseMessages.notAModifier"]);
            expect(result.modifiers).to.be.empty;
        });
    });

    it("split modifiers by comma", () => {
        const input = "npcattacks +1, generalskills +1";

        const result = parseModifiers(input).modifiers;
        expect(result[0]).to.deep.equal({
            path: "npcattacks",
            attributes: { value: 1 },
            rawFragment: "npcattacks +1",
        });
        expect(result[1]).to.deep.equal({
            path: "generalskills",
            attributes: { value: 1 },
            rawFragment: "generalskills +1",
        });
    });

    it("should not split commas inside quotes", () => {
        const input = "damage Merkmale=\"Durchdringung 2, Kritisch 2\" 1, damage Merkmale='Feuer 1, Kälte 2' 1";

        const result = parseModifiers(input).modifiers;

        expect(result).to.have.length(2);
        expect(result[0]).to.deep.equal({
            path: "damage",
            attributes: {
                Merkmale: "Durchdringung 2, Kritisch 2",
                value: 1,
            },
            rawFragment: 'damage Merkmale="Durchdringung 2, Kritisch 2" 1',
        });
        expect(result[1]).to.deep.equal({
            path: "damage",
            attributes: {
                Merkmale: "Feuer 1, Kälte 2",
                value: 1,
            },
            rawFragment: "damage Merkmale='Feuer 1, Kälte 2' 1",
        });
    });

    it("should return error for duplicate emphasis declaration", () => {
        const input = 'AUS/Schaden emphasis="Schaden" +1';
        const result = parseModifiers(input);
        expect(result.errors).to.deep.equal(["splittermond.modifiers.parseMessages.duplicateEmphasis"]);
    });

    it("should return error for duplicate attribute declaration", () => {
        const input = "damage damageType=\"fire\" damageType='light' +1";
        const result = parseModifiers(input);
        expect(result.errors).to.deep.equal(["splittermond.modifiers.parseMessages.duplicateAttribute"]);
    });

    it("should return error for duplicate value declaration", () => {
        const input = "AUS value=2 -1";
        const result = parseModifiers(input);
        expect(result.errors).to.deep.equal(["splittermond.modifiers.parseMessages.duplicateValue"]);
    });

    it("should accept value-less modifier with attributes (emphasis)", () => {
        const input = "AUS emphasis=Schaden";
        const result = parseModifiers(input);
        expect(result.errors).to.be.empty;
        expect(result.modifiers).to.deep.equal([
            { path: "AUS", attributes: { emphasis: "Schaden" }, rawFragment: "AUS emphasis=Schaden" },
        ]);
    });

    it("should accept value-less modifier with non-emphasis attributes", () => {
        const input = "check.require rollType=standard";
        const result = parseModifiers(input);
        expect(result.errors).to.be.empty;
        expect(result.modifiers).to.deep.equal([
            {
                path: "check.require",
                attributes: { rollType: "standard" },
                rawFragment: "check.require rollType=standard",
            },
        ]);
    });

    ["AUS 1='a' 1"].forEach((input) => {
        it(`should return error for invalid key ${input}`, () => {
            const result = parseModifiers(input);
            expect(result.errors).to.satisfy((errors: string[]) =>
                errors.some((e) => e.includes("splittermond.modifiers.parseMessages.invalidAttributeKey"))
            );
        });
    });

    [1, 7.2, 0.5, 17, 30.3].forEach((input) => {
        it(`should parse ${input} as number`, () => {
            const modifier = `actor.speed.multiplier ${input}`;
            const result = parseModifiers(modifier);
            expect(result.errors).to.be.empty;
            expect(result.modifiers).to.deep.equal([
                {
                    path: "actor.speed.multiplier",
                    attributes: {
                        value: input,
                    },
                    rawFragment: modifier,
                },
            ]);
        });
    });

    it("should parse 1d6 as a roll", () => {
        const modifier = `damage 1d6`;
        const result = parseModifiers(modifier);
        expect(result.errors).to.be.empty;
        expect(typeof result.modifiers[0].attributes.value).to.equal("object");
        expect(((result.modifiers[0].attributes.value as FoundryRoll).terms[0] as Die).number).to.equal(1);
        expect(((result.modifiers[0].attributes.value as FoundryRoll).terms[0] as Die).faces).to.equal(6);
    });
});

describe("Modifier Normalization", () => {
    let sandbox: SinonSandbox;

    beforeEach(() => {
        sandbox = sinon.createSandbox();
        clearMappers();
        stubRollApi(sandbox);
        sandbox.stub(foundryApi, "format").callsFake((key: string) => key);
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => {
            switch (key) {
                case "splittermond.modifiers.keys.emphasis":
                    return "Schwerpunkt";
                case "splittermond.modifiers.keys.value":
                    return "Wert";
                default:
                    return key;
            }
        });
    });

    afterEach(() => {
        sandbox.restore();
    });

    it("should normalize emphasis keyword", () => {
        const input = "generalSkills.firemagic Schwerpunkt=Schaden value=2";

        const result = parseModifiers(input).modifiers;

        expect(result[0].attributes.emphasis).to.equal("Schaden");
    });

    it("should normalize value keyword", () => {
        const input = "generalSkills.firemagic Wert=2";

        const result = parseModifiers(input).modifiers;

        expect(result[0].attributes.value).to.equal(2);
    });

    it("should validate emphasis despite normalization", () => {
        const input = "generalSkills/Schaden Schwerpunkt=Schaden value=2";

        const result = parseModifiers(input).errors;

        expect(result[0]).to.equal("splittermond.modifiers.parseMessages.duplicateEmphasis");
    });

    it("should validate value despite normalization", () => {
        const input = "generalSkills.firemagic Wert=2 2";

        const result = parseModifiers(input).errors;

        expect(result[0]).to.equal("splittermond.modifiers.parseMessages.duplicateValue");
    });
});
