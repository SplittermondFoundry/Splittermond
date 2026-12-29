import { expect } from "chai";
import sinon, { type SinonStubbedInstance } from "sinon";
import SplittermondCombat from "module/combat/combat";
import { foundryApi } from "module/api/foundryApi";
import type { FoundryCombatant } from "module/api/foundryTypes";
import SplittermondActor from "module/actor/actor";
import { addTicks } from "module/combat/addTicks";
import { FoundryDialog } from "module/api/Application";
import { CombatPauseType } from "module/combat";

describe("addTicks", () => {
    const sandbox = sinon.createSandbox();
    let combat: SinonStubbedInstance<SplittermondCombat>;
    let actor: SplittermondActor;
    let combatant: FoundryCombatant;
    let combats: SplittermondCombat[];

    function createCombat(...participants: SplittermondActor[]) {
        const encounter = sandbox.createStubInstance(SplittermondCombat);
        const entries = participants.map((actor, index) => ({
            id: `combatant-${index}`,
            actor,
            combat: encounter,
            initiative: 10,
        }));
        sandbox.define(encounter, "combatants", entries);
        encounter.setInitiative.callsFake(async (id, value) => {
            await Promise.resolve();
            entries.find((entry) => entry.id === id)!.initiative = value;
        });
        return encounter;
    }

    beforeEach(() => {
        actor = sandbox.createStubInstance(SplittermondActor);
        combat = createCombat(actor);
        combatant = combat.combatants[0];
        combats = [combat];
        sandbox.stub(foundryApi, "combat").get(() => combat);
        sandbox.stub(foundryApi, "combats").get(() => combats);
    });

    afterEach(() => {
        sandbox.restore();
    });

    for (const ticks of [0, -5, 0.4]) {
        it(`does not charge ${ticks} ticks`, async () => {
            expect(await addTicks(actor, ticks, { askPlayer: false })).to.be.false;
            sinon.assert.notCalled(combat.setInitiative);
        });
    }

    it("does not charge outside combat", async () => {
        combats = [];
        sandbox.stub(foundryApi, "combat").get(() => null);
        expect(await addTicks(actor, 5, { askPlayer: false })).to.be.false;
        sinon.assert.notCalled(combat.setInitiative);
    });

    it("does not charge an actor without a combatant", async () => {
        const other = sandbox.createStubInstance(SplittermondActor);
        expect(await addTicks(other, 5, { askPlayer: false })).to.be.false;
        sinon.assert.notCalled(combat.setInitiative);
    });

    it("does not charge a combatant without initiative", async () => {
        combatant.initiative = null;
        expect(await addTicks(actor, 5, { askPlayer: false })).to.be.false;
        sinon.assert.notCalled(combat.setInitiative);
    });

    it("does not charge a different encounter just because the dialog is skipped", async () => {
        sandbox.stub(foundryApi, "combat").get(() => null);

        expect(await SplittermondActor.prototype.addTicks.call(actor, 3, "", false)).to.be.false;
        sinon.assert.notCalled(combat.setInitiative);
    });

    it("charges the only matching combatant regardless of the viewed encounter", async () => {
        const viewed = createCombat(sandbox.createStubInstance(SplittermondActor));
        combats.unshift(viewed);
        sandbox.stub(foundryApi, "combat").get(() => viewed);

        expect(await addTicks(actor, 3, { askPlayer: false, requireUniqueCombatant: true })).to.be.true;
        expect(combatant.initiative).to.equal(13);
        sinon.assert.notCalled(viewed.setInitiative);
    });

    it("leaves both encounters untouched even if only one matching entry has initiative", async () => {
        const other = createCombat(actor);
        other.combatants[0].initiative = null;
        combats.push(other);

        expect(await addTicks(actor, 3, { askPlayer: false, requireUniqueCombatant: true })).to.be.false;
        sinon.assert.notCalled(combat.setInitiative);
        sinon.assert.notCalled(other.setInitiative);
    });

    it("does not pick between two entries for the same actor in one combat", async () => {
        combat = createCombat(actor, actor);
        combats = [combat];

        expect(await addTicks(actor, 3, { askPlayer: false, requireUniqueCombatant: true })).to.be.false;
        sinon.assert.notCalled(combat.setInitiative);
    });

    it("does not mistake a completed call for an initiative change", async () => {
        combat.setInitiative.resolves();
        expect(await addTicks(actor, 3, { askPlayer: false })).to.be.false;
        sinon.assert.calledOnce(combat.setInitiative);
    });

    it("keeps a failed write from blocking the next card", async () => {
        const error = new Error("Update refused");
        combat.setInitiative.onFirstCall().rejects(error);

        const first = addTicks(actor, 3, { askPlayer: false });
        const second = addTicks(actor, 5, { askPlayer: false });

        expect(await Promise.allSettled([first, second])).to.deep.equal([
            { status: "rejected", reason: error },
            { status: "fulfilled", value: true },
        ]);
        expect(combatant.initiative).to.equal(15);
    });

    it("recognizes a completed charge when advancing the round subsequently fails", async () => {
        const log = sandbox.stub(console, "error");
        combat.setInitiative.callsFake(async () => {
            combatant.initiative = 13;
            throw new Error("Round update failed");
        });

        expect(await addTicks(actor, 3, { askPlayer: false })).to.be.true;
        sinon.assert.calledOnce(log);
    });

    it("does not send a combatant to the waiting area when adding ticks", async () => {
        combatant.initiative = CombatPauseType.wait - 3;
        expect(await addTicks(actor, 3, { askPlayer: false })).to.be.false;
        sinon.assert.notCalled(combat.setInitiative);
    });

    it("applies simultaneous costs in order from the last written initiative", async () => {
        const first = addTicks(actor, 3, { askPlayer: false });
        const second = addTicks(actor, 5, { askPlayer: false });

        expect(await Promise.all([first, second])).to.deep.equal([true, true]);
        expect(combat.setInitiative.args).to.deep.equal([
            [combatant.id, 13],
            [combatant.id, 18],
        ]);
    });

    it("adds rounded ticks and respects fractional ordering on a shared tick", async () => {
        combat.setInitiative.callsFake(async () => {
            combatant.initiative = 13.01;
        });
        expect(await addTicks(actor, 2.7, { askPlayer: false })).to.be.true;
        sinon.assert.calledOnceWithExactly(combat.setInitiative, combatant.id, 13);
    });

    it("keeps the viewed combat for a player-confirmed tick addition", async () => {
        const other = createCombat(actor);
        combats.unshift(other);
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => key);
        sandbox.define(
            FoundryDialog,
            "prompt",
            sandbox
                .stub<Parameters<typeof FoundryDialog.prompt>, ReturnType<typeof FoundryDialog.prompt>>()
                .resolves(10)
        );

        await addTicks(actor, 3, { askPlayer: true });
        sinon.assert.calledOnceWithExactly(combat.setInitiative, combatant.id, 20);
        sinon.assert.notCalled(other.setInitiative);
    });
});
