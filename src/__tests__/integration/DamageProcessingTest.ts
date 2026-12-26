import { DamageRoll } from "module/util/damage/DamageRoll";
import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { DamageMessage } from "module/util/chat/damageChatMessage/DamageMessage";
import { DamageInitializer } from "module/util/chat/damageChatMessage/initDamage";
import { evaluateEventImmunities, evaluateImplementImmunities, hooks } from "module/util/damage/immunities";
import { withActor } from "./fixtures";
import { DamageEvent, DamageImplement } from "module/util/damage/DamageEvent";
import { CostBase } from "module/util/costs/costTypes";
import { foundryApi } from "module/api/foundryApi";
import { handleLocalChatAction } from "module/util/chat/SplittermondChatCard";
import { referencesUtils } from "module/data/references/referencesUtils";
import { AgentReference } from "module/data/references/AgentReference";
import sinon from "sinon";

declare namespace foundry {
    namespace dice {
        namespace terms {
            class Die {
                results: { active: boolean; result: number; discarded?: boolean }[];
            }
        }
    }
}

export function DamageProcessingTest(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;

    describe("Damage Roll evaluation", () => {
        it("Exact should modify roll in a way that the highest dice is kept", async () => {
            const roll = (await DamageRoll.parse("2d6", "Exakt 1").evaluate()).roll;

            expect(roll.terms[0]).to.be.instanceOf(foundry.dice.terms.Die);
            expect((roll.terms[0] as foundry.dice.terms.Die).results).to.have.length(3);

            const sortedResults = (roll.terms[0] as foundry.dice.terms.Die).results
                .filter((r: unknown) => r && r instanceof Object && "result" in r)
                .sort((a: { result: number }, b: { result: number }) => a.result - b.result);
            expect(sortedResults[0].active).to.be.false;
        });

        it("Scharf should modify roll in a way that the lowest dice are increased", async () => {
            //with that roll formula, we are almost guaranteed to roll a 1.
            const evaluatedDamage = await DamageRoll.parse("999d6kl1", "Scharf 6").evaluate();
            const roll = evaluatedDamage.roll;

            expect(roll.total).to.be.greaterThanOrEqual(3);
            expect(roll.terms[0]).to.be.instanceOf(foundry.dice.terms.Die);
            const activeTerm = (roll.terms[0] as foundry.dice.terms.Die).results.filter((r: any) => r?.active);
            expect(activeTerm).to.have.length(1);
            expect(activeTerm[0].result < 3).to.be.equal(
                evaluatedDamage.getActiveFeatures().some((f) => f.name === "Scharf" && f.active)
            );
        });

        it("Kritisch should modify roll in a way that the highest dice are increased", async () => {
            const roll = (await DamageRoll.parse("999d6", "Kritisch 1").evaluate()).roll;

            expect(roll.terms[0]).to.be.instanceOf(foundry.dice.terms.Die);
            expect(roll.total).not.to.equal(
                roll.terms
                    .map((t) => t as foundry.dice.terms.Die | unknown)
                    .filter((t) => t instanceof foundry.dice.terms.Die)
                    .flatMap((t) => t.results)
                    .reduce((former, latter) => (former += latter.result), 0)
            );
        });
    });

    describe("Damage Message initialization", () => {
        it("should account for multiple damage types", async () => {
            const firstImplement = {
                damageRoll: DamageRoll.parse("1d6", "Scharf 1"),
                damageSource: "Schwert",
                damageType: "physical" as const,
            };
            const secondImplement = {
                damageRoll: DamageRoll.parse("1d10", "Durchdringung 1"),
                damageSource: "Brennende Klinge",
                damageType: "fire" as const,
            };
            const rollOptions = {
                costBase: CostBase.create("V"),
                grazingHitPenalty: 0,
            };
            const chatMessage = await DamageInitializer.rollFromDamageRoll(
                [firstImplement, secondImplement],
                rollOptions,
                null
            );
            const damageMessage = chatMessage.system as DamageMessage;

            expect(damageMessage).to.be.instanceOf(DamageMessage);
            expect(damageMessage.getData().total).to.equal(damageMessage.damageEvent.totalDamage());
            expect(damageMessage.getData().actions.map((a) => a.data.localAction)).to.contain("applyDamageToTargets");
            expect(damageMessage.getData().formulaToDisplay).to.equal("1W6 + 1W10");

            expect(damageMessage.damageEvent.implements).to.have.length(2);
            expect(damageMessage.damageEvent.implements.map((i) => i.damageType)).to.contain.members([
                "physical",
                "fire",
            ]);
        });
    });

    describe("Damage application", () => {
        it(
            "should persist channeled damage from a chat card when the damage dialog is disabled",
            withActor(async (actor) => {
                const card = await DamageInitializer.rollFromDamageRoll(
                    [{ damageRoll: DamageRoll.parse("1d1+2"), damageSource: "Schwert", damageType: "physical" }],
                    { costBase: CostBase.create("K"), grazingHitPenalty: 0 },
                    actor
                );
                await card.sendToChat();
                const previousSetting = foundryApi.settings.get("splittermond", "displayDamageDialog");
                const sandbox = sinon.createSandbox();
                try {
                    await foundryApi.settings.set("splittermond", "displayDamageDialog", "never");
                    sandbox.stub(referencesUtils, "findBestUserActor").returns(AgentReference.initialize(actor));
                    const applyCost = sandbox.spy(actor, "applyCost");

                    await handleLocalChatAction({ localaction: "applyDamageToSelf" }, card.messageId!);
                    // The chat action starts the actor update without awaiting it.
                    await Promise.all(applyCost.returnValues);

                    const health = actor.system.health;
                    expect(health.channeled.entries.map((entry) => entry.costs)).to.deep.equal([3]);
                    expect(health.consumed.value).to.equal(0);
                    expect(health.exhausted.value).to.equal(0);
                } finally {
                    sandbox.restore();
                    await foundryApi.settings.set("splittermond", "displayDamageDialog", previousSetting);
                }
            })
        );
    });

    describe("Immunities", () => {
        const implement = new DamageImplement({
            damage: 1,
            formula: "1d6",
            implementName: "Impl",
            damageType: "physical",
            damageExplanation: "",
            _baseReductionOverride: 0,
        });
        const implementUnsubscribers: Function[] = [];
        const eventUnsubscribers: Function[] = [];

        afterEach(() => {
            implementUnsubscribers.forEach((unsubscribers) => unsubscribers());
            eventUnsubscribers.forEach((unsubscribers) => unsubscribers());
        });
        it(
            "should call the immunity handler for individual immunities",
            withActor(async (target) => {
                const { unsubscribe } = hooks.implementImmunityHook((_, __, imms) => {
                    imms.push({ name: "Test" });
                });
                implementUnsubscribers.push(unsubscribe);

                const immunity = evaluateImplementImmunities(implement, target);

                expect(immunity).to.deep.equal({ name: "Test" });
            })
        );

        it(
            "should return the first immunity",
            withActor(async (target) => {
                const { unsubscribe } = hooks.implementImmunityHook((_, __, imms) => {
                    imms.push({ name: "Test" });
                });
                const unsubscribe2 = hooks.implementImmunityHook((_, __, imms) => {
                    imms.push({ name: "Test2" });
                }).unsubscribe;
                implementUnsubscribers.push(unsubscribe, unsubscribe2);

                const immunity = evaluateImplementImmunities(implement, target);

                expect(immunity).to.deep.equal({ name: "Test" });
            })
        );

        it(
            "should call the immunity handler for event immunities",
            withActor(async (target) => {
                const event = new DamageEvent({
                    causer: null,
                    _costBase: CostBase.create("K"),
                    formulaToDisplay: "1W6",
                    tooltip: "",
                    grazingHitPenalty: 0,
                    implements: [implement],
                });
                const { unsubscribe } = hooks.eventImmunityHook((_, __, imms) => {
                    imms.push({ name: "Test" });
                });
                eventUnsubscribers.push(unsubscribe);

                const immunity = evaluateEventImmunities(event, target);

                expect(immunity).to.deep.equal({ name: "Test" });
            })
        );

        it(
            "should return undefined for no handler",
            withActor(async (target) => {
                const { unsubscribe } = hooks.eventImmunityHook((_, __, imms) => {
                    imms.push({ name: "Test" });
                });
                eventUnsubscribers.push(unsubscribe);

                const immunity = evaluateImplementImmunities(implement, target);

                expect(immunity).to.be.undefined;
            })
        );
    });
}
