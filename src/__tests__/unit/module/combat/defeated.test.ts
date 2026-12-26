import { afterEach, beforeEach, describe, it } from "mocha";
import sinon from "sinon";
import SplittermondActor from "module/actor/actor";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { foundryApi } from "module/api/foundryApi";
import { initializeCombat } from "module/combat";
import SplittermondCombat from "module/combat/combat";

describe("Combat order after a defeat effect changes", () => {
    const sandbox = sinon.createSandbox();
    const defeated = new Set(["test-defeated"]);
    let onDelete: (effect: Pick<FoundryActiveEffect, "parent" | "statuses">, options?: { render?: boolean }) => void;
    let onCreate: typeof onDelete;

    beforeEach(() => {
        sandbox.stub(foundryApi, "defeatedStatusId").get(() => "test-defeated");
        const register = sandbox.stub(foundryApi.hooks, "on");
        initializeCombat({ documentClass: SplittermondCombat, dataModels: {}, fallbackTurnMarker: "" });
        onDelete = register.withArgs("deleteActiveEffect").firstCall.args[1];
        onCreate = register.withArgs("createActiveEffect").lastCall.args[1];
    });

    afterEach(() => sandbox.restore());

    function encounter(withToken = true) {
        const actor = sandbox.createStubInstance(SplittermondActor);
        const combatants = [{ actor, token: withToken ? { id: "token" } : null, isDefeated: false }];
        const combat = sandbox.createStubInstance(SplittermondCombat);
        const previous = new Set<(typeof combatants)[number]>();
        sandbox.define(combat, "combatants", combatants);
        sandbox.define(combat, "defeatedTurns", previous);
        const refresh = sandbox.stub(foundryApi, "refreshCombatTracker");
        const combats = [combat];
        sandbox.stub(foundryApi, "combats").get(() => combats);
        return { actor, combat, combatants, previous, refresh, combats };
    }

    it("refreshes linked tokens defeated by the effect alone", () => {
        const { actor, combat, combatants, refresh } = encounter();
        combatants[0].isDefeated = true;
        combatants.push({ actor, token: { id: "other" }, isDefeated: true });

        onCreate({ parent: actor, statuses: defeated });

        sinon.assert.calledOnce(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("skips the effect refresh if the combatant flag already applied the defeat", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        combatants[0] = { actor, token: { id: "other" }, isDefeated: true };
        previous.add(combatants[0]);

        onCreate({ parent: actor, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("prepares linked tokens once without requesting a tracker refresh", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        combatants.push({ actor, token: { id: "other" }, isDefeated: false });
        combatants.forEach((c) => previous.add(c));

        onDelete({ parent: actor, statuses: defeated });

        sinon.assert.calledOnce(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("refreshes the tracker once for the same tokenless actor in two encounters", () => {
        const { actor, combat, combatants, previous, refresh, combats } = encounter(false);
        previous.add(combatants[0]);
        const other = sandbox.createStubInstance(SplittermondCombat);
        const otherCombatant = { ...combatants[0] };
        sandbox.define(other, "combatants", [otherCombatant]);
        sandbox.define(other, "defeatedTurns", new Set([otherCombatant]));
        combats.push(other);

        onDelete({ parent: actor, statuses: defeated });

        sinon.assert.calledOnce(combat.setupTurns);
        sinon.assert.calledOnce(other.setupTurns);
        sinon.assert.calledOnceWithExactly(refresh, new Set([actor]));
    });

    it("prepares turns without rendering when the operation suppresses rendering", () => {
        const { actor, combat, combatants, previous, refresh } = encounter(false);
        combatants[0].isDefeated = true;
        onCreate({ parent: actor, statuses: defeated }, { render: false });
        previous.add(combatants[0]);
        combatants[0].isDefeated = false;
        onDelete({ parent: actor, statuses: defeated }, { render: false });

        sinon.assert.calledTwice(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("ignores another token's synthetic actor with the same actor ID", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        const other = sandbox.createStubInstance(SplittermondActor);
        sandbox.stub(actor, "id").get(() => "same-actor");
        sandbox.stub(other, "id").get(() => "same-actor");

        previous.add(combatants[0]);
        onDelete({ parent: other, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("leaves the order alone while the combatant is still defeated", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        combatants[0].isDefeated = true;
        previous.add(combatants[0]);

        onDelete({ parent: actor, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("ignores unrelated effects on the same actor", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();

        previous.add(combatants[0]);
        onDelete({ parent: actor, statuses: new Set(["prone"]) });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });
});
