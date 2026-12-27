import { describe, it } from "mocha";
import { DamageMessage } from "module/util/chat/damageChatMessage/DamageMessage";
import { createDamageEvent, createDamageImplement } from "../../damage/damageEventTestHelper";
import sinon from "sinon";
import { expect } from "chai";
import { foundryApi } from "module/api/foundryApi";
import { damageHandlers } from "module/util/chat/damageChatMessage/damageApplicationHandlers";

describe("Damage Message", () => {
    let sandbox: sinon.SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        sandbox.stub(foundryApi, "localize").returnsArg(0);
        sandbox.stub(foundryApi, "format").returnsArg(0);
    });
    afterEach(() => sandbox.restore());

    it("only offers the affected character on a condition card", () => {
        const event = createDamageEvent(sandbox);
        const card = DamageMessage.initialize(event, [], { target: event.causer!, occurrences: 1 });

        expect(card.getData().actions.map((action) => action.data.localAction)).to.deep.equal(["applyConditionDamage"]);
    });

    it("uses the stored count and target when applying one or all intervals", async () => {
        const event = createDamageEvent(sandbox, { implements: [createDamageImplement(3, 0)] });
        const card = DamageMessage.initialize(event, [], { target: event.causer!, occurrences: 4 });
        const apply = sandbox.stub(damageHandlers, "applyConditionDamage").resolves();
        const { actions, total } = card.getData();
        expect(total).to.equal(12);

        for (const action of actions) await card.handleGenericAction({ action: action.data.localAction });

        expect(apply.args.map(([, target, count]) => [target, count])).to.deep.equal([
            [event.causer, 1],
            [event.causer, 4],
        ]);
    });

    it("should display at most 4 features", () => {
        const damageEvent = createDamageEvent(sandbox, { implements: [createDamageImplement(5, 0)] });
        const features = [
            createFeature("lange waffe", 0),
            createFeature("kritisch", 2),
            createFeature("exakt", 3),
            createFeature("durchdringung", 4),
            createFeature("scharf", 1),
            createFeature("wuchtig", 0),
        ];
        const damageMessage = DamageMessage.initialize(damageEvent, [...features]);

        expect(damageMessage.getData().features).to.deep.equal([features[3], features[2], features[1], features[4]]);
    });

    (["applyDamageToTargets", "applyDamageToUserTargets", "applyDamageToSelf"] as const).forEach((action) => {
        it(`should hand damage over to the damage handler ${action}`, () => {
            const damageEvent = createDamageEvent(sandbox);
            const damageMessage = DamageMessage.initialize(damageEvent);

            const damageDialog = sandbox.stub(damageHandlers, action).resolves();

            damageMessage.handleGenericAction({ action }); //works because we conveniently nemae handlers and actions the same

            expect(damageDialog.calledOnce).to.be.true;
        });
    });

    it("should return the principle damage component", () => {
        const principalDamageComponent = createDamageImplement(8, 0);
        principalDamageComponent.updateSource({ implementName: "Brennende Klinge" });
        const damageEvent = createDamageEvent(sandbox, {
            implements: [createDamageImplement(5, 0), principalDamageComponent, createDamageImplement(3, 0)],
        });
        const damageMessage = DamageMessage.initialize(damageEvent, []);

        expect(damageMessage.getData().source).to.equal(principalDamageComponent.implementName);
    });
});

function createFeature(name: string, value: number) {
    return {
        name,
        value,
        active: true,
    };
}
