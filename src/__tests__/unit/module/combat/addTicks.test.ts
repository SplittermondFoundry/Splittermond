import sinon, { type SinonStubbedInstance } from "sinon";
import SplittermondCombat from "module/combat/combat";
import { foundryApi } from "module/api/foundryApi";
import SplittermondActor from "module/actor/actor";
import { addTicks } from "module/combat/addTicks";
import { FoundryDialog } from "module/api/Application";

describe("addTicks", () => {
    const sandbox = sinon.createSandbox();
    let combat: SinonStubbedInstance<SplittermondCombat>;
    let actor: SplittermondActor;
    let combatants: { id: string; actor: SplittermondActor; initiative: number | null }[];

    beforeEach(() => {
        combat = sandbox.createStubInstance(SplittermondCombat);
        combat.addTicks.callThrough();
        sandbox.stub(foundryApi, "combat").get(() => combat);
        actor = { name: "Test Actor" } as SplittermondActor;
        combatants = [{ id: "combatant-id", actor, initiative: 10 }];
        sandbox.define(combat, "combatants", {
            find: combatants.find.bind(combatants),
            get: (id: string) => combatants.find((entry) => entry.id === id),
        });
    });

    afterEach(() => {
        sandbox.restore();
    });

    [0, -5].forEach((ticks) => {
        it(`should not add ticks if ticksToAdd is 0 or less: [${ticks}]`, async () => {
            await addTicks(actor, ticks, { askPlayer: false });
            sinon.assert.notCalled(combat.addTicks);
        });
    });

    it("should not add ticks if there is no active combat", async () => {
        sandbox.stub(foundryApi, "combat").get(() => undefined);
        await addTicks(actor, 5, { askPlayer: false });
        sinon.assert.notCalled(combat.addTicks);
    });

    it("should not add ticks if the combatant is not found or initiative is null", async () => {
        combatants[0].initiative = null;
        await addTicks(actor, 5, { askPlayer: false });
        sinon.assert.notCalled(combat.addTicks);
        combatants.length = 0;
        await addTicks(actor, 5, { askPlayer: false });
        sinon.assert.notCalled(combat.addTicks);
    });

    it("should add ticks to the combatant's initiative", async () => {
        await addTicks(actor, 3, { askPlayer: false });
        sinon.assert.calledOnceWithExactly(combat.applyInitiative, "combatant-id", 13);
    });

    it("should add rounded ticks if askPlayer is false", async () => {
        await addTicks(actor, 2.7, { askPlayer: false });
        sinon.assert.calledOnceWithExactly(combat.applyInitiative, "combatant-id", 13);
    });

    it("should ask the player for tick addition when askPlayer is true", async () => {
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => key);
        sandbox.define(
            FoundryDialog,
            "prompt",
            sandbox
                .stub<Parameters<typeof FoundryDialog.prompt>, ReturnType<typeof FoundryDialog.prompt>>()
                .resolves(10)
        );

        await addTicks(actor, 3, { askPlayer: true });
        sinon.assert.calledOnceWithExactly(combat.applyInitiative, "combatant-id", 20);
    });
});
