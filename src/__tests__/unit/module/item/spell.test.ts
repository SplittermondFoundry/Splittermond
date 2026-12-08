import { expect } from "chai";
import SplittermondSpellItem from "../../../../module/item/spell.js";
import { getSpellAvailabilityParser } from "module/item/availabilityParser";
import { afterEach, beforeEach, describe, it } from "mocha";
import { initializeSpellCostManagement } from "module/util/costs/spellCostManagement";
import { Cost } from "module/util/costs/Cost";
import sinon, { SinonSandbox } from "sinon";
import { SpellDataModel } from "module/item/dataModel/SpellDataModel";
import SplittermondActor from "../../../../module/actor/actor";
import ModifierManager from "module/actor/modifiers/modifier-manager";
import { createTestRoll, stubRollApi } from "../../RollMock";
import { of, roll, syncEvaluate } from "module/modifiers/expressions/scalar";
import { of as ofCost } from "../../../../module/modifiers/expressions/cost";
import { ItemFeaturesModel } from "module/item/dataModel/propertyModels/ItemFeaturesModel";
import { DamageRoll } from "module/util/damage/DamageRoll";
import { foundryApi } from "module/api/foundryApi";
import { DamageModel } from "module/item/dataModel/propertyModels/DamageModel";
import Skill from "module/actor/skill";
import { SpellRollMessage } from "module/util/chat/rollMessages/spellChatMessage/SpellRollMessage";
import { SplittermondChatCard } from "module/util/chat/SplittermondChatCard";
import type { CheckReport } from "module/check";

describe("Spell release tick costs", () => {
    let sandbox: SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        sandbox.stub(foundryApi.utils, "duplicate").callsFake((value) => structuredClone(value));
    });
    afterEach(() => sandbox.restore());

    function setUpSpellOnActorForRelease() {
        const spell = sandbox.createStubInstance(SplittermondSpellItem);
        spell.system = sandbox.createStubInstance(SpellDataModel);
        spell.system.range = { base: "", enhanced: null };
        spell.system.effectArea = { base: "", enhanced: null };
        spell.system.effectDuration = { base: "", enhanced: null };
        spell.roll.callThrough();
        sandbox.stub(spell, "spellType").get(() => "");
        sandbox.stub(spell, "costs").get(() => "1");
        sandbox.stub(spell, "enhancementCosts").get(() => "");
        sandbox.stub(spell, "damage").get(() => "");
        const actor = sandbox.createStubInstance(SplittermondActor);
        Object.defineProperty(actor, "modifier", { value: new ModifierManager() });
        Object.defineProperty(spell, "actor", { value: actor });
        const skill = sandbox.createStubInstance(Skill);
        sandbox.stub(spell, "skill").get(() => skill);
        const report: CheckReport = {
            succeeded: true,
            degreeOfSuccess: { fromRoll: 0, modification: 0, limitedTo: 999 },
            degreeOfSuccessMessage: "",
            difficulty: 15,
            defenseType: null,
            hideDifficulty: false,
            isCrit: false,
            isFumble: false,
            modifierElements: [],
            roll: { dice: [], tooltip: "", total: 15 },
            rollType: "standard",
            skill: { attributes: {}, id: "lightmagic", points: 0 },
            maneuvers: [],
        };
        skill.roll.resolves({ report, rollOptions: { style: 0, rolls: [], whisper: [], blind: false } });
        const initialize = sandbox
            .stub(SpellRollMessage, "initialize")
            .returns(sandbox.createStubInstance(SpellRollMessage));
        sandbox.stub(SplittermondChatCard, "create").returns(sandbox.createStubInstance(SplittermondChatCard));
        return { spell, actor, skill, initialize };
    }

    for (const tickMalus of [0, 2, -2]) {
        it(`includes a tick malus of ${tickMalus} when releasing a spell`, async () => {
            const { spell, actor, initialize } = setUpSpellOnActorForRelease();
            actor.modifier.add("tickmalus", { name: "Tick malus", type: "innate" }, of(tickMalus));

            expect(await spell.roll({})).to.be.true;

            expect(initialize.firstCall.args[2]).to.equal(3 + Math.max(0, tickMalus));
        });
    }

    it("uses a fresh dice result instead of the synchronous cached result for release ticks", async () => {
        const { spell, actor, initialize } = setUpSpellOnActorForRelease();
        const die = createTestRoll("1d6", [6]);
        sandbox.stub(die, "clone").returns(die);
        const evaluate = sandbox.stub(die, "evaluate");
        evaluate.onFirstCall().resolves(createTestRoll("1d6", [2]));
        evaluate.onSecondCall().resolves(createTestRoll("1d6", [6]));
        actor.modifier.add("tickmalus", { name: "Dice malus", type: "innate" }, roll(die));

        await spell.roll({});

        expect(initialize.firstCall.args[2]).to.equal(9);
        expect(evaluate.callCount).to.equal(2);
    });

    it("does not evaluate release ticks after cancelling the check", async () => {
        const { spell, actor, skill, initialize } = setUpSpellOnActorForRelease();
        skill.roll.resolves(false);
        const tickMalus = sandbox.stub().returns(actor.tickMalus);
        sandbox.stub(actor, "tickMalus").get(tickMalus);

        expect(await spell.roll({})).to.equal(false);
        expect(tickMalus.called).to.be.false;
        expect(initialize.called).to.be.false;
    });
});

