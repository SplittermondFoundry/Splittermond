import * as CaraAeternia from "__tests__/resources/importSamples/Hexenkönigin/Cara_Aeternia.json";
import {
    clearSkillMapper,
    genesisSpellImport,
    groupGenesisSpells,
    hasSpellDescription,
} from "../../../../module/actor/genesisImport/spellImport";
import { spellIssues } from "module/item/genesisSpell";
import { afterEach, beforeEach, describe, it } from "mocha";
import { expect } from "chai";
import sinon from "sinon";
import { foundryApi } from "../../../../module/api/foundryApi";

describe("Genesis Spell Import", () => {
    let sandbox: sinon.SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        sandbox.stub(foundryApi, "format").callsFake((a: string) => a);
    });
    afterEach(() => {
        sandbox.restore();
        clearSkillMapper();
    });

    it("keeps a spell without focus or duration editable and preserves its source", () => {
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => key);
        const spell = { ...getSpell("Blenden"), school: "Arkane Kunde", focus: "", castDuration: "" };

        const imported = genesisSpellImport(spell);

        expect(imported).not.to.equal(null);
        expect(imported?.system.source).to.equal(spell.page);
        expect(imported?.flags.splittermond.genesisSpell).to.include({ id: spell.id, missingDuration: true });
    });

    it("records missing options without blocking an otherwise complete spell", () => {
        const spell = { ...getSpell("Blenden"), school: "Arkane Kunde", enhancementOptions: "  " };

        const imported = genesisSpellImport(spell)!;

        expect(imported.flags.splittermond.genesisSpell).to.include({ missingOptions: true });
        expect(spellIssues(imported.system, imported.flags.splittermond.genesisSpell)).to.deep.equal([]);
    });

    it("replaces only the matching Genesis licence notice, keeping additional text", () => {
        const notice =
            "Du hast keine Lizenz beim Uhrwerk Verlag gekauft.\r\nKey: spell.shadowarrow.descr\r\nsiehe Grundregelwerk, S.242";

        expect(hasSpellDescription(notice, "shadowarrow")).to.equal(false);
        expect(hasSpellDescription(notice, "other")).to.equal(true);
        expect(hasSpellDescription(notice + "\nEigene Notiz", "shadowarrow")).to.equal(true);
    });

    const regular = { ...getSpell("Blenden"), schoolGrade: 0 };
    const extra = { ...regular, school: "Arkane Kunde", schoolGrade: -1 };

    for (const [order, entries] of Object.entries({ first: [extra, regular], last: [regular, extra] })) {
        it(`retains a matching additional school only once when exported ${order}`, () => {
            const grouped = groupGenesisSpells(entries);
            expect(grouped).to.deep.equal([{ spell: regular, additional: extra }]);
        });
    }

    it("keeps a graded Arcane Lore spell separate from an otherwise identical relic placeholder", () => {
        const graded = { ...extra, schoolGrade: 0 };
        expect(groupGenesisSpells([extra, graded]).map((entry) => entry.spell)).to.deep.equal([extra, graded]);
    });

    it("does not collapse valid schools or attach an ambiguous placeholder", () => {
        const second = { ...regular, school: "Schattenmagie" };
        expect(groupGenesisSpells([regular, second, extra]).map((entry) => entry.spell)).to.deep.equal([
            regular,
            second,
            extra,
        ]);
    });

    for (const [field, different] of Object.entries({ id: "another", longDescription: "Different", focus: "K3" })) {
        it(`preserves both entries when their ${field} differs`, () => {
            expect(groupGenesisSpells([regular, { ...extra, [field]: different }])).to.have.length(2);
        });
    }

    it("keeps an unmatched negative grade for reference without turning it into grade zero", () => {
        const imported = genesisSpellImport(extra)!;
        expect(imported.system.skillLevel).to.equal(null);
        expect(imported.flags.splittermond.genesisSpell.grade).to.equal(-1);
        expect(spellIssues(imported.system, imported.flags.splittermond.genesisSpell)).to.deep.equal([
            "invalidSkillLevel",
        ]);
    });

    for (const focus of ["  ", "-1", "3V4", "unknown"]) {
        it(`does not unlock an imported spell with invalid costs '${focus}'`, () => {
            const spell = genesisSpellImport({ ...regular, school: "Arkane Kunde", focus })!;
            expect(spellIssues(spell.system, spell.flags.splittermond.genesisSpell)).to.deep.equal([
                "invalidFocusCosts",
            ]);
        });
    }

    it("should import Cara Aeternia's Blenden spell correctly", () => {
        sandbox
            .stub(foundryApi, "localize")
            .callsFake((key: string) => (key === "splittermond.skillLabel.lightmagic" ? "Lichtmagie" : key));
        const spell = getSpell("Blenden");

        const importedSpell = genesisSpellImport(spell);

        expect(importedSpell).to.deep.equal({
            flags: {
                splittermond: {
                    genesisSpell: {
                        id: spell.id,
                        school: spell.school,
                        grade: spell.schoolGrade,
                        value: spell.value,
                        missingDuration: false,
                        missingOptions: false,
                    },
                },
            },
            img: "icons/svg/daze.svg",
            name: "Blenden",
            system: {
                source: spell.page,
                castDuration: {
                    value: 3,
                    unit: "T",
                    _document: null,
                    triedToFindDocument: false,
                },
                costs: "4V1",
                damage: {
                    stringInput: null,
                },
                degreeOfSuccessOptions: {
                    castDuration: true,
                    channelizedFocus: false,
                    consumedFocus: true,
                    damage: false,
                    effectArea: false,
                    effectDuration: false,
                    exhaustedFocus: true,
                    range: true,
                },
                description: "I",
                difficulty: "KW",
                effectDuration: "",
                enhancementCosts: "1 EG/+1V1",
                enhancementDescription: "Das Ziel erhält den Zustand Geblendet 2.",
                features: {
                    internalFeatureList: [],
                },
                range: "5m",
                skill: "lightmagic",
                skillLevel: 1,
            },
            type: "spell",
        });
    });

    it("should import Cara Aeternia's Einstellung verbessern spell correctly", () => {
        sandbox
            .stub(foundryApi, "localize")
            .callsFake((key: string) => (key === "splittermond.skillLabel.controlmagic" ? "Beherrschungsmagie" : key));
        const spell = getSpell("Einstellung verbessern");

        const importedSpell = genesisSpellImport(spell);

        expect(importedSpell).to.deep.equal({
            flags: {
                splittermond: {
                    genesisSpell: {
                        id: spell.id,
                        school: spell.school,
                        grade: spell.schoolGrade,
                        value: spell.value,
                        missingDuration: false,
                        missingOptions: false,
                    },
                },
            },
            img: "icons/svg/daze.svg",
            name: "Einstellung verbessern",
            system: {
                source: spell.page,
                castDuration: {
                    value: 3,
                    unit: "T",
                    _document: null,
                    triedToFindDocument: false,
                },
                costs: "K1",
                damage: {
                    stringInput: null,
                },
                degreeOfSuccessOptions: {
                    castDuration: true,
                    channelizedFocus: true,
                    consumedFocus: false,
                    damage: false,
                    effectArea: false,
                    effectDuration: true,
                    exhaustedFocus: false,
                    range: false,
                },
                description: "",
                difficulty: "GW",
                effectDuration: "K",
                enhancementCosts: "2 EG/+K1V1",
                enhancementDescription:
                    "Die Einstellung verbessert sich um insgesamt 2 Stufen (maximal auf Hilfsbereit).",
                features: {
                    internalFeatureList: [],
                },
                range: "Ber.",
                skill: "controlmagic",
                skillLevel: 0,
            },
            type: "spell",
        });
    });

    it("should import be lenient with dice mentions in Geschärfte Klinge", () => {
        sandbox
            .stub(foundryApi, "localize")
            .callsFake((key: string) => (key === "splittermond.skillLabel.controlmagic" ? "Beherrschungsmagie" : key));
        const importedSpell = genesisSpellImport({
            name: "Geschärfte Klinge",
            id: "sharpended_blade",
            school: "Felsmagie",
            schoolGrade: 1,
            difficulty: "31",
            focus: "K5V1",
            castDuration: "7T",
            castRange: "Ber.",
            spellDuration: "K",
            enhancement: "2 EG/+K2V3",
            longDescription:
                "Der Zauber verleiht einem Zauber einen Bonus in Höhe von drei Punkten Schaden sowie das Merkmal Scharf 2 (falls schon vorhanden, steigt es um einen Punkt bis zu einem Maximum von Scharf 3 bei Waffen mit W6 als Schadenswürfel bzw. Scharf 5 bei Waffen mit W10 als Schadenswürfel).",
            enhancementDescription:
                "Der Zauber erhält zudem das Merkmal Ablenkend 1. Sollte sie dieses Merkmal schon besitzen, erhöht es sich um zwei Stufen.",
            enhancementOptions: "Auslösezeit, Kanalisierter Fokus, Verzehrter Fokus",
        });

        expect(importedSpell?.system.damage.stringInput).to.equal("1W6");
    });

    it("should import damage from description", () => {
        sandbox
            .stub(foundryApi, "localize")
            .callsFake((key: string) => (key === "splittermond.skillLabel.fightmagic" ? "Kampfmagie" : key));
        const importedSpell = genesisSpellImport({
            name: "Schicksalsschlag",
            id: "stun",
            school: "Kampfmagie",
            schoolGrade: 0,
            difficulty: "KW",
            focus: "1",
            castDuration: "1T",
            castRange: "5m",
            spellDuration: "",
            enhancement: "1 EG/+1V1",
            longDescription: "Ziel erleidet 1W6 kanalisierter Schaden",
            enhancementDescription: "Schaden +1",
            enhancementOptions: "Auslösezeit, Erschöpfter Fokus, Verzehrter Fokus, Reichweite",
        });

        expect(importedSpell?.system.damage.stringInput).to.equal("1W6");
    });

    it("should recognize several errors at once", () => {
        sandbox
            .stub(foundryApi, "localize")
            .callsFake((key: string) => (key === "splittermond.skillLabel.fightmagic" ? "Kampfmagie" : key));
        const imported = genesisSpellImport({
            name: "Schicksalsschlag",
            id: "stun",
            school: "Kampfmagie",
            schoolGrade: -1,
            difficulty: "Kv",
            focus: "",
            castDuration: "1T",
            castRange: "5m",
            spellDuration: "",
            enhancement: "1 EG/+1V1",
            longDescription: "Ziel erleidet 1W6 kanalisierter Schaden",
            enhancementDescription: "Schaden +1",
            enhancementOptions: "Auslösezeit, Erschöpfter Fokus, Verzehrter Fokus, Reichweite",
        });

        expect(imported).not.to.equal(null);
        expect(spellIssues(imported!.system, imported!.flags.splittermond.genesisSpell)).to.have.members([
            "invalidSkillLevel",
            "invalidFocusCosts",
            "invalidDifficulty",
        ]);
    });
});

function getSpell(name: string) {
    const spell = CaraAeternia.spells.find((s) => s.name === name);
    if (!spell) {
        expect.fail("Spell 'Blenden' not found in test data");
    }
    return spell;
}
