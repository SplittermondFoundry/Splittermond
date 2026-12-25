import { afterEach, beforeEach, describe, it } from "mocha";
import sinon from "sinon";
import SplittermondActor from "module/actor/actor";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { foundryApi } from "module/api/foundryApi";
import TickBarHud from "module/apps/tick-bar-hud/tick-bar-hud";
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

    function encounter() {
        const actor = sandbox.createStubInstance(SplittermondActor);
        const combatants = [{ actor, defeated: false, isDefeated: false }];
        const combat = { combatants, setupTurns: sandbox.spy() };
        const view = { viewed: combat, render: sandbox.spy() };
        const otherView = { viewed: null, render: sandbox.spy() };
        const hud = sandbox.createStubInstance(TickBarHud);
        sandbox.define(hud, "viewed", combat);
        sandbox.stub(foundryApi, "combats").get(() => Object.assign([combat], { apps: [view, otherView, hud] }));
        return { actor, combat, view, otherView, hud };
    }

    it("refreshes linked tokens defeated by the effect alone", () => {
        const { actor, combat, view } = encounter();
        combat.combatants[0].isDefeated = true;
        combat.combatants.push({ actor, defeated: true, isDefeated: true });

        onCreate({ parent: actor, statuses: defeated });

        sinon.assert.calledOnce(combat.setupTurns);
        sinon.assert.calledOnce(view.render);
    });

    it("skips the effect refresh if the combatant flag already applied the defeat", () => {
        const { actor, combat, view } = encounter();
        combat.combatants[0] = { actor, defeated: true, isDefeated: true };

        onCreate({ parent: actor, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(view.render);
    });

    it("refreshes only views of the affected combat, once for multiple linked tokens", () => {
        const { actor, combat, view, otherView, hud } = encounter();
        combat.combatants.push({ actor, defeated: false, isDefeated: false });

        onDelete({ parent: actor, statuses: defeated });

        sinon.assert.calledOnce(combat.setupTurns);
        sinon.assert.calledOnce(view.render);
        sinon.assert.callOrder(combat.setupTurns, view.render);
        sinon.assert.notCalled(otherView.render);
        sinon.assert.notCalled(hud.render);
    });

    it("prepares turns without rendering when the operation suppresses rendering", () => {
        const { actor, combat, view } = encounter();
        combat.combatants[0].isDefeated = true;
        onCreate({ parent: actor, statuses: defeated }, { render: false });
        combat.combatants[0].isDefeated = false;
        onDelete({ parent: actor, statuses: defeated }, { render: false });

        sinon.assert.calledTwice(combat.setupTurns);
        sinon.assert.notCalled(view.render);
    });

    it("ignores another token's synthetic actor with the same actor ID", () => {
        const { actor, combat, view } = encounter();
        const other = sandbox.createStubInstance(SplittermondActor);
        sandbox.stub(actor, "id").get(() => "same-actor");
        sandbox.stub(other, "id").get(() => "same-actor");

        onDelete({ parent: other, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(view.render);
    });

    it("leaves the order alone while the combatant is still defeated", () => {
        const { actor, combat, view } = encounter();
        combat.combatants[0].isDefeated = true;

        onDelete({ parent: actor, statuses: defeated });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(view.render);
    });

    it("ignores unrelated effects on the same actor", () => {
        const { actor, combat, view } = encounter();

        onDelete({ parent: actor, statuses: new Set(["prone"]) });

        sinon.assert.notCalled(combat.setupTurns);
        sinon.assert.notCalled(view.render);
    });
});