describe("Spell item availability display", () => {
    const sampleSpell = new SplittermondSpellItem(
        {},
        { splittermond: { ready: true } },
        getSpellAvailabilityParser({ localize: (str) => str.split(".").pop() ?? str }, ["illusionmagic", "deathmagic"])
    );
    sampleSpell.system = { skill: "illusionmagic", skillLevel: 1, availableIn: "" } as SpellDataModel;

    it("Sources spell school and level from data when availability is not set", () => {
        const actual = sampleSpell.availableInList;

        expect(actual).to.deep.contain({ label: "illusionmagic 1" });
    });

    it("Transforms single skill availability", () => {
        sampleSpell.system.availableIn = "illusionmagic 1";
        const actual = sampleSpell.availableInList;
        expect(actual.length).to.eq(1);
        expect(actual[0]).to.deep.equal({ label: "illusionmagic 1" });
    });

    it("Transforms single skill availability formatted with colon", () => {
        sampleSpell.system.availableIn = "illusionmagic:1";
        const actual = sampleSpell.availableInList;
        expect(actual.length).to.eq(1);
        expect(actual[0]).to.deep.equal({ label: "illusionmagic 1" });
    });

    it("Transforms several skill availabilities", () => {
        sampleSpell.system.availableIn = "illusionmagic 1, deathmagic 2";
        const actual = sampleSpell.availableInList;
        expect(actual[0]).to.deep.equal({ label: "illusionmagic 1" });
        expect(actual[1]).to.deep.equal({ label: "deathmagic 2" });
    });

    it("Filters out invalid availability from list", () => {
        sampleSpell.system.availableIn = "illusionmagic 1, deathmagic2";
        const actual = sampleSpell.availableInList;
        expect(actual).to.deep.contain({ label: "illusionmagic 1" });
        expect(actual.length).to.equal(1);
    });

    it("Handles incorrectly formatted list", () => {
        sampleSpell.system.availableIn = "illusionmagic:1 deathmagic:2";
        const actual = sampleSpell.availableInList;
        expect(actual[0]).to.deep.contain({ label: "illusionmagic 1" });
    });

    it("Uses default for null availability", () => {
        testWithInvalidAvailibility(null);
    });

    it("Uses default for single word availability", () => {
        testWithInvalidAvailibility("not a valid spell availability");
    });

    it("Uses default for wrong type availability", () => {
        testWithInvalidAvailibility(123);
    });

    function testWithInvalidAvailibility(availabilityValue: any) {
        sampleSpell.system.availableIn = availabilityValue;

        const actual = sampleSpell.availableInList;

        expect(actual.length).to.eq(1);
        expect(typeof actual[0]).to.equal("object");
    }
});

describe("Spell item cost calculation", () => {
    const sampleSpell = new SplittermondSpellItem(
        {},
        { splittermond: { ready: true } },
        getSpellAvailabilityParser({ localize: (str) => str.split(".").pop() ?? str }, ["illusionmagic", "deathmagic"])
    );
    sampleSpell.system = {
        skill: "illusionmagic",
        skillLevel: 1,
        availableIn: "",
        costs: "K2V2",
        enhancementCosts: "1EG/+K2V2",
    } as SpellDataModel;
    Object.defineProperty(sampleSpell, "actor", {
        value: { system: initializeSpellCostManagement({}) },
        enumerable: true,
        writable: false,
    });

    it("should return the base cost if no actor is associated to this spell", () => {
        const actual = sampleSpell.costs;
        expect(actual).to.equal("K2V2");
    });

    it("should return the base enhancement cost if no actor is associated to this spell", () => {
        const actual = sampleSpell.enhancementCosts;
        expect(actual).to.equal("1EG/+K2V2");
    });

    it("should reduce the cost of a spell if an actor is associated to this spell", () => {
        (sampleSpell.actor.system as any) /*member is initialized above*/.spellCostReduction.modifiers
            .put(ofCost(new Cost(1, 1, true).asModifier()), null, null);
        expect(sampleSpell.costs).to.equal("K1V1");
    });

    it("should reduce the enhancement cost of a spell if an actor is associated to this spell", () => {
        (sampleSpell.actor.system as any) /*member is initialized above*/.spellEnhancedCostReduction.modifiers
            .put(ofCost(new Cost(1, 1, true).asModifier()), null, null);
        expect(sampleSpell.enhancementCosts).to.equal("1EG/+K1V1");
    });
});

