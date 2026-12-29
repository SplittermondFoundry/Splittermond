import { afterEach, beforeEach, describe, it } from "mocha";
import { expect } from "chai";
import sinon from "sinon";
import SplittermondActor from "module/actor/actor";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { foundryApi } from "module/api/foundryApi";
import { initializeCombat } from "module/combat";
import SplittermondCombat from "module/combat/combat";

describe("Combat order", () => {
    it("keeps an active turn ahead of a defeated turn even across a thousand ticks", () => {
        const defeated = { initiative: 7, isDefeated: true };
        const active = { initiative: 1008, isDefeated: false };
        const combat = SplittermondCombat.prototype;

        expect(combat._sortCombatants(active, defeated)).to.be.lessThan(0);
        expect(combat._sortCombatants(defeated, active)).to.be.greaterThan(0);
    });

    it("keeps wait and ready behind rolled turns and in their own order", () => {
        const defeated = { initiative: 9500, isDefeated: true };
        const waiting = { initiative: 10000, isDefeated: false };
        const ready = { initiative: 20000, isDefeated: false };
        const combat = SplittermondCombat.prototype;

        expect(combat._sortCombatants(defeated, waiting)).to.be.lessThan(0);
        expect(combat._sortCombatants({ ...waiting, isDefeated: true }, ready)).to.be.lessThan(0);
    });

    it("keeps tick zero ahead of unrolled combatants in either input order", () => {
        const cleared = { initiative: null };
        const rolled = { initiative: 0 };
        const combat = SplittermondCombat.prototype;

        expect(combat._sortCombatants(cleared, rolled)).to.be.greaterThan(0);
        expect(combat._sortCombatants(rolled, cleared)).to.be.lessThan(0);
        expect(combat._sortCombatants(cleared, { initiative: null })).to.equal(0);
    });
});

describe("Combat order after a defeat effect changes", () => {
    const sandbox = sinon.createSandbox();
    const defeated = new Set(["test-defeated"]);
    let onDelete: (effect: Pick<FoundryActiveEffect, "actor" | "statuses">, options?: { render?: boolean }) => void;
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

        onCreate({ actor, statuses: defeated });

        sinon.assert.calledOnce(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("skips the effect refresh if the combatant flag already applied the defeat", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        combatants[0] = { actor, token: { id: "other" }, isDefeated: true };
        previous.add(combatants[0]);

        onCreate({ actor, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("prepares linked tokens once without requesting a tracker refresh", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        combatants.push({ actor, token: { id: "other" }, isDefeated: false });
        combatants.forEach((c) => previous.add(c));

        onDelete({ actor, statuses: defeated });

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

        onDelete({ actor, statuses: defeated });

        sinon.assert.calledOnce(combat.setupTurns);
        sinon.assert.calledOnce(other.setupTurns);
        sinon.assert.calledOnceWithExactly(refresh, new Set([actor]));
    });

    it("prepares turns without rendering when the operation suppresses rendering", () => {
        const { actor, combat, combatants, previous, refresh } = encounter(false);
        combatants[0].isDefeated = true;
        onCreate({ actor, statuses: defeated }, { render: false });
        previous.add(combatants[0]);
        combatants[0].isDefeated = false;
        onDelete({ actor, statuses: defeated }, { render: false });

        sinon.assert.calledTwice(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("ignores another token's synthetic actor with the same actor ID", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        const other = sandbox.createStubInstance(SplittermondActor);
        sandbox.stub(actor, "id").get(() => "same-actor");
        sandbox.stub(other, "id").get(() => "same-actor");

        previous.add(combatants[0]);
        onDelete({ actor: other, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("leaves the order alone while the combatant is still defeated", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();
        combatants[0].isDefeated = true;
        previous.add(combatants[0]);

        onDelete({ actor, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });

    it("ignores unrelated effects on the same actor", () => {
        const { actor, combat, combatants, previous, refresh } = encounter();

        previous.add(combatants[0]);
        onDelete({ actor, statuses: new Set(["prone"]) });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(refresh);
    });
});