describe("Spell item roll costs", () => {
    let sandbox: sinon.SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
    });
    afterEach(() => sandbox.restore());

    function createStub(focusCosts: string): SplittermondSpellItem {
        const stub = sandbox.createStubInstance(SplittermondSpellItem);
        stub.getCostsForFinishedRoll.callThrough();
        sandbox.stub(stub, "costs").get(() => focusCosts);
        return stub;
    }

    it("should return the costs if a roll is successful", () => {
        const stub = createStub("2V2");
        const actual = stub.getCostsForFinishedRoll(0, true);
        expect(actual).to.deep.equal(new Cost(0, 2, false).asPrimaryCost());
    });

    it("should return reduced costs for critical successes", () => {
        const stub = createStub("2V2");
        const actual = stub.getCostsForFinishedRoll(5, true);
        expect(actual).to.deep.equal(new Cost(0, 1, false).asPrimaryCost());
    });

    it("should not return reduced costs for critical successes when costing channeled focus", () => {
        const stub = createStub("K2");
        const actual = stub.getCostsForFinishedRoll(5, true);
        expect(actual).to.deep.equal(new Cost(2, 0, true).asPrimaryCost());
    });

    it("should return reduced costs for critical successes when costing channeled focus", () => {
        const stub = createStub("K4V2");
        const actual = stub.getCostsForFinishedRoll(5, true);
        expect(actual).to.deep.equal(new Cost(2, 1, true).asPrimaryCost());
    });

    it("should return reduced costs for critical successes when costing exhausted focus", () => {
        const stub = createStub("2");
        const actual = stub.getCostsForFinishedRoll(5, true);
        expect(actual).to.deep.equal(new Cost(1, 0, false).asPrimaryCost());
    });

    it("should return degrees of success as costs if a roll is not successful", () => {
        const stub = createStub("2V2");
        const actual = stub.getCostsForFinishedRoll(-2, false);
        expect(actual).to.deep.equal(new Cost(2, 0, false).asPrimaryCost());
    });
});

describe("Spell item damage report", () => {
    let sandbox: sinon.SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        stubRollApi(sandbox);
        sandbox.stub(DamageRoll, "fromExpression").callsFake((exp, features) => {
            const parsed = syncEvaluate(exp);
            return new DamageRoll(createTestRoll("", [], parsed), features);
        });
    });
    afterEach(() => sandbox.restore());

    it("should return the damage report", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest.system, "damage", { base: DamageModel.from("2W6"), enhanced: null });
        defineValue(underTest.system, "damageType", { base: "light", enhanced: null });
        defineValue(underTest.system, "costType", { base: "V", enhanced: null });
        defineValue(underTest.system, "features", { base: ItemFeaturesModel.emptyFeatures(), enhanced: null });

        const damages = underTest.getForDamageRoll();

        expect(damages.principalComponent.damageType).to.equal("light");
        expect(damages.principalComponent.damageRoll.getDamageFormula()).to.equal("2W6");
    });

    it("should fill in properties from the item", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest.system, "damage", { base: DamageModel.from("2W6"), enhanced: null });
        defineValue(underTest.system, "damageType", { base: "physical", enhanced: null });
        defineValue(underTest.system, "costType", { base: "V", enhanced: null });
        defineValue(underTest.system, "features", { base: ItemFeaturesModel.from("Wuchtig"), enhanced: null });
        const modifierProperties = {
            type: "magic" as const,
            name: "Klinge aus Licht",
            features: "Scharf 2",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(1), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(1);
        expect(damages.otherComponents[0].damageRoll.getDamageFormula()).to.equal("1");
        expect(damages.otherComponents[0].damageType).to.equal("physical");
        expect(damages.otherComponents[0].damageRoll.getFeatureString()).to.equal("Scharf 2, Wuchtig");
    });

    it("should account for modifiers on actor", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest, "name", "Kettenblitz");
        const modifierProperties = {
            type: "magic" as const,
            name: "Klinge aus Licht",
            damageType: "light",
            features: "Scharf 2",
            item: "Kettenblitz",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(1);
        expect(damages.otherComponents[0].damageRoll.getDamageFormula()).to.equal("3");
        expect(damages.otherComponents[0].damageType).to.equal("light");
        expect(damages.otherComponents[0].damageRoll.getFeatureString()).to.equal("Scharf 2");
    });

    it("should account for global modifiers", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest, "name", "Kettenblitz");
        const modifierProperties = {
            type: "magic" as const,
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(1);
    });

    it("should account for type modifiers", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest, "name", "Kettenblitz");
        const modifierProperties = {
            type: "magic" as const,
            itemType: "spell",
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(1);
    });

    it("should account for skill modifiers", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest, "name", "Kettenblitz");
        const modifierProperties = {
            type: "magic" as const,
            skill: underTest.system.skill,
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(1);
    });

    it("should account for matching spell type modifiers", () => {
        const underTest = setUpSpell(sandbox, ["Schaden", "Feuer"]);
        const modifierProperties = {
            type: "magic" as const,
            spellType: "schaden",
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(1);
    });

    it("should ignore modifiers for other spell types", () => {
        const underTest = setUpSpell(sandbox, ["Heilung"]);
        const modifierProperties = {
            type: "magic" as const,
            spellType: "schaden",
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.be.empty;
    });

    it("should filter out type modifiers", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest, "name", "Kettenblitz");
        const modifierProperties = {
            type: "magic" as const,
            itemType: "weapon",
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(0);
    });

    it("should ignore selectable modifiers", () => {
        const underTest = setUpSpell(sandbox);
        const modifierProperties = {
            type: "magic" as const,
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), true);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(0);
    });

    it("should ignore modifiers for other items", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest, "name", "Kettenblitz");
        const modifierProperties = {
            type: "magic" as const,
            name: "Klinge aus Licht",
            item: "Regentanz",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.have.lengthOf(0);
    });

    it("should ignore skill modifiers for different skills", () => {
        const underTest = setUpSpell(sandbox);
        defineValue(underTest, "name", "Kettenblitz");
        const modifierProperties = {
            type: "magic" as const,
            skill: underTest.system.skill !== "deathmagic" ? "deathmagic" : "illusionmagic",
            name: "Klinge aus Licht",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damages = underTest.getForDamageRoll();

        expect(damages.otherComponents).to.be.empty;
    });
    it("should produce a printable damage report via a getter", () => {
        sandbox.stub(foundryApi.utils, "mergeObject").returns({});
        const parser = getSpellAvailabilityParser({ localize: (str) => str.split(".").pop() ?? str }, []);
        const underTest = new SplittermondSpellItem({}, { splittermond: { ready: true } }, parser);
        defineValue(underTest, "actor", setUpActor(sandbox));
        defineValue(underTest, "system", setUpSpell(sandbox).system);
        defineValue(underTest.system, "damage", { base: DamageModel.from("1W6 +2"), enhanced: null });
        defineValue(underTest.system, "spellType", "Schaden");
        const modifierProperties = {
            type: "magic" as const,
            name: "Klinge aus Licht",
            spellType: "schaden",
        };
        underTest.actor.modifier.add("item.damage", modifierProperties, of(3), false);

        const damageString = underTest.damage;

        expect(damageString).to.equal("1W6 + 5");
    });

    function defineValue(object: object, property: string, value: unknown) {
        Object.defineProperty(object, property, { value, enumerable: true, writable: true });
    }

    function setUpSpell(sandbox: SinonSandbox, spellTypeList: string[] = []) {
        const stub = sinon.createStubInstance(SplittermondSpellItem);
        stub.type = "spell";
        defineValue(stub, "spellTypeList", spellTypeList);
        const system = sandbox.createStubInstance(SpellDataModel);
        Object.defineProperty(stub, "system", { value: system, enumerable: true, writable: false });
        Object.defineProperty(stub, "actor", { value: setUpActor(sandbox), enumerable: true, writable: false });
        stub.getForDamageRoll.callThrough();
        stub.getValues.callThrough();
        stub.getDamage.callThrough();
        defineValue(system, "damage", { base: DamageModel.from("2W6"), enhanced: null });
        defineValue(system, "damageType", { base: "physical", enhanced: null });
        defineValue(system, "costType", { base: "V", enhanced: null });
        defineValue(system, "features", { base: ItemFeaturesModel.emptyFeatures(), enhanced: null });
        defineValue(system, "range", { base: "", enhanced: null });
        defineValue(system, "effectArea", { base: "", enhanced: null });
        defineValue(system, "effectDuration", { base: "", enhanced: null });
        return stub;
    }

    function setUpActor(sandbox: SinonSandbox) {
        const actor = sandbox.createStubInstance(SplittermondActor);
        Object.defineProperty(actor, "getFlag", { value: sandbox.stub(), enumerable: true, writable: false });
        Object.defineProperty(actor, "modifier", { value: new ModifierManager(), enumerable: true, writable: false });
        return actor;
    }
});
